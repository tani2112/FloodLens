import logging
import os

from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

from backend.config import settings

logger = logging.getLogger("floodlens.backend")

# Ensure data directory exists before database initialization
db_url = settings.DATABASE_URL
if db_url.startswith("sqlite:///"):
    db_path = db_url.replace("sqlite:///", "")
    db_dir = os.path.dirname(os.path.abspath(db_path))
    if db_dir and not os.path.exists(db_dir):
        os.makedirs(db_dir, exist_ok=True)

engine_kwargs = {}
if "sqlite" in db_url:
    engine_kwargs["connect_args"] = {"check_same_thread": False}

engine = create_engine(db_url, **engine_kwargs)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db():
    from backend.models import workspace  # noqa: F401
    from backend.models.database import (
        ScenarioModel,
        SimulationModel,
        SimulationResultModel,
        StudyAreaModel,
    )

    Base.metadata.create_all(bind=engine)

    db = SessionLocal()
    try:
        from gis.basins import BASINS

        for basin in BASINS.values():
            if db.get(StudyAreaModel, basin["id"]) is None:
                db.add(
                    StudyAreaModel(
                        id=basin["id"],
                        name=basin["name"],
                        bbox=basin["bounds"],
                        description=basin["location"],
                        river=basin["river"],
                        dam_or_blockage=basin["origin"],
                        dem_dataset=f"Mapzen terrain, {basin['cell']} m screening grid",
                        satellite_dataset=None,
                    )
                )
        db.flush()
        for key, scenario_id, kind in [
            ("IN", "scen-idukki-default", "dam_break"),
            ("NP", "scen-nepal-glof", "glof"),
        ]:
            if not db.get(ScenarioModel, scenario_id):
                db.add(
                    ScenarioModel(
                        id=scenario_id,
                        study_area_id=BASINS[key]["id"],
                        type=kind,
                        parameters={
                            "initialWaterLevelM": 38,
                            "reservoirVolumeMm3": 14.6,
                            "breachWidthM": 85,
                            "breachFormationTimeMin": 18,
                            "simulationDurationHr": 0.5,
                            "roughnessCoefficient": 0.035,
                        },
                    )
                )
        db.flush()
        # Older builds marked sample records as active solver jobs indefinitely.
        for sample_id in ("NP-2026-08-26-001", "TRI-2025-08-26-001"):
            sample = db.get(SimulationModel, sample_id)
            if sample is None:
                frames = BASINS["NP"]["frames"]
                sample = SimulationModel(
                    id=sample_id,
                    scenario_id="scen-nepal-glof",
                    model_level="level1",
                    status="completed",
                    stage="Completed",
                    stage_percent=100,
                    data_source="demo",
                )
                sample.result = SimulationResultModel(
                    id=f"res-{sample_id}",
                    simulation_id=sample_id,
                    data_source="demo",
                    flood_area_km2=max(f["area"] for f in frames),
                    max_depth_m=max(f["depth"] for f in frames),
                    max_velocity_ms=max(f["velocity"] for f in frames),
                    duration_hr=frames[-1]["minute"] / 60,
                    arrival_time_min=min(p["arrival"] for p in BASINS["NP"]["places"]),
                    roads_affected_km=12.6,
                )
                db.add(sample)
            elif sample.data_source == "dem_raster" and sample.scenario_id == "scen-nepal-glof":
                sample.status, sample.stage_percent, sample.stage = "completed", 100, "Completed"
                sample.data_source = "demo"
                if sample.result:
                    sample.result.data_source = "demo"
        db.commit()

    except Exception as e:
        db.rollback()
        logger.warning(f"[DB Init Warning] Failed seeding canonical data: {e}")
    finally:
        db.close()
