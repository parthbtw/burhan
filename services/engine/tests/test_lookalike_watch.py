"""Look-alike Watch: candidate generation, the checker with mocked DNS and RDAP, and the endpoints."""

import asyncio

import dns.resolver
import httpx
import pytest
from fastapi.testclient import TestClient

from burhan_engine import security
from burhan_engine.config import Settings
from burhan_engine.domains import checker as checker_module
from burhan_engine.domains.checker import (
    DnsFacts,
    LookalikeChecker,
    RdapFacts,
    classify,
    dns_lookup,
    parse_rdap,
    rdap_lookup,
)
from burhan_engine.domains.fuzzers import registration_candidates, similarity, skeleton
from burhan_engine.main import app
from burhan_engine.routers import lookalikes as router_module
from burhan_engine.training.lookalike_synth import registrable

KEY = "test-engine-key-0123456789abcdef0123"


# Generation


def test_candidates_are_registrable_and_never_subdomain_abuse():
    candidates = registration_candidates("fujairah.ae", 60)
    assert len(candidates) == 60
    names = [name for name, _, _ in candidates]
    assert len(set(names)) == len(names)
    assert "fujairah.ae" not in names
    for name, fuzzer, score in candidates:
        assert fuzzer != "subdomain_abuse"
        assert registrable(name) == name
        assert 0 <= score < 1


def test_candidates_cover_the_main_fuzzers_in_a_short_list():
    fuzzers = {fuzzer for _, fuzzer, _ in registration_candidates("fujairah.ae", 30)}
    assert {"omission", "repetition", "transposition", "homoglyph", "tld_swap", "combosquat"} <= fuzzers


def test_expected_candidates_for_fujairah():
    names = {name for name, _, _ in registration_candidates("fujairah.ae", 500)}
    for expected in ("fujirah.ae", "fujiarah.ae", "fujairah.com", "fujeirah.ae", "govfujairah.com"):
        assert expected in names


def test_generation_is_deterministic_and_accepts_a_subdomain():
    assert registration_candidates("fujairah.ae", 20) == registration_candidates("fujairah.ae", 20)
    assert registration_candidates("www.fujairah.ae", 5) == registration_candidates("fujairah.ae", 5)


def test_skeleton_and_similarity_treat_idn_homoglyphs_as_close():
    cyrillic_a = chr(0x0430)
    puny = "xn--" + f"fuj{cyrillic_a}irah".encode("punycode").decode() + ".ae"
    assert skeleton(puny) == "fujairah.ae"
    assert similarity(puny, "fujairah.ae") == 0.99
    assert similarity("fujairah.ae", "fujairah.ae") == 1.0
    assert similarity("fujirah.ae", "fujairah.ae") > similarity("fujairah-login.info", "fujairah.ae")


# Classification and parsing


@pytest.mark.parametrize(
    ("records", "rdap", "expected"),
    [
        (set(), "not_found", (False, "unregistered")),
        (set(), "unknown", (False, "unregistered")),
        (set(), "found", (True, "watch")),
        ({"NS"}, "not_found", (True, "watch")),
        ({"NS", "A"}, "found", (True, "warning")),
        ({"AAAA"}, "unknown", (True, "warning")),
        ({"NS", "MX"}, "found", (True, "warning")),
    ],
)
def test_classify(records, rdap, expected):
    assert classify(DnsFacts(records=frozenset(records)), RdapFacts(status=rdap)) == expected


RDAP_BODY = {
    "objectClassName": "domain",
    "ldhName": "EXAMPLE-LOOKALIKE.COM",
    "events": [
        {"eventAction": "expiration", "eventDate": "2027-01-01T00:00:00Z"},
        {"eventAction": "registration", "eventDate": "2026-11-08T03:12:00.000+04:00"},
    ],
    "entities": [
        {"roles": ["registrant"], "vcardArray": ["vcard", [["fn", {}, "text", "Someone"]]]},
        {
            "roles": ["registrar"],
            "vcardArray": [
                "vcard",
                [["version", {}, "text", "4.0"], ["fn", {}, "text", "Example Registrar"]],
            ],
        },
    ],
}


def test_parse_rdap_reads_registration_date_and_registrar():
    facts = parse_rdap(RDAP_BODY)
    assert facts == RdapFacts(
        status="found", registered_at="2026-11-07T23:12:00Z", registrar="Example Registrar"
    )


def test_parse_rdap_tolerates_missing_fields():
    assert parse_rdap({}) == RdapFacts(status="found")
    assert (
        parse_rdap({"events": [{"eventAction": "registration", "eventDate": "garbage"}]}).registered_at
        is None
    )
    assert parse_rdap(["not", "a", "dict"]) == RdapFacts(status="found")


def _rdap_client(handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


@pytest.mark.parametrize(
    ("status_code", "expected"),
    [(404, "not_found"), (429, "unknown"), (500, "unknown")],
)
def test_rdap_lookup_status_codes(status_code, expected):
    async def run():
        async with _rdap_client(lambda request: httpx.Response(status_code)) as client:
            return await rdap_lookup("fujirah.ae", client)

    assert asyncio.run(run()).status == expected


def test_rdap_lookup_found_and_network_error():
    seen = []

    def found(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        return httpx.Response(200, json=RDAP_BODY)

    def broken(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("slow", request=request)

    async def run():
        async with _rdap_client(found) as client:
            ok = await rdap_lookup("fujirah.ae", client)
        async with _rdap_client(broken) as client:
            failed = await rdap_lookup("fujirah.ae", client)
        return ok, failed

    ok, failed = asyncio.run(run())
    assert seen == ["https://rdap.org/domain/fujirah.ae"]
    assert ok.registrar == "Example Registrar"
    assert failed.status == "unknown"


class FakeResolver:
    def __init__(self, answers: dict[str, object]):
        self.answers = answers
        self.lifetimes = []

    async def resolve(self, domain, rdtype, lifetime=None):
        self.lifetimes.append(lifetime)
        outcome = self.answers.get(rdtype, dns.resolver.NoAnswer())
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


def test_dns_lookup_collects_record_types_and_treats_errors_as_absent():
    resolver = FakeResolver(
        {"A": ["192.0.2.1"], "MX": dns.resolver.NXDOMAIN(), "NS": ["ns1"], "AAAA": dns.exception.Timeout()}
    )
    facts = asyncio.run(dns_lookup("example-lookalike.com", resolver))
    assert facts.records == frozenset({"A", "NS"})
    assert facts.has_address and not facts.has_mx and facts.has_any
    assert resolver.lifetimes == [3.0, 3.0, 3.0, 3.0]


# The checker


def _fakes(table: dict[str, tuple[set[str], RdapFacts]], calls: list[str], delay: float = 0.0):
    async def dns_fn(name):
        calls.append(name)
        await asyncio.sleep(delay)
        return DnsFacts(records=frozenset(table.get(name, (set(), RdapFacts("not_found")))[0]))

    async def rdap_fn(name):
        await asyncio.sleep(delay)
        return table.get(name, (set(), RdapFacts("not_found")))[1]

    return dns_fn, rdap_fn


def test_checker_builds_results_in_request_order():
    table = {
        "fujairah-fees.net": ({"NS", "MX"}, RdapFacts("found", "2026-11-08T03:15:00Z", "Example Registrar")),
        "fujairah.xyz": ({"NS"}, RdapFacts("found")),
    }
    dns_fn, rdap_fn = _fakes(table, [])
    results = asyncio.run(
        LookalikeChecker(dns_fn, rdap_fn).check(
            ["fujirah.ae", "Fujairah-Fees.net.", "fujairah.xyz"], live=True
        )
    )
    assert [r.candidate for r in results] == ["fujirah.ae", "fujairah-fees.net", "fujairah.xyz"]
    assert [r.risk for r in results] == ["unregistered", "warning", "watch"]
    fees = results[1]
    assert fees.registered and fees.has_mx and fees.has_dns and not fees.simulated
    assert fees.registrar == "Example Registrar" and fees.registered_at == "2026-11-08T03:15:00Z"
    # This version never fetches pages, so it never claims a website or reports critical.
    assert not any(r.has_website or r.has_cert or r.page_title for r in results)
    assert results[0].registrar is None


def test_checker_caches_for_six_hours():
    now = [1000.0]
    calls: list[str] = []
    dns_fn, rdap_fn = _fakes({}, calls)
    checker = LookalikeChecker(dns_fn, rdap_fn, clock=lambda: now[0])
    asyncio.run(checker.check(["fujirah.ae"], live=True))
    asyncio.run(checker.check(["fujirah.ae"], live=True))
    assert calls == ["fujirah.ae"]
    now[0] += 6 * 60 * 60
    asyncio.run(checker.check(["fujirah.ae"], live=True))
    assert calls == ["fujirah.ae", "fujirah.ae"]


def test_checker_limits_checks_in_flight():
    active = [0]
    peak = [0]

    async def dns_fn(name):
        active[0] += 1
        peak[0] = max(peak[0], active[0])
        await asyncio.sleep(0.01)
        active[0] -= 1
        return DnsFacts(records=frozenset())

    async def rdap_fn(name):
        return RdapFacts("not_found")

    names = [f"lookalike{i}.com" for i in range(45)]
    results = asyncio.run(LookalikeChecker(dns_fn, rdap_fn, max_in_flight=20).check(names, live=True))
    assert len(results) == 45
    assert peak[0] == 20


def test_checker_simulates_without_live_lookups():
    calls: list[str] = []
    dns_fn, rdap_fn = _fakes({}, calls)
    results = asyncio.run(LookalikeChecker(dns_fn, rdap_fn).check(["fujirah.ae"], live=False))
    assert calls == []
    assert results[0].simulated and results[0].risk == "unregistered"


# Endpoints


@pytest.fixture
def client(monkeypatch):
    def settings(live: bool):
        return Settings(engine_api_key=KEY, live_lookups=live, _env_file=None)

    monkeypatch.setattr(security, "get_settings", lambda: settings(False))
    state = {"live": False}
    monkeypatch.setattr(router_module, "get_settings", lambda: settings(state["live"]))
    dns_fn, rdap_fn = _fakes(
        {"fujairah.com": ({"NS", "A"}, RdapFacts("found", None, "Example Registrar"))}, []
    )
    monkeypatch.setattr(router_module, "checker", LookalikeChecker(dns_fn, rdap_fn))
    test_client = TestClient(app)
    test_client.headers["x-engine-key"] = KEY
    test_client.state = state  # type: ignore[attr-defined]
    return test_client


def test_endpoints_need_the_engine_key(client):
    response = client.post(
        "/v1/lookalikes/generate", json={"domain": "fujairah.ae"}, headers={"x-engine-key": "no"}
    )
    assert response.status_code == 401


def test_generate_endpoint(client):
    response = client.post("/v1/lookalikes/generate", json={"domain": "fujairah.ae", "limit": 30})
    assert response.status_code == 200
    body = response.json()
    assert body["official_domain"] == "fujairah.ae"
    assert len(body["candidates"]) == 30
    assert set(body["candidates"][0]) == {"candidate", "fuzzer", "similarity"}


def test_generate_rejects_a_non_domain(client):
    assert client.post("/v1/lookalikes/generate", json={"domain": "not a domain"}).status_code == 422


def test_check_endpoint_live_and_simulated(client):
    payload = {"candidates": ["fujairah.com", "fujirah.ae"]}
    simulated = client.post("/v1/lookalikes/check", json=payload).json()["results"]
    assert all(r["simulated"] for r in simulated)

    client.state["live"] = True
    live = client.post("/v1/lookalikes/check", json=payload).json()["results"]
    assert [(r["candidate"], r["risk"], r["simulated"]) for r in live] == [
        ("fujairah.com", "warning", False),
        ("fujirah.ae", "unregistered", False),
    ]


def test_check_rejects_urls_and_subdomains(client):
    for bad in ("https://fujirah.ae/claim", "fujairah.ae.secure-pay.xyz", "localhost"):
        assert client.post("/v1/lookalikes/check", json={"candidates": [bad]}).status_code == 422


def test_module_constants_match_the_spec():
    assert checker_module.MAX_IN_FLIGHT == 20
    assert checker_module.CACHE_SECONDS == 6 * 60 * 60
    assert checker_module.DNS_TIMEOUT_SECONDS == 3.0
    assert checker_module.RDAP_TIMEOUT_SECONDS == 5.0


def test_a_slow_rdap_answer_falls_back_to_unknown_instead_of_stalling():
    import asyncio

    from burhan_engine.domains import checker

    async def slow() -> str:
        await asyncio.sleep(0.5)
        return "late"

    async def run() -> tuple[str, str]:
        quick = await checker.bounded(asyncio.sleep(0, result="ok"), 1.0, "fallback")
        late = await checker.bounded(slow(), 0.05, "fallback")
        return quick, late

    assert asyncio.run(run()) == ("ok", "fallback")
