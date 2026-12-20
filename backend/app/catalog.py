import logging
import time
from uuid import UUID

from fastapi import HTTPException
from pymongo.errors import AutoReconnect

from .db import assign, connect, mongo

log = logging.getLogger("uvicorn.error")


def require(value, message="Record not found", code=404):
    if not value:
        raise HTTPException(code, message)
    return value


def catalog_lock(c):
    c.execute("SELECT pg_advisory_xact_lock(82001)")


def retry(fn):
    for attempt in range(3):
        try:
            return fn()
        except AutoReconnect:
            log.exception("MongoDB connection failed, attempt %d", attempt + 1)
            if attempt == 2:
                raise
            time.sleep(0.1 * (2**attempt))


def register(c, pid):
    if c.execute(
        "INSERT INTO product_refs VALUES(%s,true) ON CONFLICT DO NOTHING RETURNING id", (pid,)
    ).fetchone():
        for row in c.execute("SELECT id FROM warehouses"):
            assign(c, row["id"], pid)


def reconcile():
    # Serialized with catalog writes. Publish only identities already committed.
    with connect() as c:
        catalog_lock(c)
        refs = {str(row["id"]): row["active"] for row in c.execute("SELECT * FROM product_refs")}
        for p in mongo.products.find({"state": "pending"}, {"_id": 1}):
            if p["_id"] not in refs:
                register(c, UUID(p["_id"]))
    with connect() as c:
        catalog_lock(c)
        inactive = [
            str(row["id"]) for row in c.execute("SELECT id FROM product_refs WHERE NOT active")
        ]
        archived = retry(
            lambda: mongo.products.update_many(
                {"_id": {"$in": inactive}, "state": {"$ne": "archived"}},
                {"$set": {"state": "archived"}},
            )
        )
        active = [str(row["id"]) for row in c.execute("SELECT id FROM product_refs WHERE active")]
        return (
            archived.modified_count
            + retry(
                lambda: mongo.products.update_many(
                    {"_id": {"$in": active}, "state": "pending"}, {"$set": {"state": "active"}}
                )
            ).modified_count
        )


def suggestion(q, p):
    return min(p["maximum"] - q, p["reorder"]) if q < p["threshold"] else 0
