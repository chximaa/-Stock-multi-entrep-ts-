from collections import Counter
from datetime import date, datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from .catalog import require, suggestion
from .db import connect, mongo
from .operations import TABLES
from .security import current

router = APIRouter()


@router.get("/inventory")
def inventory(warehouse: UUID | None = None, user=Depends(current)):
    with connect() as c:
        rows = c.execute(
            """SELECT s.warehouse,s.product,s.quantity,l.rack,l.zone
            FROM stock_levels s JOIN warehouse_locations l ON s.location=l.id
            JOIN product_refs r ON s.product=r.id WHERE active AND (%s::uuid IS NULL OR s.warehouse=%s)
            ORDER BY quantity,s.product""",
            (warehouse, warehouse),
        ).fetchall()
        docs = {p["_id"]: p for p in mongo.products.find({"state": "active"})}
        for row in rows:
            p = require(docs.get(str(row["product"])), "Catalog recovery in progress", 503)
            q = row["quantity"]
            row.update(
                suggested=suggestion(q, p),
                status="Out of stock"
                if not q
                else "Critical"
                if q <= p["minimum"]
                else "Low stock"
                if q < p["threshold"]
                else "In stock",
            )
        return {
            "stock": rows,
            "products": list(docs.values()),
            "units": sum(r["quantity"] for r in rows),
            "value": round(sum(r["quantity"] * docs[str(r["product"])]["price"] for r in rows), 2),
            "low": len({r["product"] for r in rows if r["suggested"]}),
            "empty": len({r["product"] for r in rows if not r["quantity"]}),
        }


@router.get("/analytics")
def analytics(
    warehouse: UUID | None = None,
    days: int = Query(30, ge=1, le=366),
    end: date | None = None,
    user=Depends(current),
):
    end = end or datetime.now(timezone.utc).date()
    start = end - timedelta(days=days - 1)
    require(end <= datetime.now(timezone.utc).date(), "Future period", 422)
    with connect() as c:
        c.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        flows = c.execute(
            """SELECT created::date AS day,warehouse,product,
              sum(greatest(delta,0)) FILTER(WHERE reason<>'opening') incoming,
              sum(greatest(-delta,0)) outgoing, sum(delta) net,
              sum(-delta) FILTER(WHERE reason IN ('order','outgoing')) shipped
              FROM stock_movements WHERE created>=%s AND (%s::uuid IS NULL OR warehouse=%s)
              GROUP BY 1,2,3""",
            (start, warehouse, warehouse),
        ).fetchall()
        levels = c.execute(
            """SELECT warehouse,product,quantity FROM stock_levels
            WHERE (%s::uuid IS NULL OR warehouse=%s)""",
            (warehouse, warehouse),
        ).fetchall()
        prices = {p["_id"]: p["price"] for p in mongo.products.find({}, {"price": 1})}
        total = sum(r["quantity"] for r in levels)
        value = sum(r["quantity"] * prices[str(r["product"])] for r in levels)
        network = Counter()
        moved = Counter()
        series = {
            start + timedelta(days=i): dict(incoming=0, outgoing=0, net=0, shipped=0, cost=0)
            for i in range(days)
        }
        for r in flows:
            cost = r["net"] * prices[str(r["product"])]
            total -= r["net"]
            value -= cost
            if r["day"] > end:
                continue
            day = series[r["day"]]
            for field in ("incoming", "outgoing", "net", "shipped"):
                day[field] += r[field] or 0
            day["cost"] += cost
            units = (r["incoming"] or 0) + r["outgoing"]
            network[r["warehouse"]] += units
            moved[r["product"]] += units
        for day, row in series.items():
            total += row.pop("net")
            value += row.pop("cost")
            row.update(
                date=day,
                units=total,
                value=round(value, 2),
                turnover=round(row["shipped"] / total, 4) if total else 0,
            )
        avg = sum(r["units"] for r in series.values()) / days
        return {
            "series": list(series.values()),
            "performance": network,
            "top": moved.most_common(10),
            "turnover": round(sum(r["shipped"] for r in series.values()) / avg, 3) if avg else 0,
        }


@router.get("/history")
def history(
    warehouse: UUID | None = None,
    product: UUID | None = None,
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    user=Depends(current),
):
    with connect() as c:
        return c.execute(
            """SELECT m.*,u.name FROM stock_movements m JOIN users u ON m.actor=u.id
            WHERE (%s::uuid IS NULL OR warehouse=%s) AND (%s::uuid IS NULL OR product=%s)
            ORDER BY created DESC,m.id DESC LIMIT %s OFFSET %s""",
            (warehouse, warehouse, product, product, limit, offset),
        ).fetchall()


@router.get("/activity")
def activity(
    q: str = "",
    start: date | None = None,
    end: date | None = None,
    offset: int = Query(0, ge=0),
    user=Depends(current),
):
    with connect() as c:
        return c.execute(
            """SELECT a.*,u.name FROM audit_logs a JOIN users u ON a.actor=u.id
            WHERE concat_ws(' ',action,u.name,detail::text) ILIKE %s
            AND (%s::date IS NULL OR a.created>=%s) AND (%s::date IS NULL OR a.created<%s::date+1)
            ORDER BY a.created DESC,a.id DESC LIMIT 50 OFFSET %s""",
            ("%" + q + "%", start, start, end, end, offset),
        ).fetchall()


@router.get("/work")
def work(user=Depends(current)):
    with connect() as c:
        result = {}
        for kind, table in TABLES.items():
            if kind == "replenishment":
                result[kind] = c.execute(
                    "SELECT * FROM replenishment_requests ORDER BY created DESC"
                ).fetchall()
            else:
                detail, key = (
                    ("order_items", "order_id")
                    if kind == "orders"
                    else ("transfer_items", "transfer_id")
                )
                result[kind] = (
                    c.execute(f"""SELECT h.*,json_agg(json_build_object('product',i.product,'quantity',i.quantity)) items
                    FROM {table} h JOIN {detail} i ON i.{key}=h.id GROUP BY h.id ORDER BY created DESC""").fetchall()
                )
        return result
