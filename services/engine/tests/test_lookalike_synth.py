import json
import os
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

from burhan_engine.training.lookalike_synth import (
    FUZZERS,
    RESERVED_DEMO_DOMAINS,
    OfficialDomain,
    build_lookalike_rows,
    build_official_rows,
    generate,
    is_valid_hostname,
    registrable,
)

ENGINE_DIR = Path(__file__).resolve().parents[1]

EXPECTED_FUJAIRAH = {
    "fujirah.ae": "omission",
    "fujairrah.ae": "repetition",
    "fujiarah.ae": "transposition",
    "fujairsh.ae": "replacement",
    "fujaiorah.ae": "insertion",
    "fuja1rah.ae": "homoglyph",
    "fujalrah.ae": "homoglyph",
    "xn--fujirah-4fg.ae": "idn_homoglyph",
    "fuj-airah.ae": "hyphenation",
    "fujairah.com": "tld_swap",
    "fujairah-ae.com": "tld_swap",
    "fujairah-refund.com": "combosquat",
    "gov-fujairah.com": "gov_affix",
    "fujairahgov.com": "gov_affix",
    "fujeirah.ae": "transliteration",
    "fujayrah.ae": "transliteration",
    "fujairah.ae.secure-pay.xyz": "subdomain_abuse",
}


def test_expected_candidates_for_fujairah():
    candidates = dict(generate("fujairah.ae"))
    for candidate, fuzzer in EXPECTED_FUJAIRAH.items():
        assert candidates.get(candidate) == fuzzer, candidate
    assert "fujairah.ae" not in candidates
    assert set(candidates.values()) == set(FUZZERS)


def test_cyrillic_homoglyph_is_emitted_as_punycode():
    idn = [c for c, f in generate("fujairah.ae") if f == "idn_homoglyph"]
    assert idn
    assert all(c.startswith("xn--") and c.isascii() for c in idn)
    # xn--fujirah-4fg is fuj + Cyrillic a (U+0430) + irah
    assert "xn--fujirah-4fg.ae" in idn


def test_generate_is_deterministic_across_processes():
    in_process = [list(pair) for pair in generate("fujairah.ae")]
    assert generate("fujairah.ae") == generate("fujairah.ae")
    code = (
        "import json; from burhan_engine.training.lookalike_synth import generate; "
        "print(json.dumps(generate('fujairah.ae')))"
    )
    for hash_seed in ("1", "2"):
        env = {**os.environ, "PYTHONHASHSEED": hash_seed}
        out = subprocess.run(
            [sys.executable, "-c", code], cwd=ENGINE_DIR, env=env, capture_output=True, text=True, check=True
        )
        assert json.loads(out.stdout) == in_process


def test_limit_is_a_balanced_prefix():
    full = generate("fujairah.ae")
    head = generate("fujairah.ae", limit=len(FUZZERS) * 2)
    assert head == full[: len(head)]
    counts = {f: sum(1 for _, g in head if g == f) for f in FUZZERS}
    assert set(counts.values()) == {2}
    assert generate("fujairah.ae", limit=0) == []


def test_candidates_are_valid_unique_hostnames():
    for domain in ("fujairah.ae", "mof.gov.ae", "u.ae", "tamm.abudhabi", "emiratesnbd.com", "uaeu.ac.ae"):
        pairs = generate(domain)
        hosts = [c for c, _ in pairs]
        assert hosts, domain
        assert len(hosts) == len(set(hosts))
        assert domain not in hosts
        assert all(is_valid_hostname(h) for h in hosts)
        assert all(f in FUZZERS for _, f in pairs)


def test_restricted_suffixes_are_never_registered_under():
    restricted = (("mof.gov.ae", ".gov.ae"), ("uaeu.ac.ae", ".ac.ae"), ("tamm.abudhabi", ".abudhabi"))
    for domain, suffix in restricted:
        for candidate, _ in generate(domain):
            assert not registrable(candidate).endswith(suffix), candidate
    # The typo moves to an open suffix, and the "drop gov" forms are tld swaps.
    hosts = dict(generate("dubaipolice.gov.ae"))
    assert hosts["dubaiploice.ae"] == "transposition"
    assert hosts["dubaypolice.ae"] == "transliteration"
    assert hosts["dubaipolice.ae"] == "tld_swap"
    assert hosts["dubaipolice-gov.ae"] == "tld_swap"


def test_short_labels_skip_bare_tld_swaps():
    hosts = {c for c, _ in generate("mof.gov.ae")}
    assert "mof.com" not in hosts and "mof.net" not in hosts
    assert {"mof-ae.com", "mof-gov.ae", "mof-gov-ae.com"} <= hosts


OFFICIALS = [
    OfficialDomain("fujairah.ae", "Fujairah Government", "finance"),
    OfficialDomain("fujairah.gov.ae", "Fujairah Government", "finance"),
    OfficialDomain("mof.gov.ae", "MOF", "finance"),
    OfficialDomain("rta.ae", "RTA", "transport"),
]
URL_KEYS = {"url", "label", "source", "synthetic", "group", "kind", "target_brand"}


def _host(row: dict) -> str:
    return row["url"] if row["kind"] == "domain" else urlsplit(row["url"]).hostname


def test_lookalike_rows_are_clean_and_grouped():
    rows = build_lookalike_rows(OFFICIALS, 40, 60, "test", frozenset({"fujairah.com"}))
    assert rows == build_lookalike_rows(OFFICIALS, 40, 60, "test", frozenset({"fujairah.com"}))
    official = {o.domain for o in OFFICIALS}
    group_of: dict[str, str] = {}
    for row in rows:
        assert set(row) == URL_KEYS
        assert row["label"] == 1 and row["synthetic"] is True and row["source"] == "synthetic_lookalike"
        reg = registrable(_host(row))
        assert reg not in RESERVED_DEMO_DOMAINS
        assert reg not in official
        assert reg != "fujairah.com"
        assert group_of.setdefault(reg, row["group"]) == row["group"], reg
    per_group = {o.domain: [r for r in rows if r["group"] == o.domain] for o in OFFICIALS}
    for domain, group_rows in per_group.items():
        assert sum(r["kind"] == "domain" for r in group_rows) == 40, domain
        assert sum(r["kind"] == "url" for r in group_rows) == 60, domain
    assert len({r["url"] for r in rows}) == len(rows)


def test_official_rows_stay_on_the_real_domain():
    rows = build_official_rows(OFFICIALS, 8, "test")
    bare = [r for r in rows if r["source"] == "uae_official"]
    paths = [r for r in rows if r["source"] == "uae_official_paths"]
    assert [r["url"] for r in bare] == [o.domain for o in OFFICIALS]
    assert all(r["label"] == 0 and r["synthetic"] is False and r["kind"] == "domain" for r in bare)
    assert len(paths) == 8 * len(OFFICIALS)
    for row in paths:
        assert set(row) == URL_KEYS
        assert row["label"] == 0 and row["synthetic"] is True and row["kind"] == "url"
        assert registrable(_host(row)) == row["group"]
