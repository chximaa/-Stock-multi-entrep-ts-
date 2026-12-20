import os
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient
from pymongo.errors import AutoReconnect, WriteError

os.environ.update(
    NEXUS_DATABASE="nexus_test_" + uuid4().hex[:10],
    SEED_SIZE="8",
    SEED_WAREHOUSES="4",
    SEED_NUMBER="42",
)
from app.catalog import reconcile, retry
from app.db import connect, mongo, name
from app.main import app


def db_command(stmt):
    with psycopg.connect(host="postgres", dbname="postgres", user="postgres", autocommit=True) as c:
        c.execute(stmt)


@pytest.fixture(scope="module")
def client():
    db_command("CREATE DATABASE " + name)
    try:
        with TestClient(app) as api:
            response = api.post(
                "/api/login",
                json={"email": "admin@nexus.test", "password": os.environ["ADMIN_PASSWORD"]},
            )
            assert response.status_code == 200, response.text
            api.headers["Authorization"] = "Bearer " + response.json()["token"]
            yield api
    finally:
        mongo.client.drop_database(name)
        db_command("DROP DATABASE " + name)


def test_auth(client):
    assert client.get("/api/work", headers={"Authorization": "Bearer invalid"}).status_code == 401
    body = dict(name="Test", role="manager", email="test@example.org", password="testing12345")
    assert client.post("/api/users", json=body).status_code == 201
    token = client.post("/api/login", json={k: body[k] for k in ("email", "password")}).json()[
        "token"
    ]
    headers = {"Authorization": "Bearer " + token}
    assert (
        client.post(
            "/api/warehouses",
            headers=headers,
            json=dict(code="AA", name="A", city="B", capacity=10),
        ).status_code
        == 403
    )
    assert client.post("/api/logout", headers=headers).status_code == 200
    assert client.get("/api/work", headers=headers).status_code == 401


def test_documents(client):
    with pytest.raises(WriteError):
        mongo.products.insert_one({"_id": str(uuid4())})
    doc = client.get("/api/products?attribute=dimensions.width&value=120").json()["items"][0]
    assert doc in client.get("/api/products?supplier=" + doc["supplier"]).json()["items"]
    del doc["_id"], doc["state"]
    doc["sku"] = "TEST-1"
    result = client.post("/api/products", json=doc)
    assert result.status_code == 201, result.text
    pid = result.json()["id"]
    doc["attributes"]["size"] = "XL"
    assert client.put("/api/products/" + pid, json=doc).status_code == 200
    assert client.get("/api/products?attribute=size&value=XL").json()["total"] >= 1
    assert sum(s["product"] == pid for s in client.get("/api/inventory").json()["stock"]) == 4
    assert client.delete("/api/products/" + pid).status_code == 200
    assert client.get("/api/products/" + pid).status_code == 404


def test_sync(client):
    p = mongo.products.find_one({"state": "active"})
    p.update(_id=str(uuid4()), sku="RETRY", state="pending")
    mongo.products.insert_one(p)
    assert reconcile() == 1 and reconcile() == 0
    with connect() as c:
        assert (
            c.execute(
                "SELECT count(*) n FROM stock_levels WHERE product=%s", (p["_id"],)
            ).fetchone()["n"]
            == 4
        )
    attempts = []

    def flaky():
        attempts.append(1)
        if len(attempts) < 3:
            raise AutoReconnect()
        return True

    assert retry(flaky) and len(attempts) == 3


def new_site(client):
    body = dict(code=uuid4().hex[:6].upper(), name="Test depot", city="Rabat", capacity=100)
    res = client.post("/api/warehouses", json=body)
    assert res.status_code == 201, res.text
    return res.json()["id"]


def adjust(client, w, p, n):
    return client.post(
        "/api/inventory",
        json=dict(
            id=str(uuid4()),
            warehouse=w,
            product=p,
            quantity=abs(n),
            reason="incoming" if n > 0 else "outgoing",
        ),
    )


def stock(client, w):
    return {
        r["product"]: r["quantity"]
        for r in client.get("/api/inventory?warehouse=" + w).json()["stock"]
    }


def test_concurrency(client):
    w = new_site(client)
    p = next(iter(stock(client, w)))
    assert adjust(client, w, p, 0).status_code == 422
    assert adjust(client, w, p, 10).status_code == 201
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(lambda _: adjust(client, w, p, -8).status_code, range(2))) == [
            201,
            409,
        ]
    assert stock(client, w)[p] == 2
    with pytest.raises(psycopg.errors.CheckViolation), connect() as c:
        c.execute("UPDATE stock_levels SET quantity=-1 WHERE warehouse=%s", (w,))


def test_transfer_and_orders(client):
    a, b = new_site(client), new_site(client)
    p, q = list(stock(client, a))[:2]
    for pid in (p, q):
        assert adjust(client, a, pid, 10).status_code == 201
    items = [dict(product=i, quantity=6) for i in (p, q)]

    def create():
        body = dict(id=str(uuid4()), source=a, destination=b, items=items)
        assert client.post("/api/transfers", json=body).status_code == 201
        assert client.post("/api/transfers", json=body).status_code == 409
        return "/api/transfers/" + body["id"] + "/process"

    paths = [create(), create()]
    adjust(client, a, q, -5)
    assert client.post(paths[0]).status_code == 409
    assert stock(client, a)[p] == 10 and stock(client, b)[p] == 0
    adjust(client, a, q, 5)
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(lambda path: client.post(path).status_code, paths)) == [200, 409]
    assert stock(client, a)[p] == 4 and stock(client, b)[p] == 6
    order = dict(id=str(uuid4()), warehouse=b, customer="Shop", items=items)
    assert client.post("/api/orders", json=order).status_code == 201
    assert client.post("/api/orders/" + order["id"] + "/process").status_code == 200
    assert stock(client, b)[p] == 0
    assert client.delete("/api/warehouses/" + a).status_code == 409


def test_replenishment_and_events(client):
    w = new_site(client)
    p = next(iter(stock(client, w)))
    rid = str(uuid4())
    with client.websocket_connect("/ws") as ws:
        ws.send_text(client.headers["Authorization"].split()[1])
        assert ws.receive_json()["message"] == "connected"
        assert (
            client.post("/api/replenishment", json=dict(id=rid, warehouse=w, product=p)).status_code
            == 201
        )
        assert "Replenishment" in ws.receive_json()["message"]
    path = "/api/replenishment/" + rid
    assert client.post(path + "/receive").status_code == 409
    assert client.post(path + "/approve").status_code == 200
    assert client.post(path + "/receive").status_code == 200
    assert stock(client, w)[p] == 90
    assert (
        client.get("/api/analytics").json()["series"][-1]["units"]
        == client.get("/api/inventory").json()["units"]
    )
    assert client.get("/api/work").status_code == 200
    assert client.get("/api/activity").status_code == 200


def test_site_and_supplier_crud(client):
    wid = new_site(client)
    site = client.get("/api/warehouses/" + wid).json()
    assert len(site["locations"]) == 24
    assert (
        client.put(
            "/api/warehouses/" + wid,
            json=dict(code=site["code"], name="North", city="Fes", capacity=9000),
        ).status_code
        == 200
    )
    assert client.delete("/api/warehouses/" + wid).status_code == 200
    supplier = dict(name="Parts Inc", phone="123", city="Rabat", email="info@parts.test")
    path = "/api/catalog/suppliers"
    uid = client.post(path, json=supplier).json()["id"]
    supplier["phone"] = "456"
    assert client.put(path + "/" + uid, json=supplier).status_code == 200
    assert client.delete(path + "/" + uid).status_code == 200


def test_partial_failure(client, monkeypatch):
    from app import master

    doc = client.get("/api/products").json()["items"][0]
    del doc["_id"], doc["state"]
    doc.update(sku="UNPUBLISHED")

    def fail():
        raise AutoReconnect("simulated interruption")

    with monkeypatch.context() as m:
        m.setattr(master, "reconcile", fail)
        assert client.post("/api/products", json=doc).status_code == 503
    pending = mongo.products.find_one({"sku": "UNPUBLISHED"})
    assert pending["state"] == "pending"
    assert reconcile() == 1
    assert client.get("/api/products/" + pending["_id"]).status_code == 200


def test_ledger_balances(client):
    with connect() as c:
        mismatches = c.execute("""SELECT s.warehouse,s.product FROM stock_levels s
            LEFT JOIN stock_movements m USING(warehouse,product)
            GROUP BY s.warehouse,s.product,s.quantity HAVING s.quantity<>coalesce(sum(m.delta),0)""").fetchall()
        assert not mismatches
    with pytest.raises(psycopg.errors.CheckViolation), connect() as c:
        c.execute("UPDATE stock_movements SET delta=1")
