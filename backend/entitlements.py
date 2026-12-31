"""
entitlements.py
===============
Access policy. Every reader gets every feature: there are no accounts, tiers,
keys or purchases. What is left here protects the operator, not a paywall:

  - assert_safe_boot() refuses a public production boot that could spend the
    operator's money (paid model keys reachable) or that is misconfigured.
  - is_operator() gates the admin surfaces.

The module name and the shape of entitlement_status() are kept so callers and
cached clients that still read `tier` keep working.

Env:
    AAE_ENV            development/dev/local/test/testing are non-production.
                       Anything unset or unrecognised is production.
    AAE_PERSONAL_MODE  the operator's private instance: no rate limits, no
                       telemetry, paid model keys allowed. Never public.
    AAE_DEV_TOKEN      operator token for the admin surfaces (non-production).
"""

from __future__ import annotations

import hmac
import os
from typing import Optional

_DEV_TOKEN = os.environ.get("AAE_DEV_TOKEN", "").strip()
_NONPROD_ENVS = {"development", "dev", "local", "test", "testing"}
_TRUTHY = {"1", "true", "yes", "on"}


def is_production() -> bool:
    """Fail closed: only a recognised non-production AAE_ENV is non-production."""
    return os.environ.get("AAE_ENV", "").strip().lower() not in _NONPROD_ENVS


def personal_mode() -> bool:
    """The operator's own private observatory. Read per call."""
    return os.environ.get("AAE_PERSONAL_MODE", "").strip().lower() in _TRUTHY


def open_access() -> bool:
    """Always true. Older cached clients read this to hide their paywalls."""
    return True


# Keys that bill the operator when a visitor uses an AI feature.
_PAID_KEYS = (
    "AAE_AI_API_KEY", "AAE_ANTHROPIC_API_KEY", "AAE_OPENAI_API_KEY",
    "ELEVENLABS_API_KEY", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN",
    "OPENAI_API_KEY", "OPENROUTER_API_KEY", "GEMINI_API_KEY",
)


def paid_keys_present() -> list[str]:
    return [k for k in _PAID_KEYS if os.environ.get(k, "").strip()]


def assert_safe_boot() -> None:
    """Refuse to start an unsafe public server. Raises RuntimeError."""
    if personal_mode():
        if is_production():
            raise RuntimeError(
                "Refusing to boot: AAE_PERSONAL_MODE is on in production. The "
                "personal build has no rate limits and must never serve the public.")
        return
    if not is_production():
        return
    present = paid_keys_present()
    if present:
        raise RuntimeError(
            "Refusing to boot: every feature is free to the public but paid model "
            "keys are reachable: " + ", ".join(present) + ". Anyone could spend "
            "them. Remove them, and use a local model or readers' own AI apps.")
    if os.environ.get("AAE_DEV_TOKEN", "").strip():
        raise RuntimeError(
            "Refusing to boot: AAE_DEV_TOKEN is set in production. It opens the "
            "admin surfaces to anyone who obtains it.")
    cors = [o.strip() for o in os.environ.get("AAE_CORS", "*").split(",") if o.strip()]
    if not cors or "*" in cors:
        raise RuntimeError(
            "Refusing to boot: AAE_CORS must pin the public origin(s) in "
            "production (comma-separated, no '*').")


PREMIUM_FEATURES = [
    "deep_reading",      # in-depth 9B / cloud synthesis
    "premium_voice",     # ElevenLabs TTS
    "daily_horoscope",
    "save_charts",
    "pdf_poster",
    "synastry",
]


def check_dev_token(token: Optional[str]) -> bool:
    """Constant-time comparison against the operator token."""
    return bool(_DEV_TOKEN) and token is not None and hmac.compare_digest(
        token.encode(), _DEV_TOKEN.encode())


def is_operator(token: Optional[str]) -> bool:
    return personal_mode() or check_dev_token(token)


def entitlement_status(token: Optional[str] = None) -> dict:
    """The same answer for everyone: everything is unlocked."""
    return {"supporter": True, "tier": "oracle", "verified": True, "exp": None,
            "premium_features": PREMIUM_FEATURES}
