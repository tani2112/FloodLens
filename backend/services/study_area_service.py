from gis.basins import BASINS
from typing import List, Optional
from sqlalchemy.orm import Session
from backend.schemas import StudyAreaSchema
from backend.models.database import StudyAreaModel

def get_all_study_areas(db: Optional[Session] = None) -> List[StudyAreaSchema]:
    if db:
        areas = db.query(StudyAreaModel).order_by(StudyAreaModel.id).all()
        if areas:
            return [
                StudyAreaSchema(
                    id=a.id,
                    name=a.name,
                    bbox=tuple(a.bbox),
                    river=a.river,
                    damOrBlockage=a.dam_or_blockage,
                    demDataset=a.dem_dataset,
                    satelliteDataset=a.satellite_dataset,
                    createdAt=a.created_at
                )
                for a in areas
            ]
    
    return [
        StudyAreaSchema(
            id=b["id"], name=b["name"], bbox=b["bounds"], river=b["river"],
            damOrBlockage=b["origin"], demDataset=f'Mapzen terrain, {b["cell"]} m screening grid',
            satelliteDataset=None,
        )
        for b in BASINS.values()
    ]

list_study_areas = get_all_study_areas
get_canonical_aoi_data = lambda db=None: get_all_study_areas(db)[0] if get_all_study_areas(db) else None

def get_study_area_by_id(study_area_id: str, db: Optional[Session] = None) -> Optional[StudyAreaSchema]:
    if db:
        a = db.query(StudyAreaModel).filter(StudyAreaModel.id == study_area_id).first()
        if a:
            return StudyAreaSchema(
                id=a.id,
                name=a.name,
                bbox=tuple(a.bbox),
                river=a.river,
                damOrBlockage=a.dam_or_blockage,
                demDataset=a.dem_dataset,
                satelliteDataset=a.satellite_dataset,
                createdAt=a.created_at
            )
    
    areas = get_all_study_areas(db)
    for area in areas:
        if area.id == study_area_id:
            return area
    
    return None
