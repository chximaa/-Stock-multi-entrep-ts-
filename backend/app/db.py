import os
from pathlib import Path
from uuid import uuid4

import psycopg
from argon2 import PasswordHasher
from psycopg.rows import dict_row
from pymongo import TEXT, MongoClient

name = os.getenv("NEXUS_DATABASE", "nexus")
mongo = MongoClient("mongodb://mongo", serverSelectionTimeoutMS=3000, socketTimeoutMS=5000)[name]
hasher = PasswordHasher()


def connect():
    return psycopg.connect(
        host="postgres", dbname=name, user="postgres", row_factory=dict_row, connect_timeout=5
    )


def init():
    with connect() as c:
        c.execute(Path(__file__).with_name("schema.sql").read_text())
        if not c.execute("SELECT 1 FROM users LIMIT 1").fetchone():
            c.execute(
                "INSERT INTO users(email,name,password,role) VALUES ('admin@nexus.test','Alex Morgan',%s,'admin')",
                (hasher.hash(os.environ["ADMIN_PASSWORD"]),),
            )
    base = {
        "_id": {"bsonType": "string", "pattern": "^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$"},
        "name": {"bsonType": "string", "minLength": 1},
    }
    string = {"bsonType": "string"}
    integer = {"bsonType": "int", "minimum": 0}
    schemas = {
        "categories": {},
        "suppliers": dict(email=string, phone=string, city=string),
        "products": dict(
            sku={"bsonType": "string", "minLength": 1},
            category=base["_id"],
            supplier=base["_id"],
            description=string,
            attributes={"bsonType": "object"},
            supplier_info={"bsonType": "object"},
            price={"bsonType": ["double", "int"], "minimum": 0},
            minimum=integer,
            maximum=integer,
            threshold=integer,
            reorder={**integer, "minimum": 1},
            state={"enum": ["pending", "active", "archived"]},
        ),
    }
    for collection, fields in schemas.items():
        props = {**base, **fields}
        validator = {
            "$jsonSchema": {
                "bsonType": "object",
                "required": list(props),
                "properties": props,
                "additionalProperties": False,
            }
        }
        if collection not in mongo.list_collection_names():
            mongo.create_collection(collection, validator=validator)
        else:
            mongo.command("collMod", collection, validator=validator)
        mongo[collection].create_index("sku" if collection == "products" else "name", unique=True)
    for field in ("category", "supplier", "attributes.$**", "state"):
        mongo.products.create_index(field)
    mongo.products.create_index([("name", TEXT), ("description", TEXT), ("sku", TEXT)])


def site(c, code, title, city, capacity, uid=None):
    wid = uid or uuid4()
    c.execute("INSERT INTO warehouses VALUES (%s,%s,%s,%s,%s)", (wid, code, title, city, capacity))
    c.execute(
        """INSERT INTO warehouse_locations(warehouse,zone,rack)
                 SELECT %s,z,z||'-0'||n FROM unnest(ARRAY['A','B','C','D']) z CROSS JOIN generate_series(1,6) n""",
        (wid,),
    )
    return wid


def assign(c, warehouse, product):
    c.execute(
        """INSERT INTO stock_levels(warehouse,product,location)
        SELECT warehouse,%s,id FROM warehouse_locations WHERE warehouse=%s ORDER BY rack LIMIT 1 OFFSET %s
        ON CONFLICT DO NOTHING""",
        (product, warehouse, int(str(product)[-8:], 16) % 24),
    )


def movement(c, actor, operation, warehouse, product, delta, reason, created=None):
    c.execute(
        """INSERT INTO stock_movements(actor,operation,warehouse,product,delta,reason,created)
                 VALUES (%s,%s,%s,%s,%s,%s,coalesce(%s,now()))""",
        (actor, operation, warehouse, product, delta, reason, created),
    )
