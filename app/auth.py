"""Secure vendor authentication utilities: PBKDF2-SHA256 password hashing, session tokens & sanitization."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from typing import Any

DEFAULT_DEMO_VENDOR_PASSWORD = "Kitchen@123"
_PBKDF2_ITERATIONS = 120_000


def hash_password(password: str, salt: str | None = None) -> str:
    """Hash a plaintext password using PBKDF2-HMAC-SHA256 with a random salt."""
    salt_hex = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt_hex.encode("utf-8"),
        _PBKDF2_ITERATIONS,
    )
    return f"pbkdf2_sha256${salt_hex}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a stored PBKDF2-SHA256 hash in constant time."""
    if not stored_hash or "$" not in stored_hash:
        return False
    parts = stored_hash.split("$")
    if len(parts) != 3 or parts[0] != "pbkdf2_sha256":
        return False
    _, salt_hex, expected_hex = parts
    candidate = hash_password(password, salt=salt_hex).split("$")[2]
    return hmac.compare_digest(candidate, expected_hex)


def generate_session_token() -> str:
    """Generate a cryptographically secure URL-safe bearer/cookie session token."""
    return secrets.token_urlsafe(32)


def sanitize_vendor_doc(doc: dict[str, Any] | None) -> dict[str, Any] | None:
    """Remove MongoDB _id and password_hash before returning a vendor document over any API."""
    if doc is None:
        return None
    return {k: v for k, v in doc.items() if k not in ("_id", "password_hash")}
