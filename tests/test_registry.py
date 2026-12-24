import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from backend.db import SessionLocal
from backend.main import app
from backend.models.database import SimulationModel
from backend.services.simulation_service import worker


class Registry(unittest.TestCase):
    def test_paging_and_cancellation(self):
        api = TestClient(app)
        base = "/api/v1/simulations"
        token = uuid4().hex

        def page(**kwargs):
            r = api.get(base + "/page", params={"size": 3, "q": token, **kwargs})
            self.assertEqual(r.status_code, 200)
            return r.json()

        self.assertEqual(page()["pages"], 0)
        with SessionLocal() as db:
            for i in range(7):
                db.add(
                    SimulationModel(
                        model_level="level1",
                        id=token + str(i),
                        scenario_id="scen-nepal-glof",
                        data_source="simulated",
                        created_at="2026-01-01",
                        status="pending" if i < 3 else "failed",
                    )
                )
            db.commit()
            try:
                self.assertEqual(page(status="pending")["pages"], 1)
                self.assertEqual(page()["total"], 7)
                self.assertEqual(
                    [r["id"] for i in (1, 2, 3) for r in page(page=i)["items"]],
                    [token + str(i) for i in range(7)],
                )
                self.assertEqual(page(page=4)["items"], [])
                db.delete(db.get(SimulationModel, token + "6"))
                db.commit()
                self.assertEqual(page(page=3)["pages"], 2)
                for params in ({"page": 0}, {"size": 101}, {"sort": "bad"}):
                    self.assertEqual(api.get(base + "/page", params=params).status_code, 422)
            finally:
                db.query(SimulationModel).filter(SimulationModel.id.startswith(token)).delete()
                db.commit()
            with patch("backend.services.simulation_service.pool.submit"):
                job = api.post(
                    base + "/queue", json={"scenarioId": "scen-nepal-glof", "modelLevel": "level1"}
                )
                self.assertEqual(job.status_code, 202)
                run = job.json()["id"]
                self.assertEqual(api.post(base + "/" + run + "/cancel").json()["status"], "cancelled")
                worker(run)
                self.assertEqual(api.get(base + "/" + run + "/status").json()["status"], "cancelled")
                self.assertEqual(api.post(base + "/" + run + "/cancel").status_code, 409)
