"""Registration and DNS checks for look-alike candidates.

For each candidate: DNS (A, AAAA, MX, NS) through dnspython, and RDAP through the rdap.org
bootstrap. Both run at the same time, at most 20 candidates are in flight, and results are cached in
memory for 6 hours. This version never fetches a website or a certificate log, so it never reports
critical (that needs a page check) and has_website, has_cert, and page_title stay empty.

Risk levels:
- unregistered: no DNS records and RDAP has no record of the domain.
- watch: registered, but no address (A or AAAA) and no mail (MX) record.
- warning: registered with an address or mail record.

When LIVE_LOOKUPS is false nothing leaves the machine: every result is simulated, says so, and is
reported as unregistered with no details.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

import dns.asyncresolver
import dns.exception
import dns.resolver
import httpx

from burhan_engine.schemas import LookalikeCheckResult, LookalikeRisk

MAX_IN_FLIGHT = 20
CACHE_SECONDS = 6 * 60 * 60
DNS_TIMEOUT_SECONDS = 3.0
RDAP_TIMEOUT_SECONDS = 5.0
RDAP_BOOTSTRAP = "https://rdap.org/domain/"
RDAP_MAX_REDIRECTS = 3
USER_AGENT = "BurhanLookalikeWatch/1.0 (security research)"
DNS_TYPES = ("A", "AAAA", "MX", "NS")

RdapStatus = Literal["found", "not_found", "unknown"]


@dataclass(frozen=True)
class DnsFacts:
    records: frozenset[str]  # the DNS_TYPES that returned at least one record

    @property
    def has_address(self) -> bool:
        return bool(self.records & {"A", "AAAA"})

    @property
    def has_mx(self) -> bool:
        return "MX" in self.records

    @property
    def has_any(self) -> bool:
        return bool(self.records)


@dataclass(frozen=True)
class RdapFacts:
    status: RdapStatus
    registered_at: str | None = None
    registrar: str | None = None


DnsLookup = Callable[[str], Awaitable[DnsFacts]]
RdapLookup = Callable[[str], Awaitable[RdapFacts]]


def classify(dns_facts: DnsFacts, rdap: RdapFacts) -> tuple[bool, LookalikeRisk]:
    """(registered, risk) from the DNS and RDAP facts.

    DNS records prove registration even when RDAP has no answer (some suffixes, such as .ae, are
    not in the RDAP bootstrap and rdap.org answers 404 for them).
    """
    registered = rdap.status == "found" or dns_facts.has_any
    if not registered:
        return False, "unregistered"
    if dns_facts.has_address or dns_facts.has_mx:
        return True, "warning"
    return True, "watch"


def _iso_utc(value: str) -> str | None:
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _vcard_name(entity: dict) -> str | None:
    vcard = entity.get("vcardArray")
    if not isinstance(vcard, list) or len(vcard) < 2 or not isinstance(vcard[1], list):
        return None
    for field in vcard[1]:
        if isinstance(field, list) and len(field) >= 4 and field[0] == "fn" and isinstance(field[3], str):
            return field[3].strip() or None
    return None


def parse_rdap(body: object) -> RdapFacts:
    """Registration date and registrar name from an RDAP domain response (RFC 9083)."""
    if not isinstance(body, dict):
        return RdapFacts(status="found")
    registered_at = None
    for event in body.get("events") or []:
        if isinstance(event, dict) and event.get("eventAction") == "registration":
            date = event.get("eventDate")
            if isinstance(date, str):
                registered_at = _iso_utc(date)
            break
    registrar = None
    for entity in body.get("entities") or []:
        if isinstance(entity, dict) and "registrar" in (entity.get("roles") or []):
            registrar = _vcard_name(entity)
            break
    return RdapFacts(status="found", registered_at=registered_at, registrar=registrar)


async def rdap_lookup(domain: str, client: httpx.AsyncClient) -> RdapFacts:
    """RDAP through the rdap.org bootstrap. 404 means not registered; any other failure is unknown."""
    try:
        response = await client.get(RDAP_BOOTSTRAP + domain)
    except httpx.HTTPError:
        return RdapFacts(status="unknown")
    if response.status_code == 404:
        return RdapFacts(status="not_found")
    if response.status_code != 200:
        return RdapFacts(status="unknown")
    try:
        return parse_rdap(response.json())
    except ValueError:
        return RdapFacts(status="found")


async def dns_lookup(domain: str, resolver: dns.asyncresolver.Resolver | None = None) -> DnsFacts:
    """Which of A, AAAA, MX, and NS exist for the domain. Timeouts and errors count as no record."""
    active = resolver or dns.asyncresolver.Resolver()

    async def has(rdtype: str) -> bool:
        try:
            answer = await active.resolve(domain, rdtype, lifetime=DNS_TIMEOUT_SECONDS)
        except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer, dns.resolver.NoNameservers):
            return False
        except dns.exception.DNSException:
            return False
        return len(answer) > 0

    found = await asyncio.gather(*(has(rdtype) for rdtype in DNS_TYPES))
    return DnsFacts(records=frozenset(t for t, ok in zip(DNS_TYPES, found, strict=True) if ok))


# httpx timeouts apply per phase and per redirect hop, so one slow registry could stall a whole scan.
# Each lookup therefore gets a hard overall limit and falls back to "no answer" when it runs out.
DNS_BUDGET_SECONDS = 4.0


async def bounded[T](awaitable: Awaitable[T], seconds: float, fallback: T) -> T:
    try:
        return await asyncio.wait_for(awaitable, timeout=seconds)
    except TimeoutError:
        return fallback


def simulated_result(candidate: str) -> LookalikeCheckResult:
    return LookalikeCheckResult(
        candidate=candidate,
        registered=False,
        registered_at=None,
        registrar=None,
        has_dns=False,
        has_mx=False,
        has_website=False,
        has_cert=False,
        cert_first_seen_at=None,
        page_title=None,
        risk="unregistered",
        simulated=True,
    )


def build_result(candidate: str, dns_facts: DnsFacts, rdap: RdapFacts) -> LookalikeCheckResult:
    registered, risk = classify(dns_facts, rdap)
    return LookalikeCheckResult(
        candidate=candidate,
        registered=registered,
        registered_at=rdap.registered_at if registered else None,
        registrar=rdap.registrar if registered else None,
        has_dns=dns_facts.has_any,
        has_mx=dns_facts.has_mx,
        has_website=False,
        has_cert=False,
        cert_first_seen_at=None,
        page_title=None,
        risk=risk,
        simulated=False,
    )


class LookalikeChecker:
    """Checks candidates with a bounded number in flight and a time-limited cache."""

    def __init__(
        self,
        dns_fn: DnsLookup | None = None,
        rdap_fn: RdapLookup | None = None,
        clock: Callable[[], float] = time.monotonic,
        max_in_flight: int = MAX_IN_FLIGHT,
        cache_seconds: float = CACHE_SECONDS,
    ) -> None:
        self._dns_fn = dns_fn
        self._rdap_fn = rdap_fn
        self._clock = clock
        self._max_in_flight = max_in_flight
        self._cache_seconds = cache_seconds
        self._cache: dict[str, tuple[float, LookalikeCheckResult]] = {}

    def cached(self, candidate: str) -> LookalikeCheckResult | None:
        entry = self._cache.get(candidate)
        if entry is None:
            return None
        expires_at, result = entry
        if self._clock() >= expires_at:
            del self._cache[candidate]
            return None
        return result

    async def check(self, candidates: Iterable[str], live: bool) -> list[LookalikeCheckResult]:
        names = [name.strip().lower().rstrip(".") for name in candidates]
        if not live:
            return [simulated_result(name) for name in names]

        semaphore = asyncio.Semaphore(self._max_in_flight)
        async with httpx.AsyncClient(
            timeout=RDAP_TIMEOUT_SECONDS,
            follow_redirects=True,
            max_redirects=RDAP_MAX_REDIRECTS,
            headers={"User-Agent": USER_AGENT, "Accept": "application/rdap+json"},
        ) as client:
            dns_fn = self._dns_fn or dns_lookup
            rdap_fn = self._rdap_fn or (lambda domain: rdap_lookup(domain, client))

            async def one(name: str) -> LookalikeCheckResult:
                hit = self.cached(name)
                if hit is not None:
                    return hit
                async with semaphore:
                    dns_facts, rdap = await asyncio.gather(
                        bounded(dns_fn(name), DNS_BUDGET_SECONDS, DnsFacts(records=frozenset())),
                        bounded(rdap_fn(name), RDAP_TIMEOUT_SECONDS + 1, RdapFacts(status="unknown")),
                    )
                result = build_result(name, dns_facts, rdap)
                self._cache[name] = (self._clock() + self._cache_seconds, result)
                return result

            return list(await asyncio.gather(*(one(name) for name in names)))
