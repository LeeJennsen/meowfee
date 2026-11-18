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

_N, _R, _P = 2**15, 8, 1
_MAXMEM = (
    64 * 1024 * 1024
)  # scrypt needs ~128·N·r bytes (32 MB here); OpenSSL's default cap is 32 MB  # scrypt cost; older, cheaper hashes are upgraded at the next sign-in


def _b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def _hash_sync(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, dklen=32, maxmem=_MAXMEM)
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
            maxmem=_MAXMEM,
        )
        return hmac.compare_digest(got, base64.b64decode(dk))
    except (ValueError, TypeError):
        return False


def needs_rehash(stored: str) -> bool:
    """True for hashes made with a lower cost than today's (upgrade them on sign-in)."""
    try:
        algo, n, r, p, *_ = stored.split("$")
        return algo != "scrypt" or (int(n), int(r), int(p)) < (_N, _R, _P)
    except ValueError:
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


# The most common passwords (and simple patterns) are refused: they're the first
# thing any attacker tries.
_COMMON_WORDS = """password password1 password123 passw0rd 12345678 123456789 1234567890 qwerty123 qwertyuiop
iloveyou iloveyou1 11111111 00000000 abc12345 abcd1234 sunshine princess football baseball welcome1
admin123 letmein1 trustno1 monkey123 dragon123 master123 superman batman123 starwars 1q2w3e4r 1qaz2wsx
zaq12wsx aa123456 a1234567 qwer1234 asdf1234 zxcvbnm1 loveyou1 sayang123 cinta123 malaysia 88888888
66666666 12341234 11223344 987654321 iloveu123 baby1234 changeme"""
COMMON = frozenset(_COMMON_WORDS.split())


def check_password_strength(password: str, username: str = "", email: str = "") -> None:
    from meowfee.core.errors import BadRequest

    low = password.lower()
    if len(password) < 8:
        raise BadRequest("Use at least 8 characters", field="password")
    if low in COMMON or len(set(low)) < 4:
        raise BadRequest(
            "That password is too easy to guess. Try a short phrase you'll remember.", field="password"
        )
    for bad in (username.lower(), email.lower().split("@")[0]):
        if bad and len(bad) >= 3 and bad in low:
            raise BadRequest("Don't use your username or email in your password", field="password")
