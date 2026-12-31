"""Access policy: everything is open to every reader, no payment surface exists,
and a public server refuses to start if visitors could spend the operator's money."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import budget as B  # noqa: E402
import entitlements as ENT  # noqa: E402
import ratelimit as RL  # noqa: E402
from main import app  # noqa: E402

client = TestClient(app)


@pytest.mark.parametrize("token", [None, "", "garbage"])
def test_every_reader_has_everything(token):
    st = ENT.entitlement_status(token)
    assert st["supporter"] is True and st["tier"] == "oracle"


def test_open_access_makes_nobody_the_operator():
    assert not ENT.is_operator(None)
    assert not ENT.is_operator("garbage")
    assert client.get("/api/admin/stats").status_code == 403


def test_no_payment_route_exists():
    words = ("stripe", "checkout", "billing", "pricing", "products", "orders",
             "entitlement", "claim")
    paths = [r.path for r in app.routes]
    assert [p for p in paths if any(w in p for w in words)] == []


def _production(monkeypatch):
    monkeypatch.setenv("AAE_ENV", "production")
    monkeypatch.setenv("AAE_CORS", "https://astra.example")
    monkeypatch.delenv("AAE_DEV_TOKEN", raising=False)
    monkeypatch.delenv("AAE_PERSONAL_MODE", raising=False)
    for k in ENT._PAID_KEYS:
        monkeypatch.delenv(k, raising=False)


def test_clean_production_boots(monkeypatch):
    _production(monkeypatch)
    ENT.assert_safe_boot()


@pytest.mark.parametrize("key", ENT._PAID_KEYS)
def test_production_refuses_a_key_visitors_could_spend(monkeypatch, key):
    _production(monkeypatch)
    monkeypatch.setenv(key, "k")
    with pytest.raises(RuntimeError, match=key):
        ENT.assert_safe_boot()


@pytest.mark.parametrize("name,value", [
    ("AAE_DEV_TOKEN", "x"), ("AAE_CORS", "*"), ("AAE_PERSONAL_MODE", "1")])
def test_production_refuses_unsafe_settings(monkeypatch, name, value):
    _production(monkeypatch)
    monkeypatch.setenv(name, value)
    with pytest.raises(RuntimeError, match=name):
        ENT.assert_safe_boot()


def test_personal_mode_is_the_operator_and_unthrottled(monkeypatch):
    monkeypatch.setenv("AAE_ENV", "development")
    monkeypatch.setenv("AAE_PERSONAL_MODE", "1")
    monkeypatch.delenv("AAE_RATE_LIMIT_ENABLED", raising=False)
    ENT.assert_safe_boot()
    assert ENT.is_operator(None)
    assert not RL.enabled()


def test_daily_cap_applies_only_when_a_key_costs_money(monkeypatch):
    for k in ENT._PAID_KEYS:
        monkeypatch.delenv(k, raising=False)
    assert B.is_exempt(None)
    monkeypatch.setenv("AAE_AI_API_KEY", "k")
    assert not B.is_exempt(None)
