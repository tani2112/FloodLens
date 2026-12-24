"""Same-site, opaque session cookies. Recovery keys are returned exactly once."""

from secrets import token_urlsafe
from time import time
from typing import Literal

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field, SecretStr
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.config import settings
from backend.db import get_db
from backend.models.workspace import Account, Audit, Feedback, Login, Project
from backend.services.access import audit, current, digest, member, projects

router = APIRouter(prefix="/account", tags=["Workspace"])
hasher = PasswordHasher()
dummy = hasher.hash(token_urlsafe(32))


class Credentials(BaseModel):
    username: str = Field(pattern=r"^[a-zA-Z0-9_.-]{3,40}$")
    password: SecretStr = Field(min_length=12, max_length=128)


class Name(BaseModel):
    name: str = Field(min_length=1, max_length=100, pattern=r"\S")


class Reset(Credentials):
    recovery: SecretStr = Field(max_length=100)


def profile(user):
    return {"username": user.username, "name": user.name, "role": user.role}


def issue(db, user, response, expires=None):
    access, refresh = token_urlsafe(32), token_urlsafe(40)
    expires = expires or time() + 7 * 86400
    db.add(Login(access=digest(access), refresh=digest(refresh), account=user.id, expires=expires))
    db.commit()
    for name, value, age in [("fl_access", access, 900), ("fl_refresh", refresh, int(expires - time()))]:
        response.set_cookie(
            name,
            value,
            max_age=age,
            httponly=True,
            samesite="strict",
            secure=settings.APP_ENV == "production",
            path="/api/v1",
        )
    response.headers["Cache-Control"] = "no-store"
    return profile(user)


@router.post("/register", status_code=201)
def register(payload: Credentials, response: Response, db: Session = Depends(get_db)):
    key = token_urlsafe(28)
    user = Account(
        username=payload.username.lower(),
        name=payload.username,
        password=hasher.hash(payload.password.get_secret_value()),
        recovery=digest(key),
    )
    try:
        db.add(user)
        db.flush()
        db.add(Project(owner=user.id, name="My simulations"))
        audit(db, user, "register", user.id)
        return {**issue(db, user, response), "recovery": key}
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Choose a different username.")


@router.post("/login")
def login(payload: Credentials, response: Response, db: Session = Depends(get_db)):
    user = db.query(Account).filter_by(username=payload.username.lower()).first()
    try:
        hasher.verify(user.password if user else dummy, payload.password.get_secret_value())
    except VerificationError:
        raise HTTPException(401, "Invalid username or password.")
    if not user:
        raise HTTPException(401, "Invalid username or password.")
    audit(db, user, "login", user.id)
    return issue(db, user, response)


@router.post("/reset")
def reset(payload: Reset, response: Response, db: Session = Depends(get_db)):
    recovery = token_urlsafe(28)
    query = db.query(Account).filter_by(
        username=payload.username.lower(), recovery=digest(payload.recovery.get_secret_value())
    )
    user = query.first()
    if not user or not query.update(
        {"password": hasher.hash(payload.password.get_secret_value()), "recovery": digest(recovery)},
        synchronize_session=False,
    ):
        raise HTTPException(400, "Invalid recovery details.")
    db.query(Login).filter_by(account=user.id).delete()
    audit(db, user, "password reset", user.id)
    return {**issue(db, user, response), "recovery": recovery}


@router.post("/refresh")
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    query = db.query(Login).filter_by(refresh=digest(request.cookies.get("fl_refresh", "")))
    row = query.first()
    if not row or row.expires <= time() or not query.delete(synchronize_session=False):
        raise HTTPException(401, "Sign in again.")
    return issue(db, db.get(Account, row.account), response, row.expires)


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    db.query(Login).filter_by(refresh=digest(request.cookies.get("fl_refresh", ""))).delete()
    db.commit()
    for name in ["fl_access", "fl_refresh"]:
        response.delete_cookie(name, path="/api/v1")
    return {"signedOut": True}


@router.get("/profile")
def me(request: Request, user=Depends(current)):
    if not user and request.cookies.get("fl_refresh"):
        raise HTTPException(401, "Refresh required.")
    return profile(user) if user else None


@router.post("/profile")
def update(payload: Name, user=Depends(member), db: Session = Depends(get_db)):
    user.name = payload.name.strip()
    audit(db, user, "profile", user.id)
    db.commit()
    return profile(user)


def listing(query, order, page, size, encode):
    count = query.count()
    return dict(
        items=[encode(item) for item in query.order_by(order).offset((page - 1) * size).limit(size)],
        total=count,
        pages=(count + size - 1) // size,
        page=page,
        size=size,
    )


@router.get("/projects")
def history(
    page: int = Query(1, ge=1, le=100000),
    size: int = Query(20, ge=1, le=100),
    q: str = Query("", max_length=100),
    user=Depends(member),
    db: Session = Depends(get_db),
):
    query = db.query(Project).filter(projects(user), Project.name.icontains(q, autoescape=True))
    return listing(
        query,
        Project.id,
        page,
        size,
        lambda p: dict(
            id=p.id,
            name=p.name,
            owned=p.owner == user.id,
            reviewer=db.get(Account, p.reviewer).username if p.reviewer else None,
        ),
    )


@router.post("/projects", status_code=201)
def create(payload: Name, user=Depends(member), db: Session = Depends(get_db)):
    project = Project(name=payload.name.strip(), owner=user.id)
    db.add(project)
    db.flush()
    audit(db, user, "create project", project.id)
    db.commit()
    return {"id": project.id, "name": project.name}


def project_for(db, user, pid, write=False):
    p = db.query(Project).filter(Project.id == pid, projects(user, write)).first()
    if not p:
        raise HTTPException(404, "Unknown project.")
    return p


class Reviewer(BaseModel):
    username: str = Field(max_length=40)


@router.post("/projects/{pid}/reviewer")
def share(pid: str, payload: Reviewer, user=Depends(member), db: Session = Depends(get_db)):
    p = project_for(db, user, pid, True)
    teacher = db.query(Account).filter_by(username=payload.username.lower(), role="faculty").first()
    if payload.username and not teacher:
        raise HTTPException(404, "Unknown faculty reviewer.")
    p.reviewer = teacher.id if teacher else None
    audit(db, user, "review access changed", p.id)
    db.commit()
    return {"reviewer": teacher.username if teacher else None}


class Comment(BaseModel):
    text: str = Field(min_length=1, max_length=4000, pattern=r"\S")


@router.post("/projects/{pid}/feedback", status_code=201)
def review(pid: str, payload: Comment, user=Depends(member), db: Session = Depends(get_db)):
    p = project_for(db, user, pid)
    if p.reviewer != user.id or user.role != "faculty":
        raise HTTPException(403, "Reviewer access required.")
    db.add(Feedback(project=pid, account=user.id, text=payload.text))
    audit(db, user, "feedback", pid)
    db.commit()
    return {"saved": True}


@router.get("/projects/{pid}/feedback")
def comments(pid: str, page: int = Query(1, ge=1), user=Depends(member), db: Session = Depends(get_db)):
    project_for(db, user, pid)
    return listing(
        db.query(Feedback).filter_by(project=pid),
        Feedback.id.desc(),
        page,
        20,
        lambda x: dict(author=db.get(Account, x.account).username, text=x.text, created=x.created),
    )


def admin(user=Depends(member)):
    if user.role != "admin":
        raise HTTPException(403, "Administrator access required.")
    return user


class Role(BaseModel):
    role: Literal["student", "faculty", "admin"]


@router.post("/users/{username}/role")
def change_role(username: str, payload: Role, user=Depends(admin), db: Session = Depends(get_db)):
    target = db.query(Account).filter_by(username=username.lower()).first()
    if not target or user.id == target.id:
        raise HTTPException(400, "Choose a different account.")
    target.role = payload.role
    db.query(Login).filter_by(account=target.id).delete()
    db.query(Project).filter_by(reviewer=target.id).update({"reviewer": None})
    audit(db, user, "role " + payload.role, target.id)
    db.commit()
    return profile(target)


@router.get("/users")
def users(
    page: int = Query(1, ge=1),
    q: str = Query("", max_length=40),
    user=Depends(admin),
    db: Session = Depends(get_db),
):
    return listing(
        db.query(Account).filter(Account.username.icontains(q, autoescape=True)),
        Account.id,
        page,
        20,
        profile,
    )


@router.get("/audit")
def events(page: int = Query(1, ge=1), user=Depends(admin), db: Session = Depends(get_db)):
    return listing(
        db.query(Audit),
        Audit.id.desc(),
        page,
        25,
        lambda a: dict(
            user=db.get(Account, a.actor).username, action=a.action, subject=a.subject, created=a.created
        ),
    )
