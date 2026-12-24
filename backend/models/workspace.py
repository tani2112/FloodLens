"""Additive workspace tables. Unlinked historical scenarios remain public."""

from time import time
from uuid import uuid4

from sqlalchemy import Column, Float, ForeignKey, Integer, String, Text

from backend.db import Base


def key():
    return uuid4().hex


class Account(Base):
    __tablename__ = "accounts"
    id = Column(String, primary_key=True, default=key)
    username = Column(String(40), unique=True, nullable=False)
    name = Column(String(100), nullable=False)
    role = Column(String(12), nullable=False, default="student")
    password = Column(String, nullable=False)
    recovery = Column(String, nullable=False)
    created = Column(Float, nullable=False, default=time)


class Login(Base):
    __tablename__ = "sessions"
    access = Column(String, primary_key=True)
    refresh = Column(String, unique=True, nullable=False)
    account = Column(String, ForeignKey("accounts.id"), index=True, nullable=False)
    issued = Column(Float, nullable=False, default=time)
    expires = Column(Float, nullable=False)


class Project(Base):
    __tablename__ = "projects"
    id = Column(String, primary_key=True, default=key)
    owner = Column(String, ForeignKey("accounts.id"), index=True, nullable=False)
    reviewer = Column(String, ForeignKey("accounts.id"), index=True)
    name = Column(String(100), nullable=False)
    created = Column(Float, default=time, nullable=False)


class Assignment(Base):
    __tablename__ = "scenario_projects"
    scenario = Column(String, ForeignKey("scenarios.id"), primary_key=True)
    project = Column(String, ForeignKey("projects.id"), nullable=False, index=True)


class Feedback(Base):
    __tablename__ = "feedback"
    id = Column(Integer, primary_key=True)
    project = Column(String, ForeignKey("projects.id"), nullable=False, index=True)
    account = Column(String, ForeignKey("accounts.id"), nullable=False)
    text = Column(Text, nullable=False)
    created = Column(Float, nullable=False, default=time)


class Audit(Base):
    __tablename__ = "audit_events"
    id = Column(Integer, primary_key=True)
    actor = Column(String, ForeignKey("accounts.id"), nullable=False, index=True)
    action = Column(String, nullable=False)
    subject = Column(String, nullable=False)
    created = Column(Float, nullable=False, default=time)
