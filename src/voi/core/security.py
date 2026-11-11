"""Password hashing and session tokens.

Passwords use scrypt with a per-password salt; the parameters are stored with
the hash so they can be raised later without breaking existing accounts.
Session tokens are random; only their SHA-256 is stored, so a leaked database
can't be used to sign in.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import string

from starlette.concurrency import run_in_threadpool

_N, _R, _P = 2**14, 8, 1


def _b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def _hash_sync(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, dklen=32)
    return f"scrypt${_N}${_R}${_P}${_b64(salt)}${_b64(dk)}"


def _verify_sync(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt, dk = stored.split("$")
        if algo != "scrypt":
            return False
        got = hashlib.scrypt(
            password.encode(),
            salt=base64.b64decode(salt),
            n=int(n),
            r=int(r),
            p=int(p),
            dklen=len(base64.b64decode(dk)),
        )
        return hmac.compare_digest(got, base64.b64decode(dk))
    except (ValueError, TypeError):
        return False


# scrypt is deliberately slow; keep it off the event loop.
async def hash_password(password: str) -> str:
    return await run_in_threadpool(_hash_sync, password)


async def verify_password(password: str, stored: str) -> bool:
    return await run_in_threadpool(_verify_sync, password, stored)


def new_session_token() -> tuple[str, str]:
    """Returns (token for the cookie, hash for the database)."""
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


_CODE_ALPHABET = "".join(c for c in string.ascii_uppercase + "23456789" if c not in "OI")


def invite_code() -> str:
    return "".join(secrets.choice(_CODE_ALPHABET) for _ in range(6))
