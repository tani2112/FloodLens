"""
FloodLens API v1 Router Aggregator
Combines all v1 domain routers under the /api/v1 prefix.
"""

from fastapi import APIRouter, Depends

from backend.routers.v1 import (
    accounts,
    comparison,
    exports,
    exposure,
    layers,
    results,
    scenarios,
    simulations,
    study_areas,
    validation,
    warnings,
)
from backend.services.access import guard

v1_router = APIRouter(prefix="/v1", dependencies=[Depends(guard)])
v1_router.include_router(accounts.router)

v1_router.include_router(study_areas.router)
v1_router.include_router(scenarios.router)
v1_router.include_router(simulations.router)
v1_router.include_router(results.router)
v1_router.include_router(layers.router)
v1_router.include_router(exposure.router)
v1_router.include_router(warnings.router)
v1_router.include_router(comparison.router)
v1_router.include_router(validation.router)
v1_router.include_router(exports.router)
