import os
import secrets
import time
from uuid import UUID

import jwt
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from psycopg.types.json import Jsonb

from .catalog import require
from .db import connect, hasher
from .models import Access, Account, Login

router = APIRouter()
secret = os.getenv("JWT_SECRET") or secrets.token_urlsafe(48)


def audit(c, user, action, **detail):
    c.execute(
        "INSERT INTO audit_logs(actor,action,detail) VALUES (%s,%s,%s)",
        (user["id"], action, Jsonb(detail)),
    )


def authenticate(token):
    try:
        data = jwt.decode(token, secret, algorithms=["HS256"])
    except jwt.InvalidTokenError as e:
        raise HTTPException(401, "Invalid or expired session") from e
    with connect() as c:
        return require(
            c.execute(
                "SELECT id,name,email,role FROM users WHERE id=%s AND version=%s AND active",
                (data["sub"], data["v"]),
            ).fetchone(),
            "Session expired",
            401,
        )


def current(auth: HTTPAuthorizationCredentials = Depends(HTTPBearer(auto_error=False))):
    return authenticate(require(auth, "Login required", 401).credentials)


def admin(user=Depends(current)):
    require(user["role"] == "admin", "Administrator access required", 403)
    return user


@router.post("/login")
def login(body: Login):
    with connect() as c:
        row = require(
            c.execute(
                "SELECT * FROM users WHERE email=%s AND active", (body.email.lower(),)
            ).fetchone(),
            "Invalid credentials",
            401,
        )
        try:
            hasher.verify(row.pop("password"), body.password)
        except VerifyMismatchError as e:
            raise HTTPException(401, "Invalid credentials") from e
        audit(c, row, "Signed in")
        return {
            "token": jwt.encode(
                {"sub": str(row["id"]), "v": row.pop("version"), "exp": int(time.time()) + 28800},
                secret,
                algorithm="HS256",
            ),
            "user": row,
        }


@router.post("/logout")
def logout(user=Depends(current)):
    with connect() as c:
        c.execute("UPDATE users SET version=version+1 WHERE id=%s", (user["id"],))
        audit(c, user, "Signed out")
        return {"ok": True}


@router.get("/users")
def users(user=Depends(admin)):
    with connect() as c:
        return c.execute("SELECT id,name,email,role,active FROM users ORDER BY name").fetchall()


@router.post("/users", status_code=201)
def account(body: Account, user=Depends(admin)):
    with connect() as c:
        c.execute(
            "INSERT INTO users(name,email,role,password) VALUES(%s,%s,%s,%s)",
            (body.name, body.email.lower(), body.role, hasher.hash(body.password)),
        )
        audit(c, user, "User created", email=body.email)
        return {"ok": True}


@router.put("/users/{uid}")
def access(uid: UUID, body: Access, user=Depends(admin)):
    require(uid != user["id"], "Cannot modify your own access", 409)
    with connect() as c:
        require(
            c.execute(
                "UPDATE users SET role=%s,active=%s,version=version+1 WHERE id=%s RETURNING id",
                (body.role, body.active, uid),
            ).fetchone()
        )
        audit(c, user, "Access changed", id=str(uid), **body.model_dump())
        return {"ok": True}
