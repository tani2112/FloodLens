import unittest
from uuid import uuid4

from fastapi.testclient import TestClient

from backend.db import SessionLocal
from backend.main import app
from backend.models.workspace import Account

BASE = "/api/v1"


class WorkspaceTests(unittest.TestCase):
    def test_private_and_shared_access(self):
        a, b = TestClient(app), TestClient(app)
        login = lambda: dict(username="student" + uuid4().hex[:12], password=uuid4().hex)
        first, second = login(), login()
        user = a.post(BASE + "/account/register", json=first)
        self.assertEqual(user.status_code, 201, user.text)
        self.assertEqual(user.json()["role"], "student")
        self.assertEqual(b.post(BASE + "/account/register", json=second).status_code, 201)
        project = a.get(BASE + "/account/projects").json()["items"][0]["id"]
        data = dict(
            studyAreaId="idukki-canonical",
            type="dam_break",
            parameters={"simulationDurationHr": 0.05},
            projectId=project,
        )
        self.assertEqual(b.post(BASE + "/scenarios", json=data).status_code, 404)
        scenario = a.post(BASE + "/scenarios", json=data).json()["id"]
        payload = dict(scenarioId=scenario, modelLevel="level1")
        self.assertEqual(b.post(BASE + "/simulations", json=payload).status_code, 404)
        self.assertEqual(b.get(BASE + "/scenarios/" + scenario).status_code, 404)
        sid = a.post(BASE + "/simulations", json=payload).json()["id"]
        for client in [b, TestClient(app)]:
            for path in [
                "/simulations/" + sid + "/files/metadata.json",
                "/simulations/" + sid + "/results",
                "/simulations/" + sid + "/impact",
                "/comparison?runA=" + sid + "&runB=" + sid,
            ]:
                self.assertEqual(client.get(BASE + path).status_code, 404, path)
            self.assertNotIn(sid, client.get(BASE + "/simulations").text)
            self.assertNotIn(scenario, client.get(BASE + "/scenarios").text)
            self.assertEqual(client.get(BASE + "/simulations/page?q=" + sid).json()["total"], 0)
        self.assertEqual(b.get(BASE + "/account/audit").status_code, 403)
        with SessionLocal() as db:
            db.query(Account).filter_by(username=second["username"]).update({"role": "faculty"})
            db.commit()
        path = BASE + "/account/projects/" + project
        self.assertEqual(
            a.post(path + "/reviewer", json={"username": second["username"]}).status_code, 200
        )
        self.assertEqual(b.get(BASE + "/simulations/" + sid + "/results").status_code, 200)
        self.assertEqual(
            b.post(path + "/feedback", json={"text": "Review assumptions."}).status_code, 201
        )
        self.assertEqual(b.post(BASE + "/simulations", json=payload).status_code, 404)
        self.assertEqual(a.post(path + "/reviewer", json={"username": ""}).status_code, 200)
        self.assertEqual(b.get(BASE + "/simulations/" + sid + "/results").status_code, 404)
        old = TestClient(app)
        old.cookies.update(a.cookies)
        self.assertEqual(a.post(BASE + "/account/refresh").status_code, 200)
        self.assertEqual(old.post(BASE + "/account/refresh").status_code, 401)
        reset = {**first, "recovery": user.json()["recovery"], "password": uuid4().hex}
        self.assertEqual(a.post(BASE + "/account/reset", json=reset).status_code, 200)
        self.assertEqual(a.post(BASE + "/account/reset", json=reset).status_code, 400)
        self.assertEqual(a.post(BASE + "/account/logout").status_code, 200)
        self.assertEqual(a.get(BASE + "/simulations/" + sid).status_code, 404)
        self.assertEqual(a.post(BASE + "/account/login", json=first).status_code, 401)
        self.assertEqual(a.post(BASE + "/account/login", json=reset).status_code, 200)
        self.assertEqual(a.get(BASE + "/simulations/" + sid).status_code, 200)
