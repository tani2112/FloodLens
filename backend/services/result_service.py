"""
FloodLens Backend — Result Service
Retrieves simulation summary KPI metrics, flood layer descriptors, exposure tables,
decision-support warnings, and safely serves result files from data/results/<simulation_id>/.
Supports database query via SQLAlchemy models with fallback to local filesystem artifacts.
"""

import json
import os
import re
from pathlib import Path
from typing import List, Optional

from sqlalchemy.orm import Session

from backend.models.database import SimulationModel, SimulationResultModel
from backend.schemas import (
    ExposureResultSchema,
    FloodLayerSchema,
    FloodResultSchema,
    TimelineSummarySchema,
    TimestepSummarySchema,
    WarningSchema,
)


def get_simulation_result_dir(simulation_id: str) -> str:
    """Returns canonical directory path for simulation results."""
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", simulation_id):
        return os.path.abspath("data/results/.invalid")
    if simulation_id == "sim-level1-default":
        simulation_id = "sim-idukki-l1-canonical"
    return os.path.abspath(os.path.join("data", "results", simulation_id))


def simulation_exists(simulation_id: str, db: Optional[Session] = None) -> bool:
    """Checks if simulation exists in database or disk results directory."""
    if db:
        sim = db.query(SimulationModel).filter(SimulationModel.id == simulation_id).first()
        if sim:
            return True
    meta_path = os.path.join(get_simulation_result_dir(simulation_id), "metadata.json")
    return os.path.exists(meta_path)


def artifact(simulation_id, filename):
    path = Path(get_simulation_result_dir(simulation_id)) / filename
    if path.is_symlink() or path.parent.is_symlink():
        return None
    try:
        with path.open(encoding="utf8") as stream:
            return json.load(stream)
    except (ValueError, OSError):
        return None


def get_flood_results(simulation_id: str, db: Optional[Session] = None) -> Optional[FloodResultSchema]:
    meta = artifact(simulation_id, "metadata.json") or {}
    stats = meta.get("summary_stats", {})
    analysis = meta.get("analysis")
    row = db.query(SimulationResultModel).filter_by(simulation_id=simulation_id).first() if db else None
    if not row and not stats:
        return None
    if db:
        run = db.get(SimulationModel, simulation_id)
        if run and run.status != "completed":
            return None
    return FloodResultSchema(
        simulationId=simulation_id,
        analysis=analysis,
        floodAreaKm2=row.flood_area_km2 if row else stats["total_flood_area_km2"],
        maxDepthM=row.max_depth_m if row else stats["max_depth_m"],
        maxVelocityMs=row.max_velocity_ms if row else stats["max_velocity_ms"],
        arrivalTimeMin=stats.get("min_arrival_time_min", row.arrival_time_min if row else None),
        durationHr=row.duration_hr if row else meta.get("duration_hr"),
        roadsAffectedKm=meta.get(
            "roads_affected_km", row.roads_affected_km if row and row.roads_affected_km else None
        ),
        massBalanceErrorPercent=row.mass_balance_error_percent
        if row
        else meta.get("mass_balance_info", {}).get("mass_balance_error_percent"),
        executionTimeSeconds=row.execution_time_seconds if row else meta.get("execution_time_seconds"),
        dataSource=row.data_source if row else meta.get("data_source", "unknown"),
    )


def get_simulation_timeline(
    simulation_id: str, db: Optional[Session] = None
) -> Optional[TimelineSummarySchema]:
    if not simulation_exists(simulation_id, db):
        return None
    data = artifact(simulation_id, "timeline.json")
    if data and data.get("timesteps"):
        return TimelineSummarySchema(
            simulationId=simulation_id,
            timesteps=data["timesteps"],
            analysis=data.get("analysis"),
            dataSource=data.get("data_source", "unknown"),
        )

    if simulation_id in ("NP-2026-08-26-001", "TRI-2025-08-26-001"):
        from gis.basins import BASINS

        return TimelineSummarySchema(
            simulationId=simulation_id,
            dataSource="demo",
            timesteps=[
                TimestepSummarySchema(
                    timestepIndex=i,
                    timeMin=f["minute"],
                    floodAreaKm2=f["area"],
                    maxDepthM=f["depth"],
                    maxVelocityMs=f["velocity"],
                    discharge=f["discharge"],
                )
                for i, f in enumerate(BASINS["NP"]["frames"])
            ],
        )

    return TimelineSummarySchema(simulationId=simulation_id, timesteps=[], status="unavailable")


def get_flood_layers(
    simulation_id: str, timestep: Optional[int] = -1, db: Optional[Session] = None
) -> Optional[List[FloodLayerSchema]]:
    """Retrieves MapLibre layer descriptors for simulation."""
    if not simulation_exists(simulation_id, db):
        return None

    layers_data = artifact(simulation_id, "flood_layers.json") or []
    if timestep is not None and timestep != -1:
        timeline = artifact(simulation_id, "timeline.json") or {}
        steps = timeline.get("timesteps", [])
        if not 0 <= timestep < len(steps):
            return None
        filename = f"flood_extent_t{timestep}.geojson"
        if not get_safe_result_file_path(simulation_id, filename, db):
            return None
        for layer in layers_data:
            layer["timestepMin"] = steps[timestep]["timeMin"]
            layer["source"] = {
                "type": "geojson",
                "url": f"/api/v1/simulations/{simulation_id}/files/{filename}",
            }
    return [FloodLayerSchema(**layer) for layer in layers_data]


def get_exposure_results(
    simulation_id: str, db: Optional[Session] = None
) -> Optional[List[ExposureResultSchema]]:
    """Retrieves settlement exposure list."""
    if not simulation_exists(simulation_id, db):
        return None

    data = artifact(simulation_id, "exposure.json")
    v_exp = []
    if data:
        v_exp = data.get("villageExposure", [])
    else:
        from backend.services.impact_service import get_impact_summary

        imp_summary = get_impact_summary(simulation_id, db=db)
        if imp_summary and "settlementMetrics" in imp_summary:
            v_exp = imp_summary["settlementMetrics"].get("settlements", [])

    res = []
    for item in v_exp:
        res.append(
            ExposureResultSchema(
                simulationId=item.get("simulationId", simulation_id),
                assetId=item.get("assetId", "v-001"),
                assetType=item.get("assetType", "village"),
                name=item.get("name", "Settlement"),
                coordinates=item.get("coordinates"),
                maxVelocityMs=item.get("maxVelocityMs"),
                firstExposureMin=item.get("firstExposureMin"),
                maxDepthM=item.get("maxDepthM", 0.0),
                arrivalTimeMin=item.get("arrivalTimeMin"),
                exposed=item.get("exposed", False),
                warningLevel=item.get("warningLevel", "advisory"),
                exposureTier=item.get("exposureTier", "SAFE"),
                population=item.get("population"),
                populationExposed=item.get("populationExposed"),
                populationDataStatus=item.get("populationDataStatus", "available"),
            )
        )
    return res


def get_warning_alerts(
    simulation_id: str, db: Optional[Session] = None
) -> Optional[List[WarningSchema]]:
    """Retrieves decision-support warnings for simulation."""
    if not simulation_exists(simulation_id, db):
        return None

    exp_path = os.path.join(get_simulation_result_dir(simulation_id), "exposure.json")
    if not os.path.exists(exp_path):
        if simulation_id in ("NP-2026-08-26-001", "TRI-2025-08-26-001"):
            from gis.warning_engine import generate_warning_alerts

            sites = [s.model_dump() for s in get_exposure_results(simulation_id, db)]
            return [WarningSchema(**w) for w in generate_warning_alerts(sites, simulation_id)]
        return []

    warnings_data = (artifact(simulation_id, "exposure.json") or {}).get("warnings", [])

    res = []
    for w in warnings_data:
        res.append(WarningSchema(**w))
    return res


def get_safe_result_file_path(
    simulation_id: str, filename: str, db: Optional[Session] = None
) -> Optional[str]:
    """
    Validates filename and returns safe absolute path within data/results/<simulation_id>/
    Prevents path traversal attacks (e.g. filename='../../etc/passwd').
    """
    base_dir = get_simulation_result_dir(simulation_id)
    if not os.path.exists(base_dir):
        return None

    if os.path.basename(filename) != filename or os.path.basename(simulation_id) != simulation_id:
        return None
    safe_name = os.path.basename(filename)
    target_path = os.path.abspath(os.path.join(base_dir, safe_name))

    if not target_path.startswith(base_dir):
        return None

    if not re.fullmatch(
        r"(?:metadata|timeline|impact_summary|impact_timeline|exposure|flood_layers)\.json|flood_extent(?:_t[0-9]+)?\.geojson",
        filename,
    ):
        return None
    if os.path.realpath(target_path) != target_path:
        return None
    if filename == "metadata.json" and not artifact(simulation_id, filename):
        return None
    if os.path.isfile(target_path):
        return target_path

    return None
