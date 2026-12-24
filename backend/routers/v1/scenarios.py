from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.db import get_db
from backend.schemas import ScenarioCreateSchema, ScenarioSchema
from backend.services.scenario_service import (
    create_scenario,
    get_scenario,
    list_scenarios,
)

router = APIRouter(prefix="/scenarios", tags=["Scenarios"])


@router.get("", response_model=List[ScenarioSchema])
def list_scenarios_endpoint(db: Session = Depends(get_db)):
    """Lists registered simulation scenarios."""
    return list_scenarios(db=db)


@router.post("", response_model=ScenarioSchema, status_code=201)
def create_scenario_endpoint(payload: ScenarioCreateSchema, db: Session = Depends(get_db)):
    """Registers new dam failure or flood scenario."""
    return create_scenario(payload, db=db)


@router.get("/{scenario_id}", response_model=ScenarioSchema)
def scenario_detail(scenario_id: str, db: Session = Depends(get_db)):
    row = get_scenario(scenario_id, db)
    if row is None:
        raise HTTPException(404, "Unknown scenario")
    return row
