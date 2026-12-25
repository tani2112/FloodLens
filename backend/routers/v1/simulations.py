from typing import List, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select, true
from sqlalchemy.orm import Session

from backend.db import get_db
from backend.models.database import ScenarioModel as Scenario
from backend.models.database import SimulationModel as Job
from backend.models.database import StudyAreaModel as Area
from backend.models.workspace import Assignment
from backend.schemas import (
    SimulationCreateSchema,
    SimulationSchema,
    SimulationStatusSchema,
    TimelineSummarySchema,
)
from backend.services.access import visible
from backend.services.result_service import get_simulation_timeline
from backend.services.simulation_service import (
    create_and_run_simulation,
    get_simulation,
    get_simulation_status,
    list_simulations,
)

router = APIRouter(prefix="/simulations", tags=["Simulations"])


@router.get("", response_model=List[SimulationSchema])
def list_simulations_endpoint(db: Session = Depends(get_db)):
    """Lists past and active simulation runs."""
    return list_simulations(db=db)


@router.post("", response_model=SimulationSchema, status_code=201)
def trigger_simulation_endpoint(payload: SimulationCreateSchema, db: Session = Depends(get_db)):
    """Triggers execution of Level 1 or experimental Level 2 simulation."""
    return create_and_run_simulation(payload, db=db)


class RunRow(SimulationSchema):
    studyAreaId: str
    type: str


class Page(BaseModel):
    items: list[RunRow]
    total: int
    pages: int
    page: int
    size: int


@router.get("/page", response_model=Page)
def page(
    page: int = Query(1, ge=1, le=1000000),
    size: int = Query(10, ge=1, le=100),
    project: str = Query("", max_length=40),
    q: str = Query("", max_length=120),
    status: Literal["", "pending", "running", "completed", "failed", "cancelled"] = "",
    sort: Literal["Newest", "Oldest", "ID"] = "Newest",
    db: Session = Depends(get_db),
):
    """One statement for total and slice, including an empty or out-of-range page."""
    query = (
        select(
            Job.id,
            Job.scenario_id,
            Job.model_level,
            Job.created_at,
            Job.data_source,
            Job.status,
            Scenario.study_area_id,
            Scenario.type,
        )
        .join(Scenario, Job.scenario_id == Scenario.id)
        .join(Area, Area.id == Scenario.study_area_id)
        .where(Job.data_source == "simulated")
    )
    query = query.where(visible(Job.scenario_id, db.info.get("user")))
    if project:
        query = query.where(
            Job.scenario_id.in_(select(Assignment.scenario).where(Assignment.project == project))
        )
    if status:
        query = query.where(Job.status == status)
    if q.strip():
        query = query.where(
            or_(
                *(
                    v.icontains(q.strip(), autoescape=True)
                    for v in [
                        Job.id,
                        Scenario.type,
                        Area.name,
                        Area.description,
                        Area.river,
                        Area.dam_or_blockage,
                    ]
                )
            )
        )
    matches = query.cte("matches")
    c = matches.c
    ordering = (
        [c.id] if sort == "ID" else [c.created_at.desc() if sort == "Newest" else c.created_at, c.id]
    )
    results = (
        select(matches, func.row_number().over(order_by=ordering).label("ordinal"))
        .order_by(*ordering)
        .limit(size)
        .offset((page - 1) * size)
        .subquery()
    )
    count = select(func.count().label("total")).select_from(matches).subquery()
    rows = db.execute(
        select(count.c.total, results)
        .select_from(count.outerjoin(results, true()))
        .order_by(results.c.ordinal)
    ).all()
    total = rows[0].total
    items = [
        RunRow(
            id=r.id,
            scenarioId=r.scenario_id,
            modelLevel=r.model_level,
            status=r.status,
            dataSource=r.data_source,
            createdAt=r.created_at,
            studyAreaId=r.study_area_id,
            type=r.type,
        )
        for r in rows
        if r.id
    ]
    return Page(items=items, total=total, pages=(total + size - 1) // size, page=page, size=size)


@router.post("/queue", response_model=SimulationSchema, status_code=202)
def queue(payload: SimulationCreateSchema, db: Session = Depends(get_db)):
    return create_and_run_simulation(payload, db, queued=True)


@router.post("/{simulation_id}/cancel", response_model=SimulationStatusSchema)
def cancel(simulation_id: str, db: Session = Depends(get_db)):
    changed = (
        db.query(Job)
        .filter(Job.id == simulation_id, Job.status.in_(["pending", "running"]), Job.stage_percent < 90)
        .update({"status": "cancelled", "stage": "Cancelled"})
    )
    db.commit()
    if not changed:
        raise HTTPException(status_code=409, detail="This job cannot be cancelled.")
    return get_simulation_status(simulation_id, db)


@router.get("/{simulation_id}", response_model=SimulationSchema)
def get_simulation_endpoint(simulation_id: str, db: Session = Depends(get_db)):
    """Retrieves simulation run record."""
    sim = get_simulation(simulation_id, db=db)
    if not sim:
        raise HTTPException(status_code=404, detail=f"Simulation '{simulation_id}' not found.")
    return sim


@router.get("/{simulation_id}/status", response_model=SimulationStatusSchema)
def get_simulation_status_endpoint(simulation_id: str, db: Session = Depends(get_db)):
    """Polls simulation progress percentage and stage execution status."""
    return get_simulation_status(simulation_id, db=db)


@router.get("/{simulation_id}/timeline", response_model=TimelineSummarySchema)
def get_simulation_timeline_endpoint(simulation_id: str, db: Session = Depends(get_db)):
    """Retrieves timeline summary of recorded timesteps and metrics."""
    timeline = get_simulation_timeline(simulation_id, db=db)
    if timeline is None:
        raise HTTPException(status_code=404, detail=f"Simulation '{simulation_id}' not found.")
    return timeline
