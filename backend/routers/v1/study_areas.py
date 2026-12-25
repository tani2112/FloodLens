from typing import List
from fastapi import APIRouter, HTTPException, Depends
from sqlalchemy import text
from fastapi import Query
from sqlalchemy.orm import Session
from backend.schemas import StudyAreaSchema
from backend.services.study_area_service import get_all_study_areas, get_study_area_by_id
from backend.db import get_db

router = APIRouter(prefix="/study-areas", tags=["Study Areas"])


@router.get("", response_model=List[StudyAreaSchema])
def list_study_areas_endpoint(db: Session = Depends(get_db)):
    """Returns list of registered study areas."""
    return get_all_study_areas(db=db)


@router.get("/at/point", response_model=List[StudyAreaSchema])
def areas_at_point(
    lon: float = Query(ge=-180, le=180), lat: float = Query(ge=-90, le=90), db: Session = Depends(get_db)
):
    if db.get_bind().dialect.name == "postgresql":
        hits = db.execute(
            text("""
            SELECT id FROM study_areas WHERE ST_Intersects(
            ST_MakeEnvelope((bbox->>0)::float8,(bbox->>1)::float8,
                            (bbox->>2)::float8,(bbox->>3)::float8,4326),
            ST_SetSRID(ST_Point(:lon,:lat),4326))"""),
            {"lon": lon, "lat": lat},
        )
        return [get_study_area_by_id(key, db) for key in hits.scalars()]
    return [
        a
        for a in get_all_study_areas(db)
        if a.bbox[0] <= lon <= a.bbox[2] and a.bbox[1] <= lat <= a.bbox[3]
    ]


@router.get("/{study_area_id}", response_model=StudyAreaSchema)
def get_study_area_endpoint(study_area_id: str, db: Session = Depends(get_db)):
    """Retrieves single study area configuration by ID."""
    area = get_study_area_by_id(study_area_id, db=db)
    if not area:
        raise HTTPException(status_code=404, detail=f"Study area '{study_area_id}' not found.")
    return area
