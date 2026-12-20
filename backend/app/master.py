import json
import re
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Query

from .catalog import catalog_lock, reconcile, register, require, retry
from .db import assign, connect, mongo, site
from .models import Category, Product, Supplier, Warehouse
from .security import admin, audit, current

router = APIRouter()


@router.get("/warehouses")
def warehouses(user=Depends(current)):
    with connect() as c:
        return c.execute("SELECT * FROM warehouses ORDER BY code").fetchall()


@router.get("/warehouses/{wid}")
def warehouse(wid: UUID, user=Depends(current)):
    with connect() as c:
        row = require(c.execute("SELECT * FROM warehouses WHERE id=%s", (wid,)).fetchone())
        row["locations"] = c.execute(
            """SELECT rack,zone,coalesce(sum(quantity),0) units FROM warehouse_locations l
            LEFT JOIN stock_levels s ON location=l.id WHERE l.warehouse=%s GROUP BY rack,zone ORDER BY rack""",
            (wid,),
        ).fetchall()
        return row


@router.post("/warehouses", status_code=201)
def create_site(body: Warehouse, user=Depends(admin)):
    with connect() as c:
        catalog_lock(c)
        wid = site(c, body.code, body.name, body.city, body.capacity)
        for row in c.execute("SELECT id FROM product_refs WHERE active"):
            assign(c, wid, row["id"])
        audit(c, user, "Warehouse created", id=str(wid), **body.model_dump())
        return {"id": wid}


@router.put("/warehouses/{wid}")
def edit_site(wid: UUID, body: Warehouse, user=Depends(admin)):
    with connect() as c:
        require(
            c.execute(
                "UPDATE warehouses SET code=%s,name=%s,city=%s,capacity=%s WHERE id=%s RETURNING id",
                (body.code, body.name, body.city, body.capacity, wid),
            ).fetchone()
        )
        audit(c, user, "Warehouse updated", id=str(wid), **body.model_dump())
        return {"id": wid}


@router.delete("/warehouses/{wid}")
def delete_site(wid: UUID, user=Depends(admin)):
    with connect() as c:
        catalog_lock(c)
        require(c.execute("SELECT id FROM warehouses WHERE id=%s FOR UPDATE", (wid,)).fetchone())
        c.execute("DELETE FROM stock_levels WHERE warehouse=%s AND quantity=0", (wid,))
        c.execute("DELETE FROM warehouses WHERE id=%s", (wid,))
        audit(c, user, "Warehouse deleted", id=str(wid))
        return {"ok": True}


@router.get("/products")
def products(
    q: str = "",
    category: UUID | None = None,
    supplier: UUID | None = None,
    attribute: str = "",
    value: str = "",
    page: int = Query(1, ge=1),
    limit: int = Query(30, ge=1, le=500),
    user=Depends(current),
):
    query = {"state": "active"}
    if q:
        query["$text"] = {"$search": q}
    if category:
        query["category"] = str(category)
    if supplier:
        query["supplier"] = str(supplier)
    if attribute:
        require(re.fullmatch(r"[\w -]+(\.[\w -]+)*", attribute), "Invalid attribute", 422)
        try:
            parsed = json.loads(value)
        except ValueError:
            parsed = value
        require(isinstance(parsed, (str, int, float, bool)), "Expected a scalar value", 422)
        query["attributes." + attribute] = {"$eq": parsed}
    return {
        "total": mongo.products.count_documents(query),
        "items": list(mongo.products.find(query).sort("sku").skip((page - 1) * limit).limit(limit)),
    }


@router.get("/products/{pid}")
def product(pid: UUID, user=Depends(current)):
    return require(mongo.products.find_one({"_id": str(pid), "state": "active"}))


def validate_links(body):
    require(mongo.categories.find_one({"_id": str(body.category)}), "Unknown category", 422)
    require(mongo.suppliers.find_one({"_id": str(body.supplier)}), "Unknown supplier", 422)


@router.post("/products", status_code=201)
def add_product(body: Product, user=Depends(admin)):
    pid = uuid4()
    with connect() as c:
        catalog_lock(c)
        validate_links(body)
        doc = {**body.model_dump(mode="json"), "state": "pending"}
        retry(
            lambda: mongo.products.update_one({"_id": str(pid)}, {"$setOnInsert": doc}, upsert=True)
        )
        register(c, pid)
        audit(c, user, "Product created", sku=body.sku, id=str(pid))
    reconcile()
    return {"id": pid}


@router.put("/products/{pid}")
def edit_product(pid: UUID, body: Product, user=Depends(admin)):
    with connect() as c:
        catalog_lock(c)
        validate_links(body)
        require(
            retry(
                lambda: mongo.products.update_one(
                    {"_id": str(pid), "state": "active"}, {"$set": body.model_dump(mode="json")}
                )
            ).matched_count
        )
        audit(c, user, "Product updated", id=str(pid), sku=body.sku)
        return {"id": pid}


@router.delete("/products/{pid}")
def archive(pid: UUID, user=Depends(admin)):
    with connect() as c:
        catalog_lock(c)
        require(
            c.execute(
                "SELECT id FROM product_refs WHERE id=%s AND active FOR UPDATE", (pid,)
            ).fetchone()
        )
        for sql in [
            "SELECT 1 FROM stock_levels WHERE product=%s AND quantity>0",
            "SELECT 1 FROM order_items JOIN orders ON id=order_id WHERE product=%s AND status='pending'",
            "SELECT 1 FROM transfer_items JOIN stock_transfers ON id=transfer_id WHERE product=%s AND status='pending'",
            "SELECT 1 FROM replenishment_requests WHERE product=%s AND status IN ('pending','approved')",
        ]:
            require(
                not c.execute(sql, (pid,)).fetchone(), "Product has stock or open operations", 409
            )
        c.execute("UPDATE product_refs SET active=false WHERE id=%s", (pid,))
        audit(c, user, "Product archived", id=str(pid))
    reconcile()
    return {"ok": True}


Group = Literal["categories", "suppliers"]


@router.get("/catalog/{group}")
def directory(group: Group, user=Depends(current)):
    return list(mongo[group].find().sort("name"))


def directory_write(group, body, user, uid=None):
    require((group == "suppliers") == isinstance(body, Supplier), "Incorrect fields", 422)
    with connect() as c:
        catalog_lock(c)
        key = str(uid or uuid4())
        result = mongo[group].replace_one({"_id": key}, body.model_dump(), upsert=not uid)
        require(not uid or result.matched_count)
        audit(c, user, group.title() + " saved", id=key, name=body.name)
        return {"id": key}


@router.post("/catalog/{group}", status_code=201)
def add_group(group: Group, body: Supplier | Category, user=Depends(admin)):
    return directory_write(group, body, user)


@router.put("/catalog/{group}/{uid}")
def change_group(group: Group, uid: UUID, body: Supplier | Category, user=Depends(admin)):
    return directory_write(group, body, user, uid)


@router.delete("/catalog/{group}/{uid}")
def remove_group(group: Group, uid: UUID, user=Depends(admin)):
    with connect() as c:
        catalog_lock(c)
        require(
            not mongo.products.find_one(
                {"supplier" if group == "suppliers" else "category": str(uid)}
            ),
            "Linked to a product",
            409,
        )
        require(mongo[group].delete_one({"_id": str(uid)}).deleted_count)
        audit(c, user, group.title() + " removed", id=str(uid))
        return {"ok": True}
