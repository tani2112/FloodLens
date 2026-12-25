import unittest
from unittest.mock import patch
import numpy as np
from fastapi.testclient import TestClient

from backend.main import app
from backend.db import SessionLocal
from backend.models.database import SimulationModel
from backend.services.simulation_service import recover_jobs
from simulation.engine import HydrodynamicEngineConfig, HydrodynamicSimulationEngine
from simulation.level2_swe import Level2ShallowWaterModel
from gis.basins import BASINS


class Upgrades(unittest.TestCase):
    def test_pulse_and_collapse(self):
        for dt in [1, 2, 3, 4, 5]:
            c = HydrodynamicEngineConfig(
                time_step_s=dt,
                simulation_duration_hr=0.05,
                release={"points": [[0, 0], [2, 1000], [4, 0], [180, 0]]},
            )
            r = HydrodynamicSimulationEngine(c).run_simulation()
            self.assertAlmostEqual(r.analysis["injectedM3"], 2000)
            self.assertAlmostEqual(r.mass_balance_info["final_domain_volume_m3"], 2000)
        c.release = None
        c.scenario_type = "water_release"
        r = HydrodynamicSimulationEngine(c).run_simulation()
        self.assertEqual(r.analysis["peakMinutes"]["discharge"], 5 / 60)
        self.assertGreater(r.inflow[1], r.inflow[-1])

    def test_still_lake_and_dry_bed_dam_break(self):
        m = Level2ShallowWaterModel()
        z = np.tile(np.linspace(0, 1.5, 400), (5, 1))
        h = np.maximum(1 - z, 0)
        qx, qy = np.zeros_like(h), np.zeros_like(h)
        final, speed = m.advance(h, z, qx, qy, 1, 3, 0.03)
        np.testing.assert_allclose(h, final, atol=1e-10)
        self.assertLess(speed.max(), 1e-9)
        # Ritter solution away from the end walls at t=15s.
        x = np.arange(400) - 199.5
        dam = np.tile((x < 0).astype(float), (5, 1))
        final, speed = m.advance(dam, 0 * z, qx, qy, 1, 15, 0)
        c = np.sqrt(9.81)
        expected = np.clip((2 * c - x / 15) / (3 * c), 0, 1) ** 2
        self.assertLess(np.abs(final - expected).mean(), 0.015)
        self.assertAlmostEqual(final.sum(), dam.sum())
        self.assertGreaterEqual(final.min(), 0)

    def test_spatial_and_swe_api(self):
        client = TestClient(app)
        key = BASINS["NP"]["id"]
        area = client.get("/api/v1/study-areas/at/point?lon=85.3&lat=28.2")
        self.assertIn(key, [a["id"] for a in area.json()])
        s = client.post(
            "/api/v1/scenarios",
            json=dict(studyAreaId=key, type="glof", parameters=dict(simulationDurationHr=0.05)),
        )
        run = client.post(
            "/api/v1/simulations", json=dict(scenarioId=s.json()["id"], modelLevel="level2")
        )
        self.assertEqual(run.status_code, 201, run.text)
        timeline = client.get("/api/v1/simulations/" + run.json()["id"] + "/timeline").json()
        self.assertIn("Level 2", timeline["analysis"]["model"])

    def test_recovery(self):
        with SessionLocal() as db, patch("backend.services.simulation_service.pool.submit") as submit:
            job = SimulationModel(
                id="qa-interrupted",
                scenario_id="scen-nepal-glof",
                model_level="level1",
                status="running",
                data_source="simulated",
                stage_percent=37,
            )
            db.add(job)
            db.commit()
            try:
                self.assertIn(job.id, recover_jobs())
                db.refresh(job)
                self.assertEqual(job.status, "pending")
                self.assertTrue(any(call.args[-1] == job.id for call in submit.call_args_list))
            finally:
                db.delete(job)
                db.commit()
