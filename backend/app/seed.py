"""Deterministic fixtures for a fresh installation, plus additive traffic."""

import argparse
import os
import random
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from .db import assign, connect, init, mongo, movement, site

SITES = [
    ("CAS", "Atlantic Hub", "Casablanca"),
    ("TNG", "Strait Gateway", "Tangier"),
    ("RBA", "Capital Center", "Rabat"),
    ("RAK", "Atlas Depot", "Marrakech"),
    ("AGA", "Souss Logistics", "Agadir"),
    ("FEZ", "Medina Distribution", "Fez"),
]
GROUPS = [
    (
        "Electronics",
        ["Wireless Headset", "USB-C Dock", "Studio Monitor", "Travel Charger", "Compact Camera"],
        (35, 550),
    ),
    (
        "Furniture",
        ["Oak Desk", "Lounge Chair", "Steel Cabinet", "Side Table", "Task Chair"],
        (85, 690),
    ),
    (
        "Apparel",
        ["Crew Tee", "Trail Jacket", "Cotton Hoodie", "Cargo Pants", "Training Shorts"],
        (12, 90),
    ),
    (
        "Home goods",
        ["Travel Mug", "Cotton Throw", "Glass Carafe", "Ceramic Bowl", "Linen Set"],
        (8, 65),
    ),
    (
        "Equipment",
        ["Impact Driver", "Socket Kit", "Safety Harness", "Laser Level", "Tool Chest"],
        (42, 260),
    ),
]
BRANDS = ["Forma", "Northline", "Vertex", "Kora", "Arc", "Delta", "Terra", "Peak", "Mira", "Loft"]


def seed(size=240, warehouses=4, seed_number=42):
    if not 0 <= size <= 10000 or not 1 <= warehouses <= len(SITES):
        raise ValueError("Choose 0?10000 products and 1?6 warehouses")
    if not size:
        return
    r = random.Random(seed_number)

    def uid():
        return str(UUID(int=r.getrandbits(128), version=4))

    now = datetime.now(timezone.utc)
    with connect() as c:
        if not c.execute(
            "INSERT INTO seed_runs VALUES ('initial') ON CONFLICT DO NOTHING RETURNING name"
        ).fetchone():
            return
        if (
            c.execute("SELECT 1 FROM product_refs LIMIT 1").fetchone()
            or c.execute("SELECT 1 FROM warehouses LIMIT 1").fetchone()
        ):
            raise ValueError("Seed requires an empty network")
        actor = c.execute("SELECT id FROM users LIMIT 1").fetchone()["id"]
        sites = [site(c, *row, max(40000, size * 160), uid()) for row in SITES[:warehouses]]
        suppliers, categories = [], []
        for i, brand in enumerate(BRANDS):
            sid = uid()
            suppliers.append(sid)
            mongo.suppliers.replace_one(
                {"_id": sid},
                dict(
                    name=brand + " Supply",
                    email=f"sales@{brand.lower()}.example",
                    phone=f"+212 522 410 0{i:02}",
                    city=SITES[i % 6][2],
                ),
                upsert=True,
            )
        for group, _, _ in GROUPS:
            cid = uid()
            categories.append(cid)
            mongo.categories.replace_one({"_id": cid}, {"name": group}, upsert=True)
        products = []
        with c.pipeline():
            for i in range(size):
                pid = uid()
                g = i % 5
                b = (i // 25) % 10
                _, names, prices = GROUPS[g]
                attrs = [
                    dict(voltage="220V", warranty_months=24),
                    dict(material="Oak", dimensions=dict(width=120, height=80, depth=60)),
                    dict(size=r.choice(["S", "M", "L", "XL"]), material="Cotton"),
                    dict(dishwasher_safe=True),
                    dict(weight_kg=3.4),
                ][g]
                attrs.update(brand=BRANDS[b], color=r.choice(["Stone", "Black", "Blue", "White"]))
                products.append(
                    dict(
                        _id=pid,
                        sku=f"NX-{10001 + i}",
                        name=f"{BRANDS[b]} {names[(i // 5) % 5]} {100 + i // 25}",
                        category=categories[g],
                        supplier=suppliers[b],
                        price=round(r.uniform(*prices), 2),
                        attributes=attrs,
                        description=f"{GROUPS[g][0]} · {attrs['color']} finish",
                        supplier_info=dict(lead_days=r.randint(2, 14)),
                        minimum=5,
                        maximum=250,
                        threshold=18,
                        reorder=90,
                        state="active",
                    )
                )
                c.execute("INSERT INTO product_refs VALUES (%s,true)", (pid,))
                for j, w in enumerate(sites):
                    assign(c, w, pid)
                    qty = r.randint(55, 165) - j * 10
                    movement(c, actor, uid(), w, pid, qty, "opening", now - timedelta(days=61))
                    for day in range(60, 0, -5):
                        when = now - timedelta(days=day - 5, minutes=r.randrange(65, 7200))
                        delta = (
                            r.randint(6, 24) if r.random() < 0.49 or qty < 26 else -r.randint(6, 22)
                        )
                        qty += delta
                        movement(
                            c,
                            actor,
                            uid(),
                            w,
                            pid,
                            delta,
                            "incoming" if delta > 0 else "outgoing",
                            when,
                        )
                    if r.random() < 0.06:
                        target = r.choice([0, 3, 8, 12, 16])
                        if qty > target:
                            movement(
                                c,
                                actor,
                                uid(),
                                w,
                                pid,
                                target - qty,
                                "outgoing",
                                now - timedelta(minutes=i % 60),
                            )
        for i, p in enumerate(products[:30]):
            pid = p["_id"]
            w = sites[i % len(sites)]
            dst = sites[(i + 1) % len(sites)]
            op = uid()
            when = now - timedelta(hours=i * 3)
            transfer = i % 2 == 0 and len(sites) > 1
            available = c.execute(
                "SELECT quantity FROM stock_levels WHERE warehouse=%s AND product=%s", (w, pid)
            ).fetchone()["quantity"]
            status = "completed" if i > 4 and available >= 3 else "pending"
            if transfer:
                c.execute(
                    "INSERT INTO stock_transfers VALUES(%s,%s,%s,%s,%s)", (op, w, dst, status, when)
                )
                c.execute("INSERT INTO transfer_items VALUES(%s,%s,3)", (op, pid))
            else:
                c.execute(
                    "INSERT INTO orders VALUES(%s,%s,%s,%s,%s)",
                    (op, w, BRANDS[i % 10] + " Retail", status, when),
                )
                c.execute("INSERT INTO order_items VALUES(%s,%s,3)", (op, pid))
            if status == "completed":
                movement(c, actor, op, w, pid, -3, "transfer" if transfer else "order", when)
                if transfer:
                    movement(c, actor, op, dst, pid, 3, "transfer", when)
        c.execute("""INSERT INTO replenishment_requests(id,warehouse,product,quantity)
                     SELECT gen_random_uuid(),warehouse,product,90 FROM stock_levels WHERE quantity<18 ORDER BY product LIMIT 4""")
        c.execute(
            "INSERT INTO audit_logs(actor,action,detail) VALUES(%s,'Network initialized',jsonb_build_object('products',%s::int))",
            (actor, size),
        )
        from pymongo import ReplaceOne

        mongo.products.bulk_write([ReplaceOne({"_id": p["_id"]}, p, upsert=True) for p in products])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--products", type=int, default=int(os.getenv("SEED_SIZE", "240")))
    parser.add_argument("--warehouses", type=int, choices=range(1, 7), default=4)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--movements", type=int, default=0)
    args = parser.parse_args()
    init()
    if args.movements:
        with connect() as c:
            actor = c.execute("SELECT id FROM users WHERE role='admin' LIMIT 1").fetchone()["id"]
            rows = c.execute(
                "SELECT warehouse,product FROM stock_levels JOIN product_refs ON product=id WHERE active ORDER BY warehouse,product FOR UPDATE"
            ).fetchall()
            if not rows:
                raise ValueError("No active products to receive")
            rng = random.Random(args.seed)
            for _ in range(args.movements):
                row = rng.choice(rows)
                movement(c, actor, uuid4(), **row, delta=rng.randint(1, 8), reason="incoming")
    else:
        seed(args.products, args.warehouses, args.seed)
