"""Everything the old Oracle plan sold stays in the app, open to a reader who
sends no token. Guards against losing a feature while its paywall is cleaned up."""

import main
from entitlements import entitlement_status

ORACLE_PLAN = {
    "/api/oracle-report", "/api/oracle-report-stream", "/api/course", "/api/course-stream",
    "/api/personal-report", "/api/personal-report-stream", "/api/learning-path",
    "/api/deck-art", "/api/deck-art-image", "/api/arcana-calendar", "/api/natal-arcana",
    "/api/tts", "/api/ai-ask-stream",
}


def test_every_oracle_feature_still_has_a_route():
    assert ORACLE_PLAN <= {r.path for r in main.app.routes}


def test_a_reader_with_no_token_has_full_access():
    status = entitlement_status(None)
    assert status["supporter"] is True
    assert status["tier"] == "oracle"


def test_no_route_takes_payment():
    words = ("checkout", "purchase", "stripe", "claim", "subscribe")
    assert not [r.path for r in main.app.routes if any(w in r.path for w in words)]
