"""Integration checks for the grids shared with the browser worker."""

import unittest

from fastapi.testclient import TestClient

from backend.main import app
from gis.basins import BASINS, grid_config
from gis.raster_to_vector import polygonize_flood_extent
from simulation.engine import HydrodynamicEngineConfig, HydrodynamicSimulationEngine


class BasinRuns(unittest.TestCase):
    def test_all_grids_have_their_own_breach_and_exports(self):
        for name, basin in BASINS.items():
            with self.subTest(basin=name):
                grid = grid_config(basin)
                self.assertEqual(grid["elevation_grid"].shape, (basin["rows"], basin["cols"]))
                result = HydrodynamicSimulationEngine(
                    HydrodynamicEngineConfig(
                        aoi_id=basin["id"],
                        simulation_duration_hr=0.5,
                        initial_head_m=38,
                        storage_volume_mm3=14.6,
                        breach_width_m=85,
                        breach_formation_time_min=18,
                        scenario_type="glof",
                    )
                ).run_simulation()
                self.assertLess(result.mass_balance_info["mass_balance_error_percent"], 0.001)
                self.assertEqual(result.grid_meta.timesteps[-1], 30)
                geo = polygonize_flood_extent(result)
                self.assertTrue(geo["features"])
                w, s, e, n = basin["bounds"]
                for feature in geo["features"]:
                    self.assertGreaterEqual(feature["properties"]["depth"], 0.1)
                    for x, y in feature["geometry"]["coordinates"][0]:
                        self.assertTrue(w <= x <= e and s <= y <= n)
                if name == "NP":
                    regular = [i for i, t in enumerate(result.grid_meta.timesteps) if t % 1.25 == 0]
                    self.assertAlmostEqual(float(result.depth_array[regular].max()), 75.496, places=2)
                    self.assertAlmostEqual(float(result.depth_array.max()), 75.593355, places=5)
                    self.assertAlmostEqual(result.analysis["peakMinutes"]["depth"], 1475 / 60)
                    self.assertEqual(result.analysis["cumulativeAreaKm2"], 0.78)
                    self.assertEqual(len(geo["features"]), 75)

    def test_invalid_drafts_are_rejected(self):
        client = TestClient(app)
        for field in ("simulationDurationHr", "breachFormationTimeMin", "roughnessCoefficient"):
            response = client.post(
                "/api/v1/scenarios",
                json={"studyAreaId": BASINS["NP"]["id"], "type": "glof", "parameters": {field: 0}},
            )
            self.assertEqual(response.status_code, 422)
        missing = client.post(
            "/api/v1/simulations", json={"scenarioId": "missing", "modelLevel": "level1"}
        )
        self.assertEqual(missing.status_code, 404)

    def test_release_and_dry_run(self):
        config = HydrodynamicEngineConfig(
            aoi_id=BASINS["NP"]["id"],
            simulation_duration_hr=0.05,
            time_step_s=2,
            release={"points": [[0, 0], [180, 0]]},
        )
        dry = HydrodynamicSimulationEngine(config).run_simulation()
        self.assertIsNone(dry.summary_stats["min_arrival_time_min"])
        self.assertEqual(dry.analysis["steps"], 90)
        self.assertEqual(dry.analysis["cumulativeAreaKm2"], 0)
        config.release = {"points": [[0, 100], [90, 300], [180, 100]]}
        run = HydrodynamicSimulationEngine(config).run_simulation()
        self.assertAlmostEqual(run.analysis["peaks"]["discharge"], 300 - 200 / 90)
        self.assertAlmostEqual(run.depth_array[-1].sum() * run.grid_meta.cell_size**2, 36000)
        config.release = {"points": [[0, 1], [1, 2]]}
        with self.assertRaises(ValueError):
            HydrodynamicSimulationEngine(config).run_simulation()

    def test_facility_coverage_and_layers(self):
        client = TestClient(app)
        facility = dict(name="QA point", category="fixture", coords=[0, 0])
        scenario = dict(
            studyAreaId=BASINS["NP"]["id"],
            type="glof",
            parameters={
                "facilities": [facility],
                "simulationDurationHr": 0.05,
                "release": {"name": "input.csv", "points": [[0, 100], [90, 300], [180, 100]]},
            },
        )
        self.assertEqual(client.post("/api/v1/scenarios", json=scenario).status_code, 422)
        facility["coords"] = BASINS["NP"]["route"][0]
        sid = client.post("/api/v1/scenarios", json=scenario).json()["id"]
        run = client.post(
            "/api/v1/simulations", json={"scenarioId": sid, "modelLevel": "level1"}
        ).json()["id"]
        path = "/api/v1/simulations/" + run
        result = client.get(path + "/impact").json()
        self.assertEqual(result["infrastructureMetrics"]["evaluatedAssetsCount"], 1)
        self.assertGreater(result["infrastructureMetrics"]["assets"][0]["maxDepthM"], 0)
        self.assertAlmostEqual(result["floodMetrics"]["analysis"]["peaks"]["discharge"], 300 - 500 / 90)
        self.assertEqual(client.get(path + "/layers?timestep=0").json()[0]["timestepMin"], 0)
