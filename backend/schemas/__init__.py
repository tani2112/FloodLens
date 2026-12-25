"""
FloodLens Pydantic Schemas
Strictly matching docs/API.md and docs/ARCHITECTURE.md specification contracts
"""

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field, model_validator


# 1. Study Area Schemas
class StudyAreaSchema(BaseModel):
    id: str = Field(..., example="scen-nepal-glof")
    name: str = Field(..., example="Lhende Khola & Bhote Koshi / Trishuli River Catchment")
    bbox: List[float] = Field(
        ..., description="[min_lon, min_lat, max_lon, max_lat]", example=[85.20, 27.90, 85.50, 28.40]
    )
    river: str = Field(..., example="Bhote Koshi / Trishuli River")
    damOrBlockage: str = Field(..., example="Rasuwagadhi Dam & Lhende Khola Barrier Lake")
    demDataset: str = Field(..., example="SRTM 30m / Copernicus DEM")
    satelliteDataset: Optional[str] = "Sentinel-1 / Sentinel-2"
    createdAt: Optional[str] = "2026-08-29T10:00:00Z"


# 2. Scenario Schemas
class ReleaseSchema(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    points: List[tuple[float, float]] = Field(min_length=2, max_length=5000)


class FacilitySchema(BaseModel):
    population: Optional[int] = Field(default=None, ge=0, le=100000000)
    source: Optional[str] = Field(default=None, max_length=200, pattern=r"\S")

    @model_validator(mode="after")
    def require_source(self):
        if self.population is not None and not self.source:
            raise ValueError("Population counts require a source")
        return self

    name: str = Field(min_length=1, max_length=80, pattern=r"\S")
    category: str = Field(min_length=1, max_length=40, pattern=r"\S")
    coords: tuple[float, float]


class ScenarioParametersSchema(BaseModel):
    facilities: List[FacilitySchema] = Field(default_factory=list, max_length=250)
    release: Optional[ReleaseSchema] = None

    @model_validator(mode="after")
    def validate_series(self):
        if self.release:
            points = self.release.points
            if (
                points[0][0] != 0
                or points[-1][0] < self.simulationDurationHr * 3600 - 1e-6
                or any(
                    not (0 <= q <= 1e7 and 0 <= t <= 86400) or (i and t <= points[i - 1][0])
                    for i, (t, q) in enumerate(points)
                )
            ):
                raise ValueError(
                    "Hydrograph requires increasing seconds starting at zero, full temporal coverage and non-negative flow."
                )
        return self

    timeStepSeconds: int = Field(default=5, ge=1, le=5)
    initialWaterLevelM: float = Field(
        default=50.0, gt=0, le=500, description="Initial reservoir water head (m)"
    )
    reservoirVolumeMm3: float = Field(
        default=10.0, gt=0, le=10000, description="Reservoir volume in Mm3"
    )
    damHeightM: Optional[float] = Field(default=None, description="Dam structure height (m)")
    breachWidthM: float = Field(default=100.0, gt=0, le=5000, description="Final breach width (m)")
    breachDepthM: Optional[float] = Field(default=None, description="Breach invert depth (m)")
    breachFormationTimeMin: float = Field(
        default=30.0, gt=0, le=720, description="Formation duration (min)"
    )
    simulationDurationHr: float = Field(
        default=1.0, ge=0.05, le=12, description="Simulation duration (hours)"
    )
    roughnessCoefficient: float = Field(default=0.035, gt=0, le=1, description="Manning n roughness")


HydrodynamicParametersSchema = ScenarioParametersSchema


class ScenarioCreateSchema(BaseModel):
    projectId: Optional[str] = None
    studyAreaId: str = Field(..., example="idukki-canonical")
    type: str = Field(
        ..., example="dam_break", description="dam_break, natural_blockage, glof, or water_release"
    )
    parameters: ScenarioParametersSchema


class ScenarioSchema(BaseModel):
    id: str
    studyAreaId: str
    type: str
    parameters: Dict[str, Any]
    createdAt: str


# 3. Simulation & Status Schemas
class SimulationCreateSchema(BaseModel):
    scenarioId: str = Field(..., example="scen-001")
    modelLevel: str = Field(
        ..., example="level1", description="level1, level2, sph_adapter, delft3d_adapter"
    )


class SimulationSchema(BaseModel):
    id: str
    scenarioId: str
    modelLevel: str
    status: str = Field(..., example="completed", description="pending, running, completed, failed")
    dataSource: str = "unknown"
    createdAt: str


class SimulationStageSchema(BaseModel):
    name: str
    status: str = Field(..., example="done", description="pending, running, done, failed")


class SimulationStatusSchema(BaseModel):
    status: str = "unknown"
    simulationId: str
    stage: str
    stagePercent: float
    stages: List[SimulationStageSchema]


# 4. Flood Results & Map Layers Schemas
class FloodResultSchema(BaseModel):
    analysis: Optional[Dict[str, Any]] = None
    simulationId: str
    floodAreaKm2: float
    maxDepthM: float
    maxVelocityMs: float
    arrivalTimeMin: Optional[float] = None
    durationHr: Optional[float] = None
    populationExposed: Optional[int] = None
    buildingsAffected: Optional[int] = None
    roadsAffectedKm: Optional[float] = None
    massBalanceErrorPercent: Optional[float] = None
    executionTimeSeconds: Optional[float] = None
    dataSource: str = "unknown"


class TimestepSummarySchema(BaseModel):
    timestepIndex: int
    timeMin: float
    floodAreaKm2: float
    maxDepthM: float
    maxVelocityMs: float
    discharge: Optional[float] = None


class TimelineSummarySchema(BaseModel):
    analysis: Optional[Dict[str, Any]] = None
    status: str = "available"
    simulationId: str
    timesteps: List[TimestepSummarySchema]
    dataSource: str = "unknown"


class FloodLayerLegendBinSchema(BaseModel):
    value: float
    color: str


class FloodLayerLegendSchema(BaseModel):
    unit: str
    bins: List[FloodLayerLegendBinSchema]


class FloodLayerSourceSchema(BaseModel):
    type: str = Field(..., example="geojson")
    url: Optional[str] = None
    data: Optional[Dict[str, Any]] = None


class FloodLayerSchema(BaseModel):
    simulationId: str
    kind: str = Field(..., example="vector", description="vector or raster")
    layerType: str = Field(
        ..., example="extent", description="extent, depth, velocity, arrivalTime, duration"
    )
    timestepMin: float
    source: FloodLayerSourceSchema
    legend: FloodLayerLegendSchema


# 5. Exposure & Early Warning Schemas
class ExposureResultSchema(BaseModel):
    maxVelocityMs: Optional[float] = None
    firstExposureMin: Optional[float] = None
    simulationId: str
    assetId: str
    assetType: str = Field(
        ..., example="village", description="village, road, bridge, hospital, school, agriculture"
    )
    name: str
    coordinates: Optional[List[float]] = None
    maxDepthM: float
    arrivalTimeMin: Optional[float] = None
    exposed: bool
    warningLevel: str = Field(..., example="critical", description="advisory, watch, warning, critical")
    exposureTier: Optional[str] = "CRITICAL"
    population: Optional[int] = None
    populationExposed: Optional[int] = None
    populationDataStatus: Optional[str] = "available"


class WarningSchema(BaseModel):
    simulationId: str
    villageId: str
    villageName: Optional[str] = None
    level: str = Field(..., example="critical", description="advisory, watch, warning, critical")
    arrivalTimeMin: Optional[float] = None
    maxDepthM: float
    maxVelocityMs: Optional[float] = None
    triggeredBy: str
    disclaimer: str = (
        "Scenario-based early-warning / decision-support output — not an official disaster warning."
    )


# 6. Comparison, Validation & Export Schemas
class ModelResultSchema(BaseModel):
    simulationId: str
    modelLevel: str
    result: FloodResultSchema


class ComparisonResultSchema(BaseModel):
    runA: ModelResultSchema
    runB: ModelResultSchema
    diff: Dict[str, Any]


class ValidationResultSchema(BaseModel):
    simulationId: str
    iou: Optional[float] = None
    precision: Optional[float] = None
    recall: Optional[float] = None
    f1: Optional[float] = None
    areaDifferenceKm2: Optional[float] = None
    observedExtent: Optional[Dict[str, Any]] = None
    simulatedExtent: Optional[Dict[str, Any]] = None
    status: str = "unavailable"
    reason: Optional[str] = None


class ExportRequestSchema(BaseModel):
    format: str = Field(..., example="geojson", description="geojson, shp, kml, geotiff, report_pdf")


class ExportJobSchema(BaseModel):
    jobId: Optional[str] = None
    simulationId: str
    format: str
    status: str = Field(..., example="ready", description="idle, preparing, ready, failed")
    downloadUrl: Optional[str] = None


# 7. Impact Analytics Schemas
class SettlementImpactItemSchema(BaseModel):
    maxVelocityMs: Optional[float] = None
    firstExposureMin: Optional[float] = None
    simulationId: str
    assetId: str
    assetType: str = "village"
    name: str
    coordinates: List[float]
    maxDepthM: float
    arrivalTimeMin: Optional[float] = None
    timeOfPeakDepthMin: Optional[float] = None
    durationInundatedMin: Optional[float] = None
    exposed: bool
    warningLevel: str
    exposureTier: str
    population: Optional[int] = None
    populationExposed: Optional[int] = None
    populationDataStatus: str = "requires_census_dataset"


class SettlementImpactSummarySchema(BaseModel):
    totalEvaluated: int
    totalAffected: int
    safeCount: int
    lowCount: int
    moderateCount: int
    highCount: int
    criticalCount: int
    earliestAffectedSettlement: Optional[str] = None
    latestAffectedSettlement: Optional[str] = None
    maxSettlementDepthM: float
    maxSettlementSeverity: str
    populationDataStatus: str = "requires_census_dataset"
    settlements: List[SettlementImpactItemSchema]


class RoadSegmentImpactSchema(BaseModel):
    firstExposureMin: Optional[float] = None
    maxDepthM: Optional[float] = None
    roadId: str
    name: str
    highwayType: str
    lengthKm: float
    affectedLengthKm: float
    affectedPercent: float
    severity: str = "SAFE"


class RoadImpactSummarySchema(BaseModel):
    status: str = "unknown"
    simulationId: str
    totalNetworkLengthKm: float
    affectedRoadsLengthKm: float
    unaffectedLengthKm: float
    affectedPercent: float
    affectedSegmentsCount: int
    firstTimestepAffectedMin: Optional[float] = None
    peakAffectedRoadLengthKm: float
    affectedSegments: List[RoadSegmentImpactSchema] = []
    roadImpactTimeline: List[Dict[str, Any]] = []


class InfrastructureImpactSummarySchema(BaseModel):
    status: str = Field("dataset_unavailable", description="available or dataset_unavailable")
    message: str
    evaluatedAssetsCount: int = 0
    affectedAssetsCount: int = 0
    assets: List[Dict[str, Any]] = []


class ImpactTimelineItemSchema(BaseModel):
    timestepIndex: int
    timeMin: float
    floodAreaKm2: float
    maxDepthM: float
    maxVelocityMs: float
    settlementsAffectedCount: int
    criticalSettlementsCount: int
    affectedRoadsLengthKm: float
    affectedPercent: float


class ImpactTimelineSchema(BaseModel):
    status: str = "available"
    simulationId: str
    firstInundationTimeMin: Optional[float] = None
    peakInundationAreaTimeMin: Optional[float] = None
    peakDepthTimeMin: Optional[float] = None
    peakVelocityTimeMin: Optional[float] = None
    settlementFirstImpactTimeMin: Optional[float] = None
    roadFirstImpactTimeMin: Optional[float] = None
    timeline: List[ImpactTimelineItemSchema] = []


class SeveritySummarySchema(BaseModel):
    overallImpactSeverity: str
    advisoryLevel: str
    primaryRiskFactors: List[str] = []


class ImpactSummarySchema(BaseModel):
    dataSource: str = "unknown"
    simulationId: str
    scenarioType: str = "dam_break"
    modelLevel: str = "level1"
    floodMetrics: Dict[str, Any]
    settlementMetrics: SettlementImpactSummarySchema
    roadMetrics: RoadImpactSummarySchema
    infrastructureMetrics: InfrastructureImpactSummarySchema
    temporalMetrics: Dict[str, Any]
    severitySummary: SeveritySummarySchema
    scientificDisclaimer: str = (
        "Scenario-based early-warning / decision-support output — not an official disaster warning."
    )
