"""Session lookup, project visibility and API-wide resource guards."""

from collections import defaultdict, deque
from hashlib import sha256
from threading import Lock
from time import time

from fastapi import Depends, HTTPException, Request
from sqlalchemy import or_, select, true
from sqlalchemy.orm import Session

from backend.config import settings
from backend.db import get_db
from backend.models.database import SimulationModel
from backend.models.workspace import Account, Assignment, Audit, Login, Project


def digest(value):
    return sha256(value.encode()).hexdigest()


def audit(db, user, action, subject):
    db.add(Audit(actor=user.id, action=action, subject=subject))


def current(request: Request, db: Session = Depends(get_db)):
    token = request.cookies.get("fl_access")
    if not token:
        return None
    session = db.get(Login, digest(token))
    if not session or min(session.issued + 900, session.expires) <= time():
        return None
    return db.get(Account, session.account)


def member(user=Depends(current)):
    if not user:
        raise HTTPException(401, "Sign in to continue.")
    return user


def projects(user, write=False):
    if user.role == "admin":
        return true()
    if write or user.role != "faculty":
        return Project.owner == user.id
    return or_(Project.owner == user.id, Project.reviewer == user.id)


def visible(column, user, write=False):
    if user and user.role == "admin":
        return true()
    public = column.not_in(select(Assignment.scenario))
    if not user:
        return public
    private = column.in_(
        select(Assignment.scenario)
        .join(Project, Assignment.project == Project.id)
        .where(projects(user, write))
    )
    return or_(public, private)


def allow_scenario(db, scenario_id, write=False):
    assignment = db.get(Assignment, scenario_id)
    user = db.info.get("user")
    if assignment:
        if (
            not user
            or not db.query(Project)
            .filter(Project.id == assignment.project, projects(user, write))
            .first()
        ):
            raise HTTPException(404, "Resource not found.")
    elif write and user:
        raise HTTPException(403, "Create a private scenario in your project first.")


_limits = defaultdict(deque)
_lock = Lock()


def guard(request: Request, db: Session = Depends(get_db), user=Depends(current)):
    db.info["user"] = user
    path = request.url.path
    auth = path.startswith("/api/v1/account/")
    if request.method != "GET":
        origin = request.headers.get("origin")
        if (
            origin
            and origin not in settings.CORS_ORIGINS
            and origin != str(request.base_url).rstrip("/")
        ):
            raise HTTPException(403, "Untrusted request origin.")
        if request.headers.get("sec-fetch-site") == "cross-site":
            raise HTTPException(403, "Cross-site requests are disabled.")
        if (
            not auth
            and not user
            and (settings.APP_ENV == "production" or request.cookies.get("fl_refresh"))
        ):
            raise HTTPException(401, "Sign in before saving to the server.")
        now = time()
        with _lock:
            bucket = _limits[(request.client.host if request.client else "local", auth)]
            while bucket and bucket[0] < now - 60:
                bucket.popleft()
            if len(bucket) >= (20 if auth else 60):
                raise HTTPException(429, "Please retry in one minute.")
            bucket.append(now)
    if auth:
        return
    if not user and request.cookies.get("fl_refresh"):
        raise HTTPException(401, "Session expired.")
    scenario = request.path_params.get("scenario_id")
    if scenario:
        allow_scenario(db, scenario)
    for sid in [
        request.path_params.get("simulation_id"),
        request.query_params.get("runA"),
        request.query_params.get("runB"),
    ]:
        if not sid:
            continue
        item = db.get(SimulationModel, sid)
        if item:
            allow_scenario(db, item.scenario_id, path.endswith("/cancel"))
            if item.status != "completed" and not (
                path.endswith("/status")
                or path.endswith("/cancel")
                or path.endswith("/simulations/" + sid)
            ):
                raise HTTPException(409, "Results are unavailable until the job completes.")
        elif sid.startswith("sim-level1-") and len(sid) > 32:
            # A private run may not be recovered through filesystem fallback after a DB restore.
            raise HTTPException(404, "Simulation not found.")
