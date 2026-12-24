"""Expose recorded assessments. Never reconstruct time series from aggregate KPIs."""

import json

from backend.services.result_service import (
    artifact,
    get_flood_results,
    simulation_exists,
)
from gis.basins import BASINS, ROOT
from gis.exposure import calculate_settlement_impact_summary, classify_exposure_severity


def get_impact_summary(simulation_id, db=None):
    if not simulation_exists(simulation_id, db):
        return None
    saved = artifact(simulation_id, "impact_summary.json")
    if saved:
        return saved
    demo = simulation_id in (BASINS["NP"]["example"], "TRI-2025-08-26-001")
    observed = artifact(simulation_id, "exposure.json") or {}
    sites = observed.get("villageExposure", [])
    roads = observed.get("roadExposure", {})
    infra = {"message": "No associated infrastructure dataset.", "status": "dataset_unavailable"}
    if demo:
        data = json.loads((ROOT / "frontend/src/data/nepal-impact.json").read_text())
        for i, p in enumerate(BASINS["NP"]["places"]):
            level, tier = classify_exposure_severity(p["depth"], p["arrival"])
            sites.append(
                dict(
                    simulationId=simulation_id,
                    assetId=f"NP-{i}",
                    name=p["name"],
                    coordinates=p["coords"],
                    maxDepthM=p["depth"],
                    arrivalTimeMin=p["arrival"],
                    exposed=tier != "SAFE",
                    warningLevel=level,
                    exposureTier=tier,
                    populationDataStatus="requires_census_dataset",
                )
            )
        roads = dict(data["roads"], status="demo")
        infra = dict(
            message="Illustrative assets",
            status="demo",
            assets=data["assets"],
            evaluatedAssetsCount=len(data["assets"]),
            affectedAssetsCount=sum(a.get("maxDepthM", 0) >= 0.1 for a in data["assets"]),
        )
    else:
        for site in sites:
            site.update(
                population=None, populationExposed=None, populationDataStatus="requires_census_dataset"
            )
    summary = calculate_settlement_impact_summary(sites)
    road = {
        "totalNetworkLengthKm": 0,
        "affectedRoadsLengthKm": 0,
        "unaffectedLengthKm": 0,
        "affectedPercent": 0,
        "affectedSegmentsCount": 0,
        "peakAffectedRoadLengthKm": 0,
        "status": "dataset_unavailable",
        **roads,
        "simulationId": simulation_id,
    }
    result = get_flood_results(simulation_id, db)
    severity = summary["maxSettlementSeverity"] if sites else "unavailable"
    return dict(
        simulationId=simulation_id,
        dataSource="demo" if demo else "legacy",
        scenarioType="glof" if demo else "unknown",
        modelLevel="demo" if demo else "legacy",
        floodMetrics=result.model_dump() if result else {},
        settlementMetrics=summary,
        roadMetrics=road,
        infrastructureMetrics=infra,
        temporalMetrics={},
        severitySummary=dict(
            overallImpactSeverity=severity, advisoryLevel=severity, primaryRiskFactors=[]
        ),
        scientificDisclaimer="Illustrative example."
        if demo
        else "Partial archive. Exposure inputs and timestamps are unverified.",
    )


def get_impact_timeline(simulation_id, db=None):
    if not simulation_exists(simulation_id, db):
        return None
    return artifact(simulation_id, "impact_timeline.json") or dict(
        simulationId=simulation_id, timeline=[], status="unavailable"
    )
