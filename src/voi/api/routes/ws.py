"""The live socket: device state in, everything realtime out.

A database session is opened per message, not held for the socket's lifetime,
so thousands of idle sockets don't pin thousands of connections.
"""

import json
import logging

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from voi.api.deps import COOKIE
from voi.db import User
from voi.services import accounts, live
from voi.services.context import Ctx
from voi.services.people import partner_of

router = APIRouter()
log = logging.getLogger(__name__)
RELAY = {"rtc", "game", "typing", "draw"}  # passed straight to the partner
MAX_FRAME = 64_000


@router.websocket("/ws")
async def socket(ws: WebSocket):
    st = ws.app.state

    def ctx_for(session) -> Ctx:
        return Ctx(db=session, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter)

    async with st.db.session() as s:
        user = await accounts.user_for_token(ctx_for(s), ws.cookies.get(COOKIE))
        if not user:
            await ws.close(code=4401)
            return
        user_id = user.id
    await ws.accept()
    conn_id = await st.hub.connect(user_id, ws)
    try:
        async with st.db.session() as s:
            ctx = ctx_for(s)
            await live.touch(ctx, await s.get(User, user_id))
            await live.push_to_partner(ctx, await s.get(User, user_id))
        while True:
            raw = await ws.receive_text()
            if len(raw) > MAX_FRAME:
                continue
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(msg, dict):
                continue
            t = msg.get("t")
            if t == "ping":
                await st.hub.touch(user_id, conn_id)
                await ws.send_json({"t": "pong"})
                continue
            async with st.db.session() as s:
                ctx = ctx_for(s)
                user = await s.get(User, user_id)
                if user is None:
                    break
                if t == "state":
                    await live.update(ctx, user, msg)
                elif t in RELAY and user.couple_id:
                    p = await partner_of(ctx, user)
                    if p:
                        await st.hub.send([p.id], {**msg, "from": user_id})
    except WebSocketDisconnect:
        pass
    except Exception:
        log.exception("socket error for user %s", user_id)
    finally:
        await st.hub.disconnect(user_id, conn_id)
        try:
            async with st.db.session() as s:
                ctx = ctx_for(s)
                user = await s.get(User, user_id)
                if user:
                    await live.touch(ctx, user)
                    await live.push_to_partner(ctx, user)
        except Exception:
            log.exception("socket cleanup failed for user %s", user_id)
