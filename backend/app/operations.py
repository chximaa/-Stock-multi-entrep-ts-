from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends
from fastapi import Request as HTTPRequest

from .catalog import require, suggestion
from .db import connect, mongo, movement
from .models import Adjustment, Order, Request, Transfer
from .security import admin, audit, current

router = APIRouter()
Kind = Literal["orders", "transfers", "replenishment"]
TABLES = {
    "orders": "orders",
    "transfers": "stock_transfers",
    "replenishment": "replenishment_requests",
}


def lock_levels(c, sites, products):
    # Stable product then warehouse ordering also covers opposing transfers.
    rows = {}
    for p in sorted(products):
        require(
            c.execute(
                "SELECT id FROM product_refs WHERE id=%s AND active FOR SHARE", (p,)
            ).fetchone(),
            "Unavailable product",
            409,
        )
        for w in sorted(sites):
            rows[w, p] = require(
                c.execute(
                    "SELECT quantity FROM stock_levels WHERE warehouse=%s AND product=%s FOR UPDATE",
                    (w, p),
                ).fetchone(),
                "Unknown warehouse or item",
                422,
            )["quantity"]
    return rows


def check(quantity, delta):
    require(quantity + delta >= 0, f"Insufficient stock: {quantity} available", 409)


def notify(request, levels, title):
    labels = [title]
    for (w, p), q in levels.items():
        doc = require(
            mongo.products.find_one({"_id": str(p), "state": "active"}),
            "Catalog synchronization required",
            409,
        )
        if q <= doc["minimum"]:
            labels.append("Critical stock: " + doc["name"])
        if suggestion(q, doc):
            labels.append("Replenishment suggested: " + doc["sku"])
    request.state.event = " · ".join(labels[:5])


@router.post("/inventory", status_code=201)
def adjust(body: Adjustment, request: HTTPRequest, user=Depends(current)):
    with connect() as c:
        w, p = body.warehouse, body.product
        q = lock_levels(c, [w], [p])[w, p]
        delta = body.quantity if body.reason == "incoming" else -body.quantity
        check(q, delta)
        movement(c, user["id"], body.id, w, p, delta, body.reason)
        audit(c, user, "Inventory " + body.reason, **body.model_dump(mode="json"))
        notify(request, {(w, p): q + delta}, "Inventory updated")
        return {"quantity": q + delta}


def draft(body, user):
    transfer = isinstance(body, Transfer)
    w = body.source if transfer else body.warehouse
    if transfer:
        require(w != body.destination, "Select two different warehouses", 422)
    with connect() as c:
        levels = lock_levels(
            c, [w, body.destination] if transfer else [w], [i.product for i in body.items]
        )
        if transfer:
            c.execute(
                "INSERT INTO stock_transfers(id,source,destination) VALUES(%s,%s,%s)",
                (body.id, w, body.destination),
            )
        else:
            c.execute(
                "INSERT INTO orders(id,warehouse,customer) VALUES(%s,%s,%s)",
                (body.id, w, body.customer),
            )
        for item in body.items:
            check(levels[w, item.product], -item.quantity)
            c.execute(
                "INSERT INTO transfer_items VALUES(%s,%s,%s)"
                if transfer
                else "INSERT INTO order_items VALUES(%s,%s,%s)",
                (body.id, item.product, item.quantity),
            )
        audit(
            c,
            user,
            "Transfer created" if transfer else "Order created",
            **body.model_dump(mode="json"),
        )
        return {"id": body.id, "status": "pending"}


@router.post("/orders", status_code=201)
def order(body: Order, user=Depends(current)):
    return draft(body, user)


@router.post("/transfers", status_code=201)
def transfer(body: Transfer, user=Depends(current)):
    return draft(body, user)


@router.post("/replenishment", status_code=201)
def request_stock(body: Request, user=Depends(current)):
    with connect() as c:
        w, p = body.warehouse, body.product
        q = lock_levels(c, [w], [p])[w, p]
        units = suggestion(q, require(mongo.products.find_one({"_id": str(p), "state": "active"})))
        require(units, "No replenishment needed", 409)
        c.execute(
            "INSERT INTO replenishment_requests(id,warehouse,product,quantity) VALUES(%s,%s,%s,%s)",
            (body.id, w, p, units),
        )
        audit(c, user, "Replenishment requested", units=units, **body.model_dump(mode="json"))
        return {"id": body.id, "quantity": units}


def lines(c, kind, oid):
    return c.execute(
        "SELECT product,quantity FROM transfer_items WHERE transfer_id=%s"
        if kind == "transfers"
        else "SELECT product,quantity FROM order_items WHERE order_id=%s",
        (oid,),
    ).fetchall()


@router.post("/{kind}/{oid}/{action}")
def transition(
    kind: Kind,
    oid: UUID,
    action: Literal["approve", "receive", "process", "cancel"],
    request: HTTPRequest,
    user=Depends(current),
):
    table = TABLES[kind]
    with connect() as c:
        row = require(c.execute(f"SELECT * FROM {table} WHERE id=%s FOR UPDATE", (oid,)).fetchone())
        old = row["status"]
        if action == "cancel":
            require(old in ("pending", "approved"), "Already closed", 409)
            status = "cancelled"
        elif kind == "replenishment":
            if action == "approve":
                admin(user)
                require(old == "pending", "Not pending", 409)
                status = "approved"
            else:
                require(action == "receive" and old == "approved", "Approval required", 409)
                w, p = row["warehouse"], row["product"]
                q = lock_levels(c, [w], [p])[w, p]
                movement(c, user["id"], oid, w, p, row["quantity"], "replenishment")
                notify(request, {(w, p): q + row["quantity"]}, "Replenishment received")
                status = "received"
        else:
            require(old == "pending" and action == "process", "Not a pending operation", 409)
            items = lines(c, kind, oid)
            w = row.get("source") or row["warehouse"]
            dst = row.get("destination")
            levels = lock_levels(c, [w, dst] if dst else [w], [i["product"] for i in items])
            for item in items:
                p, n = item["product"], item["quantity"]
                check(levels[w, p], -n)
                movement(c, user["id"], oid, w, p, -n, "transfer" if dst else "order")
                levels[w, p] -= n
                if dst:
                    movement(c, user["id"], oid, dst, p, n, "transfer")
                    levels[dst, p] += n
            notify(request, levels, "Transfer completed" if dst else "Order processed")
            status = "completed"
        c.execute(f"UPDATE {table} SET status=%s WHERE id=%s", (status, oid))
        audit(c, user, kind.title() + " " + status, id=str(oid))
        return {"status": status}
