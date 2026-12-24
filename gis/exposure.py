"""
FloodLens GIS Processing Layer — Exposure & Impact Analysis Engine
Computes spatial point-in-polygon and grid sampling intersections for villages, roads, and infrastructure.
Authoritative contract matching docs/ARCHITECTURE.md, docs/API.md, and Phase 12 specs.
"""

import json
import math
import os
from functools import lru_cache
from typing import Any, Dict, List, Tuple

import numpy as np
from pyproj import Geod, Transformer
from rasterio.transform import Affine

from simulation.engine import StandardGridResult
from simulation.metrics import EXTENT


@lru_cache(maxsize=32)
def projection(crs):
    return Transformer.from_crs("EPSG:4326", crs, always_xy=True)


def pixel(lon, lat, meta):
    if meta.crs == "LOCAL":
        raise ValueError("Grid has no geographic reference")
    if meta.bounds and meta.crs == "EPSG:4326":
        w, s, e, n = meta.bounds
        return (lon - w) * meta.width / (e - w), (n - lat) * meta.height / (n - s)
    return ~Affine(*meta.transform) * projection(meta.crs).transform(lon, lat)


def wgs84_to_grid_idx(lon, lat, meta):
    x, y = pixel(lon, lat, meta)
    if 0 <= x < meta.width and 0 <= y < meta.height:
        return int(y), int(x)
    return None


def layer(source):
    if isinstance(source, dict):
        return source.get("features", [])
    if source and os.path.isfile(source):
        with open(source) as f:
            return json.load(f)["features"]
    return []


def classify_exposure_severity(
    max_depth_m: float, arrival_time_min: float, depth_threshold_m: float = 0.10
) -> Tuple[str, str]:
    """
    Categorizes settlement exposure severity based on depth and arrival time thresholds.
    """
    if max_depth_m < depth_threshold_m:
        return "advisory", "SAFE"
    elif max_depth_m < 0.30:
        return "advisory", "LOW"
    elif max_depth_m < 1.00:
        return "watch", "MODERATE"
    elif max_depth_m < 2.50:
        if arrival_time_min is not None and arrival_time_min < 15.0:
            return "critical", "CRITICAL"
        return "warning", "HIGH"
    else:
        return "critical", "CRITICAL"


def calculate_village_exposure(
    villages_geojson_path: Any, grid_result: StandardGridResult, depth_threshold_m: float = 0.10
) -> List[Dict[str, Any]]:
    """
    Computes spatial intersection between flood simulation grid state and downstream settlement nodes.
    Computes per-settlement time of peak depth and duration inundated if temporal grid slices exist.
    """
    if grid_result.depth_array is None:
        raise ValueError("StandardGridResult lacks depth_array")

    final_depth_grid = grid_result.depth_array[-1]
    arrival_grid = grid_result.arrival_time_array
    meta = grid_result.grid_meta
    sim_id = grid_result.simulation_id
    num_timesteps = grid_result.depth_array.shape[0] if grid_result.depth_array.ndim == 3 else 1

    features = layer(villages_geojson_path)
    results = []

    for feat in features:
        props = feat.get("properties", {})
        geom = feat.get("geometry", {})
        coords = geom["coordinates"]

        lon, lat = coords[0], coords[1]
        cell = wgs84_to_grid_idx(lon, lat, meta)
        if cell is None:
            continue
        row, col = cell

        r_min, r_max = max(0, row - 2), min(meta.height, row + 3)
        c_min, c_max = max(0, col - 2), min(meta.width, col + 3)

        sub_depth = final_depth_grid[r_min:r_max, c_min:c_max]
        v_depth = float(np.max(sub_depth)) if sub_depth.size > 0 else 0.0

        if arrival_grid is not None:
            sub_arr = arrival_grid[r_min:r_max, c_min:c_max]
            valid_arr = sub_arr[~np.isnan(sub_arr)]
            v_arrival = float(np.min(valid_arr)) if len(valid_arr) > 0 else None
        else:
            v_arrival = None

        # Compute temporal peak depth time and duration if 3D array exists
        time_of_peak_min = None
        duration_inundated_min = None

        if grid_result.depth_array.ndim == 3 and num_timesteps > 1:
            depth_series = []
            for t_idx in range(num_timesteps):
                slice_depth = grid_result.depth_array[t_idx, r_min:r_max, c_min:c_max]
                depth_series.append(float(np.max(slice_depth)) if slice_depth.size > 0 else 0.0)

            v_depth = max(depth_series)
            peak_step = int(np.argmax(depth_series))
            if meta.timesteps and peak_step < len(meta.timesteps):
                time_of_peak_min = round(float(meta.timesteps[peak_step]), 1)

            # Right endpoint estimate over irregularly sampled frames.
            duration_inundated_min = sum(
                meta.timesteps[i] - meta.timesteps[i - 1]
                for i, d in enumerate(depth_series)
                if i and d >= depth_threshold_m
            )

        window = np.s_[r_min:r_max, c_min:c_max]
        if grid_result.peak_depth is not None:
            peak = grid_result.peak_depth[window]
            v_depth = float(peak.max())
            times = grid_result.depth_peak_min[window][peak == v_depth]
            time_of_peak_min = float(times.min()) if v_depth else None
        velocity = None
        if grid_result.peak_velocity is not None and v_depth >= depth_threshold_m:
            velocity = float(grid_result.peak_velocity[window].max())
        first = None
        if grid_result.first_exposure_min is not None:
            times = grid_result.first_exposure_min[window]
            if np.isfinite(times).any():
                first = float(np.nanmin(times))

        exposed = bool(v_depth >= depth_threshold_m)
        warning_level, exposure_tier = classify_exposure_severity(v_depth, v_arrival, depth_threshold_m)

        raw_pop = props.get("population")
        pop_exposed = None if raw_pop is None else (int(raw_pop) if exposed else 0)

        asset_id = props.get("id", f"v-{len(results) + 1:03d}")
        asset_name = props.get("name", "Unnamed Settlement")

        exp_record = {
            "simulationId": sim_id,
            "assetId": asset_id,
            "assetType": "village",
            "name": asset_name,
            "coordinates": [lon, lat],
            "maxDepthM": v_depth,
            "maxVelocityMs": velocity,
            "firstExposureMin": first,
            "arrivalTimeMin": v_arrival,
            "timeOfPeakDepthMin": time_of_peak_min,
            "durationInundatedMin": duration_inundated_min,
            "exposed": exposed,
            "warningLevel": warning_level,
            "exposureTier": exposure_tier,
            "population": raw_pop,
            "populationExposed": pop_exposed,
            "populationDataStatus": "available" if raw_pop is not None else "requires_census_dataset",
        }
        results.append(exp_record)

    return results


def calculate_settlement_impact_summary(village_exposure: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Computes aggregate metrics for evaluated settlements.
    """
    total_eval = len(village_exposure)
    affected_list = [v for v in village_exposure if v.get("exposed")]
    total_affected = len(affected_list)

    safe_cnt = sum(1 for v in village_exposure if v.get("exposureTier") == "SAFE")
    low_cnt = sum(1 for v in village_exposure if v.get("exposureTier") == "LOW")
    mod_cnt = sum(1 for v in village_exposure if v.get("exposureTier") == "MODERATE")
    high_cnt = sum(1 for v in village_exposure if v.get("exposureTier") == "HIGH")
    crit_cnt = sum(1 for v in village_exposure if v.get("exposureTier") == "CRITICAL")

    earliest_name = None
    earliest_time = float("inf")
    latest_name = None
    latest_time = -1.0

    for v in affected_list:
        arr_t = v.get("arrivalTimeMin")
        if arr_t is not None:
            if arr_t < earliest_time:
                earliest_time = arr_t
                earliest_name = v.get("name")
            if arr_t > latest_time:
                latest_time = arr_t
                latest_name = v.get("name")

    earliest_str = f"{earliest_name} ({earliest_time:.1f} min)" if earliest_name else "None"
    latest_str = f"{latest_name} ({latest_time:.1f} min)" if latest_name else "None"

    max_d = max([v.get("maxDepthM", 0.0) for v in village_exposure], default=0.0)

    tier_order = ["SAFE", "LOW", "MODERATE", "HIGH", "CRITICAL"]
    max_tier = "SAFE"
    for v in village_exposure:
        t = v.get("exposureTier", "SAFE")
        if t in tier_order and tier_order.index(t) > tier_order.index(max_tier):
            max_tier = t

    has_missing_pop = any(
        v.get("populationDataStatus") == "requires_census_dataset" for v in village_exposure
    )
    pop_status = "requires_census_dataset" if not total_eval or has_missing_pop else "available"

    return {
        "totalEvaluated": total_eval,
        "totalAffected": total_affected,
        "safeCount": safe_cnt,
        "lowCount": low_cnt,
        "moderateCount": mod_cnt,
        "highCount": high_cnt,
        "criticalCount": crit_cnt,
        "earliestAffectedSettlement": earliest_str,
        "latestAffectedSettlement": latest_str,
        "maxSettlementDepthM": round(max_d, 2),
        "maxSettlementSeverity": max_tier,
        "populationDataStatus": pop_status,
        "settlements": village_exposure,
    }


def road_pieces(coords, meta):
    """Split each segment at grid lines, clipping to coverage before counting length."""
    geod = Geod(ellps="WGS84")
    for (lon, lat), (lon2, lat2) in zip(coords, coords[1:]):
        x, y = pixel(lon, lat, meta)
        u, v = pixel(lon2, lat2, meta)
        cuts = {0.0, 1.0}
        for a, b, limit in [(x, u, meta.width), (y, v, meta.height)]:
            if a == b:
                continue
            for n in range(max(0, math.ceil(min(a, b))), min(limit, math.floor(max(a, b))) + 1):
                cuts.add((n - a) / (b - a))
        length = geod.inv(lon, lat, lon2, lat2)[2] / 1000
        cuts = sorted(cuts)
        for h, k in zip(cuts, cuts[1:]):
            t = (h + k) / 2
            c, r = math.floor(x + t * (u - x)), math.floor(y + t * (v - y))
            if 0 <= c < meta.width and 0 <= r < meta.height and k > h:
                yield r, c, (k - h) * length


def calculate_road_exposure(roads_geojson_path, grid_result, depth_threshold_m=EXTENT):
    depths = grid_result.depth_array
    if depths is None:
        raise ValueError("Missing water depths")
    meta = grid_result.grid_meta
    totals = np.zeros(len(depths))
    total = affected = 0.0
    segments = []
    first_time = None
    for f in layer(roads_geojson_path):
        if f["geometry"]["type"] != "LineString":
            continue
        props = f["properties"]
        reached = length = max_depth = 0.0
        first = None
        for r, c, km in road_pieces(f["geometry"]["coordinates"], meta):
            length += km
            marks = depths[:, r, c] >= depth_threshold_m
            totals[marks] += km
            d = float(
                grid_result.peak_depth[r, c]
                if grid_result.peak_depth is not None
                else depths[:, r, c].max()
            )
            if d >= depth_threshold_m:
                max_depth = max(max_depth, d)
                reached += km
                t = (
                    float(grid_result.first_exposure_min[r, c])
                    if grid_result.first_exposure_min is not None
                    else meta.timesteps[int(np.argmax(marks))]
                )
                first = t if first is None else min(first, t)
        total += length
        affected += reached
        if reached:
            first_time = first if first_time is None else min(first_time, first)
            segments.append(
                {
                    "roadId": props.get("id", str(len(segments))),
                    "name": props.get("name", "Unnamed road"),
                    "highwayType": props.get("highway", "unclassified"),
                    "lengthKm": length,
                    "affectedLengthKm": reached,
                    "affectedPercent": 100 * reached / length,
                    "firstExposureMin": first,
                    "maxDepthM": max_depth,
                    "severity": "exposed",
                }
            )
    timeline = (
        [
            {
                "timestepIndex": i,
                "timeMin": meta.timesteps[i],
                "affectedRoadsLengthKm": float(k),
                "affectedPercent": float(100 * k / total),
            }
            for i, k in enumerate(totals)
        ]
        if total
        else []
    )
    return {
        "simulationId": grid_result.simulation_id,
        "status": "sample" if total else "dataset_unavailable",
        "totalNetworkLengthKm": total,
        "affectedRoadsLengthKm": affected,
        "unaffectedLengthKm": total - affected,
        "affectedPercent": 100 * affected / total if total else 0,
        "affectedSegmentsCount": len(segments),
        "firstTimestepAffectedMin": first_time,
        "peakAffectedRoadLengthKm": float(totals.max()),
        "affectedSegments": segments,
        "roadImpactTimeline": timeline,
    }


def calculate_infrastructure_exposure(
    infrastructure_geojson_path: str,
    grid_result: StandardGridResult,
    asset_type: str = "critical_infrastructure",
) -> Dict[str, Any]:
    """
    Extensible infrastructure exposure calculator for hospitals, schools, bridges, or emergency facilities.
    Returns explicit 'dataset_unavailable' status if dataset does not exist on disk (never fabricates data).
    """
    if not layer(infrastructure_geojson_path):
        return {
            "status": "dataset_unavailable",
            "message": "Critical infrastructure dataset (hospitals, schools, emergency facilities) unavailable for this AOI. Schema ready for future spatial ingestion.",
            "evaluatedAssetsCount": 0,
            "affectedAssetsCount": 0,
            "assets": [],
        }

    features = layer(infrastructure_geojson_path)
    results = []
    meta = grid_result.grid_meta
    depth_grid = (
        grid_result.peak_depth
        if grid_result.peak_depth is not None
        else grid_result.depth_array.max(axis=0)
    )

    affected_count = 0
    for feat in features:
        props = feat.get("properties", {})
        geom = feat.get("geometry", {})
        coords = geom["coordinates"]

        cell = wgs84_to_grid_idx(*coords, meta)
        if cell is None:
            continue
        r, c = cell
        d = float(depth_grid[r, c]) if depth_grid is not None else 0.0
        is_exp = d >= 0.10
        if is_exp:
            affected_count += 1

        results.append(
            {
                "simulationId": grid_result.simulation_id,
                "assetId": props.get("id", f"infra-{len(results) + 1:03d}"),
                "assetType": props.get("category", asset_type),
                "name": props.get("name", "Critical Asset"),
                "coordinates": coords,
                "maxDepthM": d,
                "maxVelocityMs": float(grid_result.peak_velocity[r, c])
                if grid_result.peak_velocity is not None and is_exp
                else None,
                "arrivalTimeMin": float(grid_result.arrival_time_array[r, c])
                if grid_result.arrival_time_array is not None
                and np.isfinite(grid_result.arrival_time_array[r, c])
                else None,
                "exposed": is_exp,
            }
        )

    return {
        "status": "available",
        "message": f"Evaluated {len(results)} user-supplied infrastructure points.",
        "evaluatedAssetsCount": len(results),
        "affectedAssetsCount": affected_count,
        "assets": results,
    }


def calculate_temporal_impact_milestones(
    grid_result: StandardGridResult,
    village_exposure: List[Dict[str, Any]],
    road_exposure: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Calculates key temporal milestone timestamps for flood onset, peak area, peak depth, peak velocity, and asset impacts.
    """
    meta = grid_result.grid_meta
    timesteps = meta.timesteps or [0.0, 5.0, 10.0, 15.0, 20.0, 25.0, 30.0, 45.0, 60.0]

    num_ts = len(grid_result.depth_array)
    first_inundation_time = None
    peak_area_time = timesteps[-1] if timesteps else 60.0
    peak_depth_time = timesteps[0] if timesteps else 0.0
    peak_velocity_time = timesteps[0] if timesteps else 0.0

    max_area = 0.0
    max_d = 0.0
    max_v = 0.0

    timeline_items = []

    for idx in range(num_ts):
        t_min = timesteps[idx]
        area_km2 = 0.0
        d_val = 0.0
        v_val = 0.0

        if grid_result.depth_array is not None and idx < grid_result.depth_array.shape[0]:
            d_grid = grid_result.depth_array[idx]
            v_grid = grid_result.velocity_array[idx] if grid_result.velocity_array is not None else None
            inundated = d_grid >= 0.10
            inundated_cnt = int(np.sum(inundated))
            cell_size = meta.cell_size
            area_km2 = float((inundated_cnt * cell_size * cell_size) / 1e6)

            if inundated_cnt > 0:
                if first_inundation_time is None:
                    first_inundation_time = float(t_min)
                d_val = float(np.max(d_grid))
                if v_grid is not None:
                    v_val = float(np.max(v_grid[inundated]))

        if area_km2 > max_area:
            max_area = area_km2
            peak_area_time = t_min
        if d_val > max_d:
            max_d = d_val
            peak_depth_time = t_min
        if v_val > max_v:
            max_v = v_val
            peak_velocity_time = t_min

        # Settlements affected up to this timestep
        settlements_affected_at_t = sum(
            1
            for v in village_exposure
            if v.get("exposed")
            and v.get("firstExposureMin") is not None
            and v["firstExposureMin"] <= t_min
        )
        critical_settlements_at_t = sum(
            1
            for v in village_exposure
            if v.get("exposureTier") == "CRITICAL"
            and v.get("firstExposureMin") is not None
            and v["firstExposureMin"] <= t_min
        )

        # Road impact at this timestep
        road_t_list = road_exposure.get("roadImpactTimeline", [])
        road_item = next((r for r in road_t_list if r["timestepIndex"] == idx), None)
        road_aff_km = road_item["affectedRoadsLengthKm"] if road_item else 0.0
        road_aff_pct = road_item["affectedPercent"] if road_item else 0.0

        timeline_items.append(
            {
                "timestepIndex": idx,
                "timeMin": float(t_min),
                "floodAreaKm2": float(area_km2),
                "maxDepthM": float(d_val),
                "maxVelocityMs": float(v_val),
                "settlementsAffectedCount": settlements_affected_at_t,
                "criticalSettlementsCount": critical_settlements_at_t,
                "affectedRoadsLengthKm": road_aff_km,
                "affectedPercent": road_aff_pct,
            }
        )

    observed = [v["firstExposureMin"] for v in village_exposure if v.get("firstExposureMin") is not None]
    if grid_result.first_exposure_min is not None:
        wet = grid_result.first_exposure_min
        first_inundation_time = float(np.nanmin(wet)) if np.isfinite(wet).any() else None
    return {
        "firstInundationTimeMin": first_inundation_time,
        "peakInundationAreaTimeMin": float(peak_area_time) if max_area else None,
        "peakDepthTimeMin": float(peak_depth_time) if max_d else None,
        "peakVelocityTimeMin": float(peak_velocity_time) if max_v else None,
        "settlementFirstImpactTimeMin": min(observed, default=None),
        "roadFirstImpactTimeMin": road_exposure.get("firstTimestepAffectedMin"),
        "impactTimeline": timeline_items,
    }
