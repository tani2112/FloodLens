"""
FloodLens Level 1 Hydrodynamic Simulation Engine
Native Python 2D Raster Cellular Flow-Routing / Diffusive-Wave Flood Model.

DISCLAIMER & SCIENTIFIC LABEL:
"Simplified inundation model (Level 1) — for demonstration and scenario screening,
not for engineering design or official disaster warnings."
"""

import time
from typing import Any, Dict, Tuple

import numpy as np

from simulation.inflow import mean_flow
from simulation.engine import BaseSimulationEngine, GridMetadata, StandardGridResult
from simulation.metrics import ARRIVAL, EXTENT, METHOD, Recorder, wet_metrics


class Level1DiffusiveModel(BaseSimulationEngine):
    """
    Level 1 Native Python 2D Raster Cellular Flow-Routing / Diffusive-Wave Model.
    Reads DEM rasters, simulates breach/water-release boundary conditions, propagates
    water surface elevation across 4-cardinal grid neighbors, tracks flood arrival time,
    calculates velocity proxies, and enforces strict mass conservation auditing.
    """

    def __init__(self):
        self.solver_name = "Level1_DiffusiveWave"
        self.solver_level = "level1"

    def _read_dem_data(self, dem_raster_path: str) -> Tuple[np.ndarray, GridMetadata]:
        from gis.dem_processor import read_dem

        z, info = read_dem(dem_raster_path)
        return z, GridMetadata(
            crs=info["crs"],
            transform=info["transform"],
            width=info["width"],
            height=info["height"],
            origin_x=info["transform"][2],
            origin_y=info["transform"][5],
            cell_size=info["transform"][0],
            nodata_value=info["nodata"],
        )

    def _locate_source_cell(
        self, elevation: np.ndarray, scenario_config: Dict[str, Any], grid_meta: GridMetadata
    ) -> Tuple[int, int]:
        """Locates the breach/water-release source cell (row, col) in the DEM grid."""
        height, width = elevation.shape

        if "source_row" in scenario_config and "source_col" in scenario_config:
            r = int(scenario_config["source_row"])
            c = int(scenario_config["source_col"])
            if 0 <= r < height and 0 <= c < width:
                return r, c

            raise ValueError("Breach cell is outside the terrain")
        if "dam_location" in scenario_config:
            from gis.exposure import wgs84_to_grid_idx

            point = scenario_config["dam_location"]
            index = wgs84_to_grid_idx(point["longitude"], point["latitude"], grid_meta)
            if index is not None:
                return index
            raise ValueError("Breach point is outside the terrain")
        raise ValueError("A source cell or georeferenced breach point is required")

    def run(self, scenario_config: Dict[str, Any], dem_raster_path: str) -> StandardGridResult:
        """
        Executes the Level 1 2D diffusive wave flood propagation simulation.
        """
        start_time = time.time()

        # 1. Parse Scenario Parameters & Defaults
        sim_id = str(scenario_config.get("simulation_id", "sim-level1-default"))
        h_initial = float(scenario_config.get("initial_water_level_m", 50.0))
        vol_reservoir = float(scenario_config.get("reservoir_volume_m3", 10000000.0))
        t_breach_s = float(scenario_config.get("breach_formation_time_s", 1800.0))
        duration_min = float(scenario_config.get("simulation_duration_min", 60.0))
        output_interval_min = float(scenario_config.get("output_interval_min", 5.0))
        mannings_n = float(scenario_config.get("roughness_coefficient", 0.035))
        arrival_threshold_m = float(scenario_config.get("arrival_threshold_m", ARRIVAL))
        dt = float(scenario_config.get("time_step_s", 1.0))

        if not all(
            np.isfinite(v) and v > 0
            for v in (
                h_initial,
                vol_reservoir,
                t_breach_s,
                duration_min,
                output_interval_min,
                mannings_n,
                dt,
            )
        ):
            raise ValueError("Hydraulic and timing inputs must be finite and positive")
        if not 0 < arrival_threshold_m <= EXTENT:
            raise ValueError(
                "Arrival threshold must be positive and no greater than the extent threshold"
            )

        if dem_raster_path:
            elevation, grid_meta = self._read_dem_data(dem_raster_path)
        else:
            elevation = np.asarray(scenario_config.get("elevation_grid"))
            if elevation.ndim != 2 or not elevation.size or not np.isfinite(elevation).all():
                raise ValueError("A complete finite elevation grid is required")
            height, width = elevation.shape
            grid_meta = GridMetadata(
                width=width, height=height, cell_size=scenario_config.get("cell_size", 30.0)
            )
            if "bounds" in scenario_config:
                w, s, e, n = scenario_config["bounds"]
                if not (-180 <= w < e <= 180 and -90 <= s < n <= 90):
                    raise ValueError("Invalid WGS84 bounds")
                grid_meta.bounds = [w, s, e, n]
                grid_meta.crs = "EPSG:4326"
                grid_meta.origin_x, grid_meta.origin_y = w, n
                grid_meta.transform = [(e - w) / width, 0.0, w, 0.0, (s - n) / height, n]
            else:
                grid_meta.crs = "LOCAL"
                grid_meta.origin_x = grid_meta.origin_y = 0.0
                grid_meta.transform = [grid_meta.cell_size, 0.0, 0.0, 0.0, -grid_meta.cell_size, 0.0]

        height, width = elevation.shape
        cell_size = grid_meta.cell_size
        cell_area = cell_size * cell_size

        # 3. Establish Output Timesteps
        sim_duration_s = duration_min * 60.0
        output_interval_s = output_interval_min * 60.0
        if not np.isfinite(cell_size) or cell_size <= 0:
            raise ValueError("Invalid cell size")
        recorder = Recorder(elevation.shape, cell_size, sim_duration_s, output_interval_s)
        H = np.zeros((height, width), dtype=np.float64)
        V = np.zeros_like(H)
        swe = self.solver_level == "level2"
        if swe:
            qx, qy = np.zeros_like(H), np.zeros_like(H)
        T_arr = np.full_like(H, np.nan)

        source_r, source_c = self._locate_source_cell(elevation, scenario_config, grid_meta)

        vol_initial = float(np.sum(H) * cell_area)
        vol_source_cumulative = 0.0

        # 5. Physics-Based Peak Outflow Hydrograph Calculation (Froehlich 2008 & Ritter 1D)
        breach_type = str(
            scenario_config.get("breach_type", scenario_config.get("type", "dam_break"))
        ).lower()
        breach_width_m = float(scenario_config.get("breach_width_m", 100.0))
        g = 9.81  # Acceleration due to gravity (m/s²)

        collapse = (
            "instantaneous" in breach_type or "collapse" in breach_type or breach_type == "water_release"
        )
        if "overtopping" in breach_type or breach_type == "dam_break":
            # Froehlich (2008) Overtopping Empirical Peak Discharge Formula + Broad-Crested Weir
            q_froehlich = 0.607 * (max(1.0, vol_reservoir) ** 0.295) * (max(1.0, h_initial) ** 1.24)
            q_weir = 1.7 * breach_width_m * (h_initial**1.5)
            q_peak = max(q_froehlich, q_weir)
        elif "piping" in breach_type or breach_type == "natural_blockage":
            # MacDonald & Langridge-Monopolis (1984) Piping Peak Discharge Formula
            q_macdonald = (
                1.154 * ((max(1.0, vol_reservoir) * max(1.0, h_initial) / 1e6) ** 0.412) * 1000.0
            )
            q_peak = max(500.0, q_macdonald)
        elif (
            "instantaneous" in breach_type or "collapse" in breach_type or breach_type == "water_release"
        ):
            # Ritter (1892) 1D Dam-Break Analytical Solution: Q = (8/27) * B * sqrt(g) * H^(3/2)
            q_ritter = (8.0 / 27.0) * breach_width_m * np.sqrt(g) * (h_initial**1.5)
            q_peak = max(1000.0, q_ritter)
        else:
            # Standard Triangular Hydrograph Peak Discharge
            q_peak = min(
                1.7 * breach_width_m * h_initial**1.5, (2.0 * vol_reservoir) / (t_breach_s * 1.5)
            )

        nominal_dt = dt
        # Active Domain Bounding Box tracking for sub-second execution speed
        min_r, max_r = source_r, source_r + 1
        min_c, max_c = source_c, source_c + 1

        current_time_s = 0.0

        release = scenario_config.get("release")
        if release:
            times, flows = np.asarray(release["points"], dtype=float).T
            if (
                len(times) < 2
                or times[0] != 0
                or not np.all(np.diff(times) > 0)
                or times[-1] < sim_duration_s - 1e-6
                or not (np.isfinite(times).all() and np.isfinite(flows).all())
                or (flows < 0).any()
            ):
                raise ValueError("Invalid release series")
        report = scenario_config.get("progress")
        next_report = 0
        while current_time_s < sim_duration_s:
            if report and current_time_s >= next_report:
                report(current_time_s / sim_duration_s)
                next_report += sim_duration_s / 40
            dt = min(nominal_dt, sim_duration_s - current_time_s)
            vol_step = 0.0
            # 5.1 Breach Water Source Hydrograph Injection
            if (
                release or collapse or current_time_s <= t_breach_s * 2.0
            ) and vol_source_cumulative < vol_reservoir:
                if release:
                    q_inflow = mean_flow(times, flows, current_time_s, dt)
                elif collapse:
                    tau = vol_reservoir / q_peak
                    q_inflow = vol_reservoir * np.exp(-current_time_s / tau) * -np.expm1(-dt / tau) / dt
                elif current_time_s <= t_breach_s:
                    q_inflow = q_peak * (current_time_s / t_breach_s)
                else:
                    decay = (current_time_s - t_breach_s) / t_breach_s
                    q_inflow = q_peak * np.exp(-decay)

                vol_step = min(q_inflow * dt, vol_reservoir - vol_source_cumulative)
                vol_source_cumulative += vol_step
                H[source_r, source_c] += vol_step / cell_area

            # 5.2 Dynamic Bounding Box Padding around wet cells
            # Flow only travels to immediate neighbors. Search the last padded window.
            wet_rows, wet_cols = np.where(H[min_r:max_r, min_c:max_c] > (0 if swe else 0.001))
            wet_rows += min_r
            wet_cols += min_c
            if len(wet_rows) > 0:
                min_r = max(0, min(source_r, int(np.min(wet_rows))) - 3)
                max_r = min(height, max(source_r, int(np.max(wet_rows))) + 4)
                min_c = max(0, min(source_c, int(np.min(wet_cols))) - 3)
                max_c = min(width, max(source_c, int(np.max(wet_cols))) + 4)

            # Extract Active Bounding Box Views
            sub_elev = elevation[min_r:max_r, min_c:max_c]
            sub_H = H[min_r:max_r, min_c:max_c]
            if swe:
                # Several CFL substeps may cross the initial buffer. Retry the
                # step from the same momenta until only real walls can be wet.
                margin = 4
                while True:
                    cell_window = np.s_[min_r:max_r, min_c:max_c]
                    local_x, local_y = qx[cell_window].copy(), qy[cell_window].copy()
                    sub_H_new, sub_V_new = self.advance(
                        H[cell_window], elevation[cell_window], local_x, local_y, cell_size, dt, mannings_n
                    )
                    if not (
                        (min_r > 0 and sub_H_new[0].any())
                        or (max_r < height and sub_H_new[-1].any())
                        or (min_c > 0 and sub_H_new[:, 0].any())
                        or (max_c < width and sub_H_new[:, -1].any())
                    ):
                        qx[cell_window], qy[cell_window] = local_x, local_y
                        break
                    min_r, max_r = max(0, min_r - margin), min(height, max_r + margin)
                    min_c, max_c = max(0, min_c - margin), min(width, max_c + margin)
                    margin *= 2
            else:
                sub_eta = sub_elev + sub_H

                sub_H_new = sub_H.copy()
                sub_V_new = np.zeros_like(sub_H)

                sub_h, sub_w = sub_elev.shape

                shifts = [(-1, 0), (1, 0), (0, -1), (0, 1)]

                for dr, dc in shifts:
                    if dr == -1:
                        src_r, dst_r = slice(1, sub_h), slice(0, sub_h - 1)
                        src_c, dst_c = slice(0, sub_w), slice(0, sub_w)
                    elif dr == 1:
                        src_r, dst_r = slice(0, sub_h - 1), slice(1, sub_h)
                        src_c, dst_c = slice(0, sub_w), slice(0, sub_w)
                    elif dc == -1:
                        src_r, dst_r = slice(0, sub_h), slice(0, sub_h)
                        src_c, dst_c = slice(1, sub_w), slice(0, sub_w - 1)
                    else:
                        src_r, dst_r = slice(0, sub_h), slice(0, sub_h)
                        src_c, dst_c = slice(0, sub_w - 1), slice(1, sub_w)

                    d_eta = sub_eta[src_r, src_c] - sub_eta[dst_r, dst_c]
                    flow_mask = (d_eta > 0.001) & (sub_H[src_r, src_c] > 0.001)

                    if np.any(flow_mask):
                        h_flow = np.maximum(0.0, np.minimum(sub_H[src_r, src_c], d_eta))
                        slope = np.maximum(0.0001, d_eta / cell_size)

                        v_flow = (1.0 / mannings_n) * np.power(h_flow, 2.0 / 3.0) * np.sqrt(slope)
                        v_flow = np.minimum(v_flow, 15.0)

                        q_flow = v_flow * h_flow * cell_size
                        # Limit flux by the local head difference as well as available
                        # depth. Four simultaneous outflows cannot drain the cell or
                        # reverse a nearly level surface in one time step.
                        vol_avail = 0.20 * h_flow * cell_area
                        vol_transfer = np.minimum(q_flow * dt, vol_avail)
                        vol_transfer = np.where(flow_mask, vol_transfer, 0.0)

                        depth_diff = vol_transfer / cell_area
                        sub_H_new[src_r, src_c] -= depth_diff
                        sub_H_new[dst_r, dst_c] += depth_diff
                        sub_V_new[src_r, src_c] = np.maximum(
                            sub_V_new[src_r, src_c], np.where(flow_mask, v_flow, 0.0)
                        )

            # Apply Subgrid Updates
            H[min_r:max_r, min_c:max_c] = np.maximum(0.0, sub_H_new)
            V[min_r:max_r, min_c:max_c] = sub_V_new

            current_time_s += dt
            # Arrival is recorded at the end of the step crossing the threshold.
            local_arrival = T_arr[min_r:max_r, min_c:max_c]
            inundated_mask = (sub_H_new >= arrival_threshold_m) & np.isnan(local_arrival)
            local_arrival[inundated_mask] = current_time_s / 60.0

            window = np.s_[min_r:max_r, min_c:max_c]
            recorder.observe(current_time_s, window, H[window], V[window], vol_step / dt)

        grid_meta.timesteps, depth_array, velocity_array, inflow = recorder.finish()

        # 6. Perform Mass Balance Audit
        vol_final_domain = float(np.sum(H) * cell_area)
        vol_expected_total = vol_initial + vol_source_cumulative
        mass_error_m3 = abs(vol_final_domain - vol_expected_total)
        mass_error_pct = (mass_error_m3 / max(1.0, vol_expected_total)) * 100.0

        mass_balance_info = {
            "initial_volume_m3": vol_initial,
            "source_injected_volume_m3": vol_source_cumulative,
            "expected_total_volume_m3": vol_expected_total,
            "final_domain_volume_m3": vol_final_domain,
            "mass_error_m3": mass_error_m3,
            "mass_balance_error_percent": mass_error_pct,
            "is_conserved": mass_error_pct < 5.0,
        }

        # 7. Compute Summary Result Statistics
        if not np.isfinite(H).all() or not np.isfinite(V).all() or not mass_balance_info["is_conserved"]:
            raise ValueError("Simulation output failed finite-value or water balance checks")
        final = wet_metrics(H, V, cell_size)
        analysis = {
            **METHOD,
            "injectedM3": vol_source_cumulative,
            "forcing": "release CSV" if release else "breach estimate",
            **recorder.summary(),
            "finalAreaKm2": final["area"],
            "arrivalThresholdM": arrival_threshold_m,
            "timeStepSeconds": nominal_dt,
            "crs": grid_meta.crs,
            "cellSizeM": cell_size,
            "bounds": grid_meta.bounds,
            "transform": grid_meta.transform,
            "sourceCell": [source_r, source_c],
            "dataset": scenario_config.get("dataset"),
            "steps": int(np.ceil(sim_duration_s / nominal_dt)),
        }
        if swe:
            analysis.update(model="Level 2 shallow water · experimental", version="swe-0.1")
        peaks = analysis["peaks"]
        arrivals = T_arr[np.isfinite(T_arr)]
        summary_stats = {
            "total_flood_area_km2": peaks["area"],
            "inundated_cell_count": round(peaks["area"] * 1e6 / cell_area),
            "final_flood_area_km2": final["area"],
            "cumulative_flood_area_km2": analysis["cumulativeAreaKm2"],
            "max_depth_m": peaks["depth"],
            "max_velocity_ms": peaks["velocity"],
            "min_arrival_time_min": float(arrivals.min()) if arrivals.size else None,
            "max_arrival_time_min": float(arrivals.max()) if arrivals.size else None,
            "arrival_threshold_m": arrival_threshold_m,
            "extent_threshold_m": EXTENT,
            "breach_source_cell": [source_r, source_c],
        }
        exec_duration_s = time.time() - start_time

        return StandardGridResult(
            simulation_id=sim_id,
            grid_meta=grid_meta,
            depth_array=depth_array,
            velocity_array=velocity_array,
            arrival_time_array=T_arr,
            inflow=inflow,
            analysis=analysis,
            peak_depth=recorder.max_depth,
            peak_velocity=recorder.max_velocity,
            depth_peak_min=recorder.depth_peak_min,
            first_exposure_min=recorder.first_wet,
            solver_name=self.solver_name,
            solver_level=self.solver_level,
            execution_time_seconds=exec_duration_s,
            summary_stats=summary_stats,
            mass_balance_info=mass_balance_info,
        )
