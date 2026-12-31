"""
main.py
=======
FastAPI surface for the Astrological Analysis Environment.

Endpoints:
  GET  /api/health              – liveness + ephemeris + coarse AI + TTS status
  POST /api/generate-chart      – full natal chart (planets, houses, aspects, patterns)
  POST /api/transits            – transiting positions + aspects to a natal chart
  POST /api/ai-ask              – reflective interpretation (non-streaming)
  POST /api/ai-ask-stream       – same, streamed as SSE
  POST /api/suggestions         – navigational questions for the most-tenanted house
  POST /api/forecast            – upcoming stations, sky aspects, personal transits
  POST /api/natal-arcana        – deterministic natal tarot signature (no AI)
  POST /api/tarot-reading       – chart-weighted spread + optional AI enrichment
  POST /api/arcana-forecast     – daily transit card overlay (Phase 7)
  POST /api/learning-path       – deterministic archetypal learning path (Classroom)
  POST /api/arcana-calendar     – export forecast as an .ics calendar (ritual/journal)
  POST /api/oracle-report       – Fable 5 long-form report (offline fallback)
  POST /api/oracle-report-stream – the same report as SSE (beats CF's 100s cap)
  POST /api/course              – Fable-designed personal curriculum
  POST /api/course-stream       – the same curriculum as SSE (beats CF's 100s cap)
  POST /api/personal-report     – deluxe compiled edition (optional post-Oracle product)
  POST /api/personal-report-stream – the same edition as SSE (beats CF's 100s cap)
  POST /api/personal-report/claim/restore – re-mint a PAID claim whose browser copy is gone
  POST /api/deck-art            – deterministic deck-art prompts (Studio)
  POST /api/deck-art-image      – render one plate via OpenAI images
  POST /api/synastry            – two-chart inter-aspects + house grid
  POST /api/composite           – midpoint composite chart
  POST /api/davison             – Davison time/space midpoint chart
  POST /api/synastry-tarot      – relationship tarot bond
  POST /api/progressed-chart    – secondary progressions (day for a year)
  POST /api/solar-return        – solar return chart for a given year
  POST /api/eclipse-timeline    – upcoming eclipses + natal activations
  POST /api/harmonic-chart      – Nth-harmonic chart
  POST /api/midpoint-tree       – Ebertin midpoint tree (90° dial)
  POST /api/fixed-stars         – natal conjunctions to fixed stars
  GET  /api/tts/voices          – available ElevenLabs voices
  POST /api/tts                 – synthesize speech (MP3)
  POST /api/telemetry/event     – ingest a UI feature event (fire-and-forget)
  GET  /api/admin/stats         – admin summary (dev token required)
  GET  /api/admin/ai-status     – full AI provider config (dev token required)

Run:  uvicorn main:app --reload --port 8787
"""

from __future__ import annotations

import os
from typing import Optional

# Load .env BEFORE importing modules that read configuration at import time
# (ai.py / ephemeris.py capture env vars when first imported).
try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:  # dotenv is optional
    pass

import json as _json

from fastapi import FastAPI, Header, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

import asyncio
import datetime as dt
import logging
import re
import time
import uuid

import cache as CACHE
import ephemeris as E
import budget as BUDGET
import clientip as CLIENTIP
import entitlements as ENT
import logsetup as LOG
import metrics as MET
import ratelimit as RL
import telemetry as TEL
import tts as T
from ai import ai_public_status, ai_status, interpret, interpret_arcana, interpret_stream
from ai import model_for_tier as AI_MODEL_FOR_TIER
from forecast import generate_forecast
from models import (
    AIRequest,
    ChartRequest,
    ChartResponse,
    TransitRequest,
    TransitResponse,
)
import tarot as TAROT
import arcana_calendar as CAL
import course as COURSE
import deck_art as DA
import plate_art as PLATE
import oracle_report as ORACLE
import personal_report as PERSONAL
from tarot_models import (
    ArcanaCalendarRequest,
    ArcanaForecastRequest,
    ArcanaForecastResponse,
    CourseRequest,
    CourseResponse,
    DeckArtRequest,
    DeckArtResponse,
    LearningPathRequest,
    LearningPathResponse,
    NatalArcanaSignature,
    OracleReportRequest,
    OracleReportResponse,
    PersonalReportRequest,
    PersonalReportResponse,
    TarotReadingRequest,
    TarotReadingResponse,
)
from tarot_prompts import ARCANA_READING_STRUCTURE, ARCANA_SYSTEM, build_arcana_user_prompt
import synastry as SYN
from synastry import (
    CompositeChart,
    DavisonChart,
    SynastryRequest,
    SynastryResponse,
    SynastryTarotResponse,
)
import predictive as PRED
from predictive import (
    EclipseRequest,
    EclipseTimelineResponse,
    ProgressedChart,
    ProgressedRequest,
    SolarReturnChart,
    SolarReturnRequest,
)
import advanced as ADV
from advanced import (
    FixedStarRequest,
    FixedStarResponse,
    HarmonicChart,
    HarmonicRequest,
    MidpointRequest,
    MidpointTreeResponse,
)

# Refuse to boot on an insecure production configuration (fail closed):
# production + trust mode enabled, or production + default HMAC secret.
ENT.assert_safe_boot()

# Structured logging (Phase 3.2): JSON lines in production, human in dev;
# every record carries the request id. Import time is deliberate — uvicorn
# configures its logging BEFORE importing the app, so this wins.
LOG.configure()

app = FastAPI(title="Astrological Analysis Environment", version="1.0.0")

# The current API contract version. Clients should call /api/v1/*; bare
# /api/* stays served for skew tolerance (an installed PWA may run a shell
# cached long before the backend was upgraded). Bump ONLY on a breaking
# contract change — additive changes never need a new version.
API_VERSION = "v1"


class _VersionPrefixRewrite:
    """Serve every /api/* route under /api/v1/* too (pure ASGI — no
    BaseHTTPMiddleware, which would buffer the SSE stream)."""

    _PREFIX = f"/api/{API_VERSION}"

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            path = scope.get("path", "")
            if path == self._PREFIX or path.startswith(self._PREFIX + "/"):
                scope = dict(scope)
                scope["path"] = "/api" + path[len(self._PREFIX):]
                scope["raw_path"] = scope["path"].encode()
        await self.app(scope, receive, send)


class _RequestContext:
    """Bind a request id, echo it as X-Request-ID, emit the access line.

    Pure ASGI. Honors a well-formed inbound X-Request-ID (a fronting proxy
    like Cloudflare may already have one); anything else gets a fresh id.
    This middleware emits the access line itself (logger aae.access) —
    uvicorn's own is silenced in logsetup because it logs from outside the
    request's async context and can't carry the id. Ours also adds a
    duration and strips the query string (a query may carry ?entitlement=;
    tokens must never reach logs).
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        inbound = ""
        for k, v in scope.get("headers", []):
            if k == b"x-request-id":
                inbound = v.decode("latin-1")
                break
        rid = inbound if _RID_RE.fullmatch(inbound or "") else uuid.uuid4().hex[:16]
        LOG.request_id_var.set(rid)
        method = scope.get("method", "?")
        path = scope.get("path", "?")  # path only — query never logged
        t0 = time.perf_counter()
        status = {"code": 0}

        async def send_with_id(message):
            if message["type"] == "http.response.start":
                status["code"] = message.get("status", 0)
                message.setdefault("headers", [])
                message["headers"] = list(message["headers"]) + [
                    (b"x-request-id", rid.encode("latin-1"))
                ]
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        finally:
            elapsed = time.perf_counter() - t0
            code = status["code"]
            _access_log.info(
                "%s %s %s %dms", method, path, code or "-", elapsed * 1000,
                extra={"method": method, "path": path,
                       "status": code, "dur_ms": round(elapsed * 1000, 1)},
            )
            MET.observe_request(method, path, code, elapsed)


_access_log = logging.getLogger("aae.access")


_RID_RE = re.compile(r"^[A-Za-z0-9._-]{4,64}$")

# Outermost (added last, below) so the id is bound before anything logs.
app.add_middleware(_VersionPrefixRewrite)

# Vite dev server + any local origin during development.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.environ.get("AAE_CORS", "*").split(",") if o.strip()],
    # Token auth uses localStorage (not cookies), so credentialed CORS is
    # unnecessary — and the wildcard origin above is invalid when paired with it.
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Added last = outermost: the request id must exist before anything logs.
app.add_middleware(_RequestContext)

_log = logging.getLogger("aae")


def _client_error(label: str, exc: Exception, status: int = 400) -> HTTPException:
    """Log the full exception server-side; hand the client only a generic label
    (raw exception text can leak paths/config/internals — issue #54 §3.4)."""
    _log.exception("%s: %s", label, exc)
    return HTTPException(status_code=status, detail=label)


@app.middleware("http")
async def _security_headers(request, call_next):
    """Set defensive response headers on every response. The API serves JSON/audio
    (never HTML), so a locked-down CSP is safe; HSTS is a no-op over plain HTTP."""
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Content-Security-Policy",
                            "default-src 'none'; frame-ancestors 'none'")
    resp.headers.setdefault("Referrer-Policy", "no-referrer")
    resp.headers.setdefault("Strict-Transport-Security",
                            "max-age=63072000; includeSubDomains")
    return resp


def _spawn(coro) -> None:
    """Fire-and-forget a background coroutine (telemetry) WITHOUT silently
    swallowing its exception — an unretrieved task exception is logged, not lost."""
    task = asyncio.create_task(coro)

    def _done(t: "asyncio.Task") -> None:
        if not t.cancelled() and t.exception() is not None:
            _log.warning("background task failed: %r", t.exception())

    task.add_done_callback(_done)


@app.get("/")
async def root():
    """Friendly pointer for anyone who opens the API port in a browser."""
    return {
        "service": "Astra — Celestial Observatory API",
        "api_version": API_VERSION,
        "app": "http://127.0.0.1:5173",
        "docs": "/docs",
        "health": f"/api/{API_VERSION}/health",
    }


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "api_version": API_VERSION,
        "personal_mode": ENT.personal_mode(),
        "open_access": ENT.open_access(),
        # Reports which Swiss data files are actually READABLE, not merely that
        # a directory exists — the old check called a folder containing only
        # asteroids "swiss-files" while every planet came from Moshier. Still a
        # string in the same key, so existing probes keep working; `mode` is now
        # capable of saying "swiss-partial", which is what this deployment is.
        "ephemeris": E.ephemeris_status()["mode"],
        "ephemeris_detail": E.ephemeris_status(),
        # Public, unauthenticated: coarse AI availability only. The key
        # fingerprint, model names and provider URLs are operator-only, at
        # /api/admin/ai-status. ai_status probes local providers (up to ~1.5s
        # each on a cache miss) — keep it off the event loop.
        "ai": await asyncio.to_thread(ai_public_status),
        "tts": T.tts_status(),
    }


@app.post("/api/generate-chart", response_model=ChartResponse)
async def generate_chart(req: ChartRequest, entitlement: Optional[str] = None):
    try:
        # Swiss computation off the event loop — a synchronous calculate_chart
        # here serializes every concurrent request (issue #54 §3.2).
        result = await asyncio.to_thread(E.calculate_chart, req)
        tier = ENT.entitlement_status(entitlement).get("tier", "free")
        _spawn(TEL.log_chart(req.model_dump(), tier=tier))
        return result
    except Exception as exc:  # surface a clean error to the client
        raise _client_error("chart calculation failed", exc)


def _compute_transits(req: TransitRequest) -> TransitResponse:
    jd = E.julian_day_from_iso(req.transit_iso)
    natal = E.calculate_chart(req.natal)
    transiting = E.calculate_transiting_planets(jd, req.natal)
    cross = E.aspects_between(natal.planets, transiting)
    return TransitResponse(
        transiting=transiting, aspects_to_natal=cross, transit_iso=req.transit_iso
    )


@app.post("/api/transits", response_model=TransitResponse)
async def transits(req: TransitRequest):
    try:
        return await asyncio.to_thread(_compute_transits, req)
    except Exception as exc:
        raise _client_error("transit calculation failed", exc)


def _offline_reason(chose_offline: bool, within_budget: bool, note: object) -> str:
    """Why this reading came from the deterministic engine rather than a model.

    Shared by the streamed and non-streamed ask paths so the two can never drift
    into telling a reader different stories about the same event.

    `note` is set only by ai.py's exception path, which is what separates a
    provider that broke from one that was never configured.
    """
    if chose_offline:
        return "chosen"
    if not within_budget:
        return "capped"
    return "degraded" if note else "unconfigured"


@app.post("/api/ai-ask")
async def ai_ask(req: AIRequest, request: Request):
    RL.check(request, "ai", req.entitlement)
    tier = ENT.entitlement_status(req.entitlement).get("tier", "free")
    # 4.4 cost control. This path was NOT gated until now, so the global cap did
    # not actually cap the cheapest and highest-volume caller — which is the one
    # PRICING_MODEL §6 calls the only real leak, since a free reading earns
    # nothing against it. `budget.py` already knew the "ask" kind; nothing here
    # ever asked it.
    ip = CLIENTIP.client_ip(request)
    within_budget, _cap = BUDGET.allow_call(
        req.entitlement, "ask", ip, model=AI_MODEL_FOR_TIER(tier))
    # Two very different roads to the same engine, kept apart end to end so the
    # reader can be told which one they are on.
    chose_offline = bool(req.prefer_offline)
    allow_ai = within_budget and not chose_offline
    result = await interpret(
        query=req.query,
        chart=req.chart.model_dump(),
        lens=req.lens,
        selected_type=req.selected_type,
        selected_id=req.selected_id,
        depth=req.depth,
        tier=tier,
        allow_ai=allow_ai,
        # FREE-1: the allowance only ever applies to the free tier. Anding it
        # here rather than trusting the flag means a paid tier can never be
        # talked into a different model by a crafted request body.
        free_premium=bool(req.free_premium) and tier == "free",
    )
    _spawn(TEL.log_ai(
        tier=tier, lens=req.lens, depth=req.depth, query=req.query,
        provider=result.get("provider", ""), model=result.get("model", ""),
        response_len=len(result.get("interpretation", "")),
        source=result.get("source", "llm"),
        sel_type=req.selected_type, sel_id=req.selected_id,
    ))
    if result.get("source") == "llm":
        MET.observe_ai_call("ask", len(result.get("interpretation", "")))
        BUDGET.record(req.entitlement, "ask", len(result.get("interpretation", "")), ip,
                      model=result.get("model"))
    else:
        # WHY this reaches the client. An offline reading is a good product when
        # it was asked for and a broken promise when it was not, and the two were
        # indistinguishable on the wire: a subscriber past the daily cap simply
        # started receiving a different engine, silently, with nothing in the
        # response saying so. `note` alone could not carry it — it is set only by
        # ai.py's exception path, so it separates "the provider broke" from
        # "there is no provider" and says nothing about the other two cases.
        reason = _offline_reason(chose_offline, within_budget, result.get("note"))
        result["offline_reason"] = reason
        MET.observe_ai_fallback("ask", reason)
    return result


class TTSRequest(BaseModel):
    text: str
    voice_id: Optional[str] = None
    entitlement: Optional[str] = None  # supporter token (premium voice is gated)


@app.get("/api/tts/voices")
async def tts_voices():
    """Available ElevenLabs voices (empty list when TTS is not configured)."""
    try:
        return {"available": T.tts_status()["available"], "voices": await T.list_voices()}
    except Exception as exc:
        raise _client_error("voice list failed", exc, status=502)


@app.post("/api/tts")
async def tts(req: TTSRequest):
    """Synthesize speech; returns audio/mpeg. 503 if TTS is not configured.

    The MP3 is STREAMED, one ElevenLabs chunk at a time. A long reading is
    several sequential upstream calls, and buffering them all meant the origin
    was silent for their sum — observed live at 113s, past Cloudflare's 100s
    cap, so the reader paid for audio and received a 524. Bytes in flight reset
    that clock. The first chunk is awaited BEFORE the response begins so a bad
    voice id is still a 400 and an upstream failure is still a 502.
    """
    if not T.tts_status()["available"]:
        raise HTTPException(status_code=503, detail="ElevenLabs TTS not configured")
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="empty text")
    stream = T.synthesize_stream(req.text, req.voice_id)
    try:
        first = await anext(stream)
    except ValueError:
        raise HTTPException(status_code=400, detail="invalid voice id")
    except Exception as exc:
        raise _client_error("tts failed", exc, status=502)

    async def gen():
        yield first
        try:
            async for part in stream:
                yield part
        except Exception:
            # Status and first bytes are already sent; nothing left to raise
            # to. The chunks are sentence-aligned, so the reader keeps a
            # playable prefix that ends on a finished sentence.
            _log.exception("tts failed mid-stream; reader keeps the prefix")
            return
        # Metering mirrors the buffered path's placement: only a fully
        # delivered synthesis counts as an AI call.
        MET.observe_ai_call("tts", len(req.text))

    return StreamingResponse(
        gen(), media_type="audio/mpeg",
        # X-Accel-Buffering: no — nginx must not hold segments back, or the
        # proxy reintroduces exactly the silence this stream exists to remove.
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


@app.post("/api/ai-ask-stream")
async def ai_ask_stream(req: AIRequest, request: Request):
    """Server-Sent Events stream of Astra's reflection as it is generated."""

    RL.check(request, "ai", req.entitlement)

    tier = ENT.entitlement_status(req.entitlement).get("tier", "free")
    # Same 4.4 gate as the non-streamed path — resolved out here because the
    # Request object must not be touched from inside the generator, which runs
    # after the handler has returned.
    ip = CLIENTIP.client_ip(request)
    within_budget, _cap = BUDGET.allow_call(
        req.entitlement, "ask", ip, model=AI_MODEL_FOR_TIER(tier))
    chose_offline = bool(req.prefer_offline)
    allow_ai = within_budget and not chose_offline

    async def gen():
        final: dict = {}
        char_count = 0
        try:
            async for event, payload in interpret_stream(
                query=req.query, chart=req.chart.model_dump(), lens=req.lens,
                selected_type=req.selected_type, selected_id=req.selected_id,
                depth=req.depth, tier=tier, allow_ai=allow_ai,
            ):
                if event == "chunk":
                    char_count += len(payload)
                elif event == "done":
                    if payload.get("source") != "llm":
                        # Attach BEFORE the yield — this is the only frame the
                        # client sees, so a reason added afterwards reaches nobody.
                        payload = {**payload, "offline_reason": _offline_reason(
                            chose_offline, within_budget, payload.get("note"))}
                    final = payload
                yield f"event: {event}\ndata: {_json.dumps(payload)}\n\n"
        except Exception:  # last-resort guard
            # Full detail stays server-side; clients get a generic line
            # (same posture as _client_error — no internals in responses).
            _log.exception("ai-ask-stream failed mid-stream")
            yield ("event: error\ndata: "
                   f"{_json.dumps('the reflection faltered — try again')}\n\n")
        _spawn(TEL.log_ai(
            tier=tier, lens=req.lens, depth=req.depth, query=req.query,
            provider=final.get("provider", ""), model=final.get("model", ""),
            response_len=char_count, source=final.get("source", "llm"),
            sel_type=req.selected_type, sel_id=req.selected_id,
        ))
        if final.get("source") == "llm":
            MET.observe_ai_call("ask", char_count)
            BUDGET.record(req.entitlement, "ask", char_count, ip,
                          model=final.get("model"))
        else:
            MET.observe_ai_fallback("ask", _offline_reason(
                chose_offline, within_budget, final.get("note")))

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# --------------------------------------------------------------------------- #
# Telemetry — frontend events + admin dashboard
# --------------------------------------------------------------------------- #
# Operator surfaces are gated via ENT.is_operator: the dev token
# (constant-time compare) — or every request when the instance runs in
# personal mode (Edition P).


class FeatureEvent(BaseModel):
    name: str
    props: Optional[dict] = None
    session_id: Optional[str] = None


@app.post("/api/telemetry/event", status_code=204)
async def telemetry_event(ev: FeatureEvent):
    """Accept a UI event from the frontend — fire-and-forget, never blocks."""
    _spawn(TEL.log_feature(ev.name, ev.props, ev.session_id))


@app.get("/api/admin/stats")
async def admin_stats(x_aae_token: Optional[str] = Header(None)):
    """Admin summary. Token via X-AAE-Token header ONLY — the query-param form
    was removed in the session 42 security pass (it leaked into access logs)."""
    if not ENT.is_operator(x_aae_token):
        raise HTTPException(status_code=403, detail="forbidden")
    summary = await asyncio.to_thread(TEL.summary)
    summary["caches"] = CACHE.all_stats()  # Phase 3.4 hit-rate visibility
    summary["budget"] = BUDGET.snapshot()  # Phase 4.4 AI spend visibility
    # Degraded-service visibility. `budget` above answers "what did I spend";
    # this answers "how many people got the lesser product because I couldn't
    # spend it" — the question a flat spend figure cannot distinguish from
    # nobody having shown up.
    summary["ai_fallbacks"] = MET.ai_fallback_snapshot()
    return summary


@app.get("/api/admin/ai-status")
async def admin_ai_status(x_aae_token: Optional[str] = Header(None)):
    """Full AI provider report (key fingerprint, per-tier models, local
    provider URLs) — what /api/health used to expose publicly. Operator only."""
    if not ENT.is_operator(x_aae_token):
        raise HTTPException(status_code=403, detail="forbidden")
    return await asyncio.to_thread(ai_status)


@app.get("/metrics")
async def metrics(x_aae_token: Optional[str] = Header(None)):
    """Prometheus scrape (Phase 3.3). Operator-gated, and deliberately NOT
    under /api/* — nginx only proxies /api/*, so the public edge can never
    reach this. A scraper on the compose network hits backend:8787 directly
    with the token in X-AAE-Token."""
    if not ENT.is_operator(x_aae_token):
        raise HTTPException(status_code=403, detail="forbidden")
    return Response(content=MET.render(),
                    media_type="text/plain; version=0.0.4; charset=utf-8")


# --------------------------------------------------------------------------- #
# Forecast
# --------------------------------------------------------------------------- #

_NATAL_EXCLUDE = {"Descendant", "Imum Coeli", "South Node", "Part of Fortune",
                  "Vertex", "Lilith"}


def _tropical_natal_map(planets, meta) -> dict[str, float]:
    """
    Natal longitudes for the forecast scanner, in the TROPICAL frame — the
    scanner's transiting positions are tropical, so feeding it a sidereal
    chart's longitudes would sit every aspect an ayanamsha (~24°) off. The
    frame offset is recovered from the chart itself: tropical Sun at the
    chart's Julian Day minus the chart's Sun longitude (0 for tropical charts).
    """
    shift = 0.0
    if meta.get("zodiac") == "sidereal":
        sun = next((p for p in planets if p.id == "Sun"), None)
        jd_s = meta.get("julian_day")
        if sun is not None and jd_s:
            shift = (E.tropical_longitude(float(jd_s), "Sun") - sun.longitude) % 360.0
    return {p.id: (p.longitude + shift) % 360.0
            for p in planets if p.id not in _NATAL_EXCLUDE}


class ForecastRequest(BaseModel):
    natal: ChartRequest
    days: int = 90
    include_natal: bool = True
    include_transit_transit: bool = True
    min_sig: str = "medium"   # "high" | "medium" | "low"


@app.post("/api/forecast")
async def get_forecast(req: ForecastRequest):
    """
    Return upcoming astrological events (stations, sky aspects, transits to
    natal chart) over the next `days` days (max 180).
    """
    try:
        days = min(max(req.days, 7), 180)
        chart = E.calculate_chart(req.natal)

        natal_positions: dict[str, float] = {}
        if req.include_natal:
            natal_positions = _tropical_natal_map(chart.planets, chart.meta)

        start = dt.date.today()
        events = await asyncio.to_thread(
            generate_forecast,
            natal_positions if req.include_natal else {},
            start,
            days,
            req.min_sig,
        )
        return {
            "events": events,
            "start": start.isoformat(),
            "days": days,
            "natal_count": len(natal_positions),
        }
    except Exception as exc:
        raise _client_error("forecast failed", exc)


# --------------------------------------------------------------------------- #
# Astra Arcana — natal tarot (symbolic mirror, never deterministic prediction)
# --------------------------------------------------------------------------- #


@app.post("/api/natal-arcana", response_model=NatalArcanaSignature)
async def natal_arcana(req: ChartResponse):
    """Deterministic natal arcana signature. No AI, works fully offline."""
    try:
        return TAROT.build_natal_arcana_signature(req)
    except Exception as exc:
        raise _client_error("natal arcana failed", exc)


@app.post("/api/tarot-reading", response_model=TarotReadingResponse)
async def tarot_reading(req: TarotReadingRequest, request: Request):
    """
    Chart-weighted, deterministic tarot reading. The core (signature, draw,
    static meanings/lessons/activities) is AI-free and offline. When
    `include_ai` is set, an enriched interpretation is layered on for paid tiers,
    falling back silently to the deterministic prose on any failure.
    """
    if req.include_ai:
        # Only the AI-enriched path costs money — the deterministic draw stays
        # unthrottled (offline-first invariant: free reflection is never gated).
        RL.check(request, "ai", req.entitlement)
    try:
        reading = TAROT.build_reading_core(req)
    except Exception as exc:
        raise _client_error("tarot reading failed", exc)

    tier = ENT.entitlement_status(req.entitlement).get("tier", "free")
    if req.include_ai and tier in ("supporter", "oracle"):
        sig = reading.signature
        drawn = [{
            "position": c.position, "name": c.card.name,
            "orientation": "reversed" if c.reversed else "upright",
            "natal_link": c.natal_link or "",
        } for c in reading.cards]
        user = build_arcana_user_prompt(
            question=req.question, spread=req.spread,
            dominant_element=sig.dominant_element, dominant_modality=sig.dominant_modality,
            themes=sig.themes, shadows=sig.shadows,
            signature_lines=[l.note for l in sig.links], drawn=drawn,
            source_lens=TAROT.source_meta(req.source)["lens"],
            tier=tier,
            # Grounding material the natal signature does not carry. Prompt-only:
            # see the note above tarot.UNSIGNED_BODIES for why it must stay that way.
            aspect_lines=TAROT.aspect_prompt_lines(req.chart),
            further_points=TAROT.unsigned_body_lines(req.chart),
        )
        t_ip = CLIENTIP.client_ip(request)
        t_allow, _t_cap = BUDGET.allow_call(req.entitlement, "tarot", t_ip)
        ai = await interpret_arcana(
            ARCANA_SYSTEM + ARCANA_READING_STRUCTURE, user, tier=tier,
            allow_ai=t_allow, card_count=len(reading.cards),
        )
        if ai.get("source") == "llm" and ai.get("text"):
            reading.interpretation = ai["text"]
            reading.ai_source = "llm"
            MET.observe_ai_call("tarot", len(reading.interpretation))
            BUDGET.record(req.entitlement, "tarot", len(reading.interpretation), t_ip)
        else:
            reading.ai_source = "offline"
            if not t_allow:
                MET.observe_ai_fallback("tarot", "capped")
            else:
                MET.observe_ai_fallback(
                    "tarot", "degraded" if ai.get("note") else "unconfigured")
        _spawn(TEL.log_ai(
            tier=tier, lens="arcana", depth="deep", query=req.question,
            provider=str(ai.get("provider", "")), model=str(ai.get("model", "")),
            response_len=len(reading.interpretation), source=reading.ai_source or "offline",
            sel_type="spread", sel_id=req.spread,
        ))
    return reading


@app.post("/api/arcana-forecast", response_model=ArcanaForecastResponse)
async def arcana_forecast(req: ArcanaForecastRequest):
    """Daily transit card overlay — a thin tarot layer over the forecast engine."""
    try:
        days = min(max(req.days, 1), 30)
        natal_positions = _tropical_natal_map(req.chart.planets, req.chart.meta)
        # The querent's local day is the unit of meaning — resolve from an explicit
        # start_date or an IANA timezone, not the server clock.
        start = TAROT.resolve_local_date(req.start_date, req.timezone)
        events = await asyncio.to_thread(
            generate_forecast, natal_positions, start, days, req.min_sig
        )
        signature = TAROT.build_natal_arcana_signature(req.chart)
        cards = TAROT.daily_arcana_from_events(
            events, start.isoformat(), days, signature
        )
        return {"start": start.isoformat(), "days": days, "cards": cards}
    except Exception as exc:
        raise _client_error("arcana forecast failed", exc)


@app.post("/api/learning-path", response_model=LearningPathResponse)
async def learning_path(req: LearningPathRequest):
    """A deterministic archetypal learning path (Classroom) from chart + source."""
    try:
        return TAROT.build_learning_path(req)
    except Exception as exc:
        raise _client_error("learning path failed", exc)


@app.post("/api/oracle-report", response_model=OracleReportResponse)
async def oracle_report(req: OracleReportRequest, request: Request):
    """The paid Oracle Report — Fable 5 enriched synthesis over the deterministic
    substrate. ORACLE TIER ONLY (the reading fee): fails closed with 402 before
    any work — no substrate is built and the AI layer is never attempted for
    lower tiers. Falls back to a deterministic offline report (honest ai_source)
    if the AI layer is unavailable or the model chain refuses.
    """
    RL.check(request, "oracle", req.entitlement)   # cost cap before any work
    tier = ENT.entitlement_status(req.entitlement).get("tier", "free")
    ip = CLIENTIP.client_ip(request)
    allow_ai, _cap = BUDGET.allow_call(req.entitlement, "oracle", ip)  # 4.4 cost control
    try:
        result = await ORACLE.generate_oracle_report(req, allow_ai=allow_ai)
    except Exception as exc:
        raise _client_error("oracle report failed", exc)
    _spawn(TEL.log_ai(
        tier=tier, lens="oracle_report", depth="report", query=req.question,
        provider="anthropic" if result.ai_source == "llm" else "offline",
        model=str(result.model or ""), response_len=len(result.report),
        source=result.ai_source, sel_type="spread", sel_id=req.spread,
    ))
    if result.ai_source == "llm":
        MET.observe_ai_call("oracle", len(result.report))
        BUDGET.record(req.entitlement, "oracle", len(result.report), ip)
    elif not allow_ai:
        # The spend guard did this on purpose. Separated from `degraded` so a
        # tight cap doing its job never reads as an outage.
        MET.observe_ai_fallback("oracle", "capped")
    else:
        MET.observe_ai_fallback(
            "oracle", "degraded" if ORACLE.ai_configured() else "unconfigured")
    return result


def _sse_report(events, label: str, on_done) -> StreamingResponse:
    """Frame a ("chunk", str) / ("done", model) generator as Server-Sent Events.

    `on_done(result)` runs the endpoint's accounting ONLY on a clean finish, so
    a severed stream is never billed as a delivered report — the contract
    /api/course-stream established. The headers are the ones that matter:
    X-Accel-Buffering: no stops nginx from holding the chunks back, which would
    reintroduce exactly the silence Cloudflare 524s on.
    """
    async def gen():
        result = None
        try:
            async for event, payload in events:
                if event == "done":
                    result = payload
                    yield (f"event: done\ndata: "
                           f"{_json.dumps(payload.model_dump())}\n\n")
                else:
                    yield f"event: chunk\ndata: {_json.dumps(payload)}\n\n"
        except Exception:
            _log.exception("%s stream failed mid-stream", label)
            yield ("event: error\ndata: "
                   f"{_json.dumps(f'the {label} faltered — try again')}\n\n")
            return
        if result is not None:
            on_done(result)

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/oracle-report-stream")
async def oracle_report_stream(req: OracleReportRequest, request: Request):
    """The Oracle Report, streamed as Server-Sent Events.

    Same gating and accounting as /api/oracle-report. A 16k-token Fable report
    at high effort can outlast Cloudflare's 100-second origin limit, and a
    buffered response then reaches the reader as a 524 after the reading was
    generated and billed. The buffered route stays for API clients and as the
    frontend's fallback.
    """
    RL.check(request, "oracle", req.entitlement)   # cost cap before any work
    tier = ENT.entitlement_status(req.entitlement).get("tier", "free")
    ip = CLIENTIP.client_ip(request)   # resolved here: never touch Request in the generator
    allow_ai, _cap = BUDGET.allow_call(req.entitlement, "oracle", ip)

    def _account(result) -> None:
        _spawn(TEL.log_ai(
            tier=tier, lens="oracle_report", depth="report", query=req.question,
            provider="anthropic" if result.ai_source == "llm" else "offline",
            model=str(result.model or ""), response_len=len(result.report),
            source=result.ai_source, sel_type="spread", sel_id=req.spread,
        ))
        if result.ai_source == "llm":
            MET.observe_ai_call("oracle", len(result.report))
            BUDGET.record(req.entitlement, "oracle", len(result.report), ip)
        elif not allow_ai:
            MET.observe_ai_fallback("oracle", "capped")
        else:
            MET.observe_ai_fallback(
                "oracle", "degraded" if ORACLE.ai_configured() else "unconfigured")

    return _sse_report(ORACLE.generate_oracle_report_stream(req, allow_ai=allow_ai),
                       "oracle report", _account)


@app.post("/api/course", response_model=CourseResponse)
async def course(req: CourseRequest, request: Request):
    """The Course — a Fable-designed personal curriculum over the chart's
    learning path (anchor → growth edge). ORACLE TIER ONLY, same posture as
    the Oracle Report: 402 before any work, deterministic offline curriculum
    with honest ai_source when the AI layer is unavailable or refuses.
    """
    RL.check(request, "oracle", req.entitlement)   # cost cap before any work
    tier = ENT.entitlement_status(req.entitlement).get("tier", "free")
    ip = CLIENTIP.client_ip(request)
    allow_ai, _cap = BUDGET.allow_call(req.entitlement, "course", ip)  # 4.4 cost control
    try:
        result = await COURSE.generate_course(req, allow_ai=allow_ai)
    except Exception as exc:
        raise _client_error("course failed", exc)
    _spawn(TEL.log_ai(
        tier=tier, lens="course", depth="report", query=req.focus,
        provider="anthropic" if result.ai_source == "llm" else "offline",
        model=str(result.model or ""), response_len=len(result.course),
        source=result.ai_source, sel_type="path", sel_id=result.anchor,
    ))
    if result.ai_source == "llm":
        MET.observe_ai_call("course", len(result.course))
        BUDGET.record(req.entitlement, "course", len(result.course), ip)
    elif not allow_ai:
        MET.observe_ai_fallback("course", "capped")
    else:
        MET.observe_ai_fallback(
            "course", "degraded" if ORACLE.ai_configured() else "unconfigured")
    return result


@app.post("/api/course-stream")
async def course_stream(req: CourseRequest, request: Request):
    """The Course, streamed as Server-Sent Events.

    Same gating and accounting as /api/course; the only difference is that the
    curriculum reaches the reader as it is written. That is not a nicety: a
    course takes ~125s to compose and Cloudflare returns 524 to the browser if
    an origin has not produced a complete response in 100. The non-streamed
    route stays for API clients and as the frontend's fallback.
    """
    RL.check(request, "oracle", req.entitlement)   # cost cap before any work
    tier = ENT.entitlement_status(req.entitlement).get("tier", "free")
    # Resolved out here: the Request must not be touched from inside the
    # generator, which runs after the handler has returned (see ai_ask_stream).
    ip = CLIENTIP.client_ip(request)
    allow_ai, _cap = BUDGET.allow_call(req.entitlement, "course", ip)

    async def gen():
        result = None
        try:
            async for event, payload in COURSE.generate_course_stream(
                req, allow_ai=allow_ai
            ):
                if event == "done":
                    result = payload
                    yield (f"event: done\ndata: "
                           f"{_json.dumps(payload.model_dump())}\n\n")
                else:
                    yield f"event: chunk\ndata: {_json.dumps(payload)}\n\n"
        except Exception:
            _log.exception("course-stream failed mid-stream")
            yield ("event: error\ndata: "
                   f"{_json.dumps('the course faltered — try again')}\n\n")
            return
        # Accounting mirrors /api/course exactly; it runs only on a clean finish
        # so a severed stream is not billed as a delivered course.
        if result is None:
            return
        _spawn(TEL.log_ai(
            tier=tier, lens="course", depth="report", query=req.focus,
            provider="anthropic" if result.ai_source == "llm" else "offline",
            model=str(result.model or ""), response_len=len(result.course),
            source=result.ai_source, sel_type="path", sel_id=result.anchor,
        ))
        if result.ai_source == "llm":
            MET.observe_ai_call("course", len(result.course))
            BUDGET.record(req.entitlement, "course", len(result.course), ip)
        elif not allow_ai:
            MET.observe_ai_fallback("course", "capped")
        else:
            MET.observe_ai_fallback(
                "course", "degraded" if ORACLE.ai_configured() else "unconfigured")

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        # X-Accel-Buffering: no keeps nginx from holding the chunks back — with
        # buffering on, the proxy would reintroduce exactly the silence this
        # endpoint exists to remove.
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/personal-report", response_model=PersonalReportResponse)
async def personal_report(req: PersonalReportRequest, request: Request):
    """The Astra Arcana Personal Report — deluxe compiled edition, an OPTIONAL
    post-Oracle product. Gated three times, fail closed: (1) oracle tier only
    (402); (2) PDF-2 — the edition is a SEPARATE purchase, so a report token
    minted after a card purchase and bound to this exact session
    seed is required (402; dev/admin token exempt); (3) the referenced Oracle
    session must be genuine — its seed is re-derived from (chart, spread,
    question, date, source) and a mismatch is rejected (409). Falls back to a
    deterministic compiled edition with honest provenance when the AI layer is
    unavailable.
    """
    RL.check(request, "oracle", req.entitlement)   # cost cap before any work
    tier = ENT.entitlement_status(req.entitlement).get("tier", "free")
    ip = CLIENTIP.client_ip(request)
    allow_ai, _cap = BUDGET.allow_call(req.entitlement, "deluxe", ip)  # 4.4 cost control
    try:
        result = await PERSONAL.generate_personal_report(req, allow_ai=allow_ai)
    except ValueError as exc:
        # Post-Oracle gate: fabricated/foreign session reference.
        raise HTTPException(status_code=409, detail=str(exc))
    except Exception as exc:
        raise _client_error("personal report failed", exc)
    _spawn(TEL.log_ai(
        tier=tier, lens="personal_report", depth="report", query=req.oracle.question,
        provider="anthropic" if result.ai_source == "llm" else "offline",
        model=str(result.model or ""), response_len=len(result.report_markdown),
        source=result.ai_source, sel_type="spread", sel_id=req.oracle.spread,
    ))
    if result.ai_source == "llm":
        MET.observe_ai_call("deluxe", len(result.report_markdown))
        BUDGET.record(req.entitlement, "deluxe", len(result.report_markdown), ip)
    elif not allow_ai:
        MET.observe_ai_fallback("deluxe", "capped")
    else:
        MET.observe_ai_fallback(
            "deluxe", "degraded" if ORACLE.ai_configured() else "unconfigured")
    return result


@app.post("/api/personal-report-stream")
async def personal_report_stream(req: PersonalReportRequest, request: Request):
    """The deluxe Personal Report, streamed as Server-Sent Events.

    Same three gates, same order, same status codes as /api/personal-report —
    oracle tier (402), a purchase claim bound to this seed (402), a genuine
    Oracle session (409) — all decided BEFORE the stream opens, so a refusal is
    an HTTP status the client can branch on rather than a mid-stream frame.

    Why it exists: this is the $5.50 product and the longest generation the
    observatory makes (32k tokens, high effort). Buffered, it outlasted
    Cloudflare's 100-second origin limit — the customer paid, pressed Compile,
    and got a 524 while the server finished and billed a report nobody saw.
    """
    RL.check(request, "oracle", req.entitlement)   # cost cap before any work
    tier = ENT.entitlement_status(req.entitlement).get("tier", "free")
    try:
        PERSONAL.verify_oracle_session(req)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    ip = CLIENTIP.client_ip(request)
    allow_ai, _cap = BUDGET.allow_call(req.entitlement, "deluxe", ip)

    def _account(result) -> None:
        _spawn(TEL.log_ai(
            tier=tier, lens="personal_report", depth="report", query=req.oracle.question,
            provider="anthropic" if result.ai_source == "llm" else "offline",
            model=str(result.model or ""), response_len=len(result.report_markdown),
            source=result.ai_source, sel_type="spread", sel_id=req.oracle.spread,
        ))
        if result.ai_source == "llm":
            MET.observe_ai_call("deluxe", len(result.report_markdown))
            BUDGET.record(req.entitlement, "deluxe", len(result.report_markdown), ip)
        elif not allow_ai:
            MET.observe_ai_fallback("deluxe", "capped")
        else:
            MET.observe_ai_fallback(
                "deluxe", "degraded" if ORACLE.ai_configured() else "unconfigured")

    return _sse_report(PERSONAL.generate_personal_report_stream(req, allow_ai=allow_ai),
                       "deluxe edition", _account)


@app.post("/api/deck-art", response_model=DeckArtResponse)
async def deck_art(req: DeckArtRequest):
    """Deck-Art Prompt Studio — deterministic image PROMPTS (no image generation).

    One card when `card_id` is set, else the soul deck (every natal-signature
    trump). Stable per (chart, card, source system); lineage shapes the imagery.
    """
    try:
        return DA.build_deck_art(req)
    except ValueError as exc:
        # Controlled validation message (e.g. unknown card id) — safe to show.
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise _client_error("deck art failed", exc)


@app.post("/api/deck-art-image", response_model=PLATE.PlateResponse)
async def deck_art_image(req: PLATE.PlateRequest, request: Request):
    """Render ONE deck-art plate (NEXT_ARC P3) — the Studio's deterministic
    brief painted through the OpenAI Images API. ORACLE TIER ONLY (each plate
    is real money); 503 when the image layer is unconfigured — the prompts
    themselves stay free and offline.
    """
    RL.check(request, "oracle", req.entitlement)   # cost cap before any work
    tier = ENT.entitlement_status(req.entitlement).get("tier", "free")
    if not PLATE.plates_available():
        raise HTTPException(
            status_code=503,
            detail="image layer not configured — set AAE_OPENAI_API_KEY; the "
                   "deterministic prompts in the Studio work without it",
        )
    # 4.4 cost control: images have no offline compiler, so an over-budget
    # plate is refused (429) rather than degraded — the prompt stays free.
    ip = CLIENTIP.client_ip(request)
    allow_ai, why = BUDGET.allow_call(req.entitlement, "plate", ip)
    if not allow_ai:
        raise HTTPException(
            status_code=429,
            detail=("today's image budget is reached — the deterministic "
                    "prompt in the Studio still renders your brief for free"
                    if why == "user" else
                    "the observatory's daily image budget is reached; try "
                    "again tomorrow — the free prompt is available now"),
            headers={"Retry-After": "3600"},
        )
    try:
        result = await PLATE.render_plate(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise _client_error("plate render failed", exc)
    _spawn(TEL.log_ai(
        tier=tier, lens="deck_art_image", depth="image", query=req.card_id,
        provider="openai", model=result.model, response_len=len(result.image_b64),
        source="llm", sel_type="card", sel_id=req.card_id,
    ))
    # An image call is a flat cost — count the call, leave chars 0 (the
    # base64 payload isn't a text-spend proxy).
    MET.observe_ai_call("plate", 0)
    BUDGET.record(req.entitlement, "plate", 0, ip)
    return result


@app.post("/api/arcana-calendar")
async def arcana_calendar(req: ArcanaCalendarRequest):
    """Export the arcana forecast as an .ics calendar (one ritual/journal per day).

    Event dates are the querent's local dates (start_date / timezone, Phase 1.4).
    """
    try:
        days = min(max(req.days, 1), 30)
        natal_positions = _tropical_natal_map(req.chart.planets, req.chart.meta)
        start = TAROT.resolve_local_date(req.start_date, req.timezone)
        events = await asyncio.to_thread(
            generate_forecast, natal_positions, start, days, req.min_sig
        )
        signature = TAROT.build_natal_arcana_signature(req.chart)
        cards = TAROT.daily_arcana_from_events(events, start.isoformat(), days, signature)
        ics = CAL.build_ics(cards, kind=req.kind, calendar_name="Astra Arcana")
    except Exception as exc:
        raise _client_error("arcana calendar failed", exc)
    filename = f"astra-arcana-{start.isoformat()}.ics"
    return Response(
        content=ics,
        media_type="text/calendar; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


# --------------------------------------------------------------------------- #
# Relationship astrology — synastry / composite / Davison (symbolic, not fate)
# --------------------------------------------------------------------------- #


@app.post("/api/synastry", response_model=SynastryResponse)
async def synastry(req: SynastryRequest):
    """Two natal charts: inter-aspects + house-overlay grid."""
    try:
        return await asyncio.to_thread(SYN.compute_synastry, req)
    except Exception as exc:
        raise _client_error("synastry failed", exc)


@app.post("/api/composite", response_model=CompositeChart)
async def composite(req: SynastryRequest):
    """Midpoint composite chart (planets, houses, internal aspects, patterns).

    house_method="derived" uses the derived-MC method at the geographic-midpoint
    latitude instead of midpointing each cusp.
    """
    try:
        a = E.calculate_chart(req.person_a)
        b = E.calculate_chart(req.person_b)
        geo_lat, _lng = SYN._geographic_midpoint(
            req.person_a.lat, req.person_a.lng, req.person_b.lat, req.person_b.lng
        )
        return SYN.composite_midpoints(
            a, b, house_method=req.house_method, geo_lat=geo_lat
        )
    except Exception as exc:
        raise _client_error("composite failed", exc)


@app.post("/api/davison", response_model=DavisonChart)
async def davison(req: SynastryRequest):
    """Davison chart — great-circle geographic + temporal midpoint, real ephemeris."""
    try:
        return await asyncio.to_thread(SYN.davison_chart, req.person_a, req.person_b)
    except Exception as exc:
        raise _client_error("davison failed", exc)


@app.post("/api/synastry-tarot", response_model=SynastryTarotResponse)
async def synastry_tarot(req: SynastryRequest):
    """Relationship tarot: both natal arcana signatures + a weighted bond card."""
    try:
        a = E.calculate_chart(req.person_a)
        b = E.calculate_chart(req.person_b)
        return SYN.synastry_tarot(a, b)
    except Exception as exc:
        raise _client_error("synastry tarot failed", exc)


# --------------------------------------------------------------------------- #
# Predictive timing — progressions / solar returns / eclipses (symbolic)
# --------------------------------------------------------------------------- #


@app.post("/api/progressed-chart", response_model=ProgressedChart)
async def progressed_chart(req: ProgressedRequest):
    """Secondary ('day for a year') progressed chart + aspects to natal."""
    try:
        return await asyncio.to_thread(PRED.progressed_chart, req.natal, req.target_iso)
    except Exception as exc:
        raise _client_error("progression failed", exc)


@app.post("/api/solar-return", response_model=SolarReturnChart)
async def solar_return(req: SolarReturnRequest):
    """Solar return chart for the given year (optionally relocated)."""
    try:
        return await asyncio.to_thread(
            PRED.solar_return, req.natal, req.year, req.lat, req.lng
        )
    except Exception as exc:
        raise _client_error("solar return failed", exc)


@app.post("/api/eclipse-timeline", response_model=EclipseTimelineResponse)
async def eclipse_timeline(req: EclipseRequest):
    """Upcoming solar/lunar eclipses and the natal points they activate."""
    try:
        return await asyncio.to_thread(
            PRED.eclipse_timeline, req.natal, req.start_iso, req.count
        )
    except Exception as exc:
        raise _client_error("eclipse timeline failed", exc)


# --------------------------------------------------------------------------- #
# Advanced techniques — harmonics / midpoint trees / fixed stars (symbolic)
# --------------------------------------------------------------------------- #


@app.post("/api/harmonic-chart", response_model=HarmonicChart)
async def harmonic_chart(req: HarmonicRequest):
    """Nth-harmonic chart (positions × N mod 360) + harmonic conjunctions."""
    try:
        return await asyncio.to_thread(ADV.harmonic_chart, req.natal, req.harmonic)
    except Exception as exc:
        raise _client_error("harmonic chart failed", exc)


@app.post("/api/midpoint-tree", response_model=MidpointTreeResponse)
async def midpoint_tree(req: MidpointRequest):
    """Ebertin 90° dial midpoint tree: bodies sitting on planetary midpoints."""
    try:
        return await asyncio.to_thread(ADV.midpoint_tree, req.natal, req.orb)
    except Exception as exc:
        raise _client_error("midpoint tree failed", exc)


@app.post("/api/fixed-stars", response_model=FixedStarResponse)
async def fixed_stars(req: FixedStarRequest):
    """Conjunctions of natal bodies to major fixed stars (precession-adjusted)."""
    try:
        return await asyncio.to_thread(ADV.fixed_star_hits, req.natal, req.orb)
    except Exception as exc:
        raise _client_error("fixed stars failed", exc)


@app.post("/api/suggestions")
async def suggestions(req: AIRequest, request: Request):
    """
    Navigational suggestions: find the most-tenanted house, then ask Astra for
    introspective questions + one exercise grounded in that house's themes.
    """
    RL.check(request, "ai", req.entitlement)
    chart = req.chart
    counts: dict[int, int] = {}
    for p in chart.planets:
        if p.id in {"Ascendant", "Midheaven", "Descendant", "Imum Coeli"}:
            continue
        counts[p.house] = counts.get(p.house, 0) + 1
    focal = max(counts, key=counts.get) if counts else 1
    query = (
        f"My most tenanted house is the {focal}th. Offer 3 introspective questions "
        f"and 1 actionable growth exercise grounded in its themes."
    )
    result = await interpret(
        query=query, chart=chart.model_dump(), lens=req.lens,
        selected_type="house", selected_id=str(focal),
    )
    result["focal_house"] = focal
    return result


# Bound metrics label cardinality to the actual route table: any path not
# declared here (scanners, typos, /api/v2 probes) folds into one "(other)"
# series. Declared AFTER every route above so app.routes is complete; the
# /api/v1 alias normalizes to its bare form inside observe_request.
MET.known_paths = {
    getattr(r, "path", "") for r in app.routes if getattr(r, "path", "")
}
