"""Integration checks for the grids shared with the browser worker."""
import unittest

from fastapi.testclient import TestClient
from backend.main import app
from gis.basins import BASINS, grid_config
from simulation.engine import HydrodynamicEngineConfig, HydrodynamicSimulationEngine
from gis.raster_to_vector import polygonize_flood_extent


class BasinRuns(unittest.TestCase):
    def test_all_grids_have_their_own_breach_and_exports(self):
        for name, basin in BASINS.items():
            with self.subTest(basin=name):
                grid = grid_config(basin)
                self.assertEqual(grid["elevation_grid"].shape, (basin["rows"], basin["cols"]))
                result = HydrodynamicSimulationEngine(HydrodynamicEngineConfig(
                    aoi_id=basin["id"], simulation_duration_hr=0.5,
                    initial_head_m=38, storage_volume_mm3=14.6, breach_width_m=85,
                    breach_formation_time_min=18, scenario_type="glof"
                )).run_simulation()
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
                    self.assertAlmostEqual(float(result.depth_array.max()), 75.496, places=2)
                    self.assertEqual(len(geo["features"]), 75)

    def test_invalid_drafts_are_rejected(self):
        client = TestClient(app)
        for field in ("simulationDurationHr", "breachFormationTimeMin", "roughnessCoefficient"):
            response = client.post("/api/v1/scenarios", json={
                "studyAreaId": BASINS["NP"]["id"], "type": "glof", "parameters": {field: 0}
            })
            self.assertEqual(response.status_code, 422)
        missing = client.post("/api/v1/simulations", json={"scenarioId": "missing", "modelLevel": "level1"})
        self.assertEqual(missing.status_code, 404)
