from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.db import get_db
from backend.schemas import ValidationResultSchema
from backend.services.result_service import simulation_exists

router = APIRouter(prefix="/validation", tags=["Validation"])


@router.get("/{simulation_id}", response_model=ValidationResultSchema)
def get_validation_endpoint(simulation_id: str, db: Session = Depends(get_db)):
    """Retrieves satellite observation validation metrics."""
    if not simulation_exists(simulation_id, db=db):
        raise HTTPException(status_code=404, detail=f"Simulation '{simulation_id}' not found.")

    return ValidationResultSchema(
        simulationId=simulation_id, reason="No time-matched independent observation has been supplied."
    )
