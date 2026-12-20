import asyncio
import logging
import os
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from psycopg import IntegrityError, OperationalError
from pymongo.errors import DuplicateKeyError, PyMongoError
from starlette.concurrency import run_in_threadpool

from . import master, operations, reports, security
from .catalog import reconcile
from .db import connect, init, mongo
from .seed import seed

log = logging.getLogger("uvicorn.error")
peers = set()


async def publish(event):
    async def send(ws):
        try:
            await asyncio.wait_for(ws.send_json({"message": event}), 2)
        except (TimeoutError, RuntimeError, WebSocketDisconnect, OSError):
            log.warning("Dropped disconnected event listener")
            peers.discard(ws)

    await asyncio.gather(*(send(ws) for ws in list(peers)))


async def repair():
    while True:
        await asyncio.sleep(30)
        try:
            if await run_in_threadpool(reconcile):
                await publish("Catalog synchronized")
        except Exception:
            log.exception("Catalog reconciliation failed; retrying in 30s")


@asynccontextmanager
async def lifespan(app):
    await run_in_threadpool(init)
    await run_in_threadpool(
        seed,
        int(os.getenv("SEED_SIZE", "240")),
        int(os.getenv("SEED_WAREHOUSES", "4")),
        int(os.getenv("SEED_NUMBER", "42")),
    )
    await run_in_threadpool(reconcile)
    task = asyncio.create_task(repair())
    yield
    task.cancel()
    with suppress(asyncio.CancelledError):
        await task


app = FastAPI(
    title="NEXUS WMS", lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json"
)
app.add_middleware(GZipMiddleware, minimum_size=1500)
for module in (security, master, operations, reports):
    app.include_router(module.router, prefix="/api")


@app.exception_handler(IntegrityError)
@app.exception_handler(DuplicateKeyError)
async def conflict(request, exc):
    log.warning("Constraint violation: %s", type(exc).__name__)
    return JSONResponse(
        {"detail": "Duplicate, invalid balance or record still referenced by history."}, 409
    )


@app.exception_handler(OperationalError)
@app.exception_handler(PyMongoError)
async def unavailable(request, exc):
    log.exception("Storage operation failed")
    return JSONResponse({"detail": "Storage unavailable. Refresh before retrying."}, 503)


@app.middleware("http")
async def events(request, call_next):
    response = await call_next(request)
    path = request.url.path
    if request.method not in ("GET", "HEAD") and path not in ("/api/login", "/api/logout"):
        if response.status_code < 300:
            await publish(
                getattr(
                    request.state,
                    "event",
                    path.removeprefix("/api/").split("/")[0].title() + " updated",
                )
            )
        elif path.startswith("/api/transfers") and response.status_code not in (401, 403):
            await publish("Transfer failed")
    return response


@app.get("/api/health")
def health():
    with connect() as c:
        c.execute("SELECT 1")
    mongo.command("ping")
    return {"status": "ok"}


@app.websocket("/ws")
async def socket(ws: WebSocket):
    await ws.accept()
    try:
        token = await asyncio.wait_for(ws.receive_text(), 10)
        await run_in_threadpool(security.authenticate, token)
        peers.add(ws)
        await ws.send_json({"message": "connected"})
        while True:
            try:
                await asyncio.wait_for(ws.receive_text(), 30)
            except TimeoutError:
                await run_in_threadpool(security.authenticate, token)
    except (HTTPException, TimeoutError):
        await ws.close(code=4401)
    except WebSocketDisconnect:
        log.debug("Listener disconnected")
    finally:
        peers.discard(ws)
