"""Tests for the lexical URL and domain features (burhan_engine.models.url_features)."""

from __future__ import annotations

import math
import time
from pathlib import Path

import numpy as np
import pytest

from burhan_engine.models.url_features import (
    FEATURE_NAMES,
    NO_MATCH_DISTANCE,
    SEED_OFFICIAL_DOMAINS,
    OfficialIndex,
    feature_vector,
    featurize,
    featurize_many,
    max_consonant_run,
    parse_url,
    read_domain_list,
    shannon_entropy,
    skeleton,
    tld_risk_group,
    vowel_ratio,
    write_domain_list,
)

# Built with chr() so the look-alike letter is unmistakable when reading the test.
CYRILLIC_A = chr(0x0430)
HOMOGLYPH = f"fuj{CYRILLIC_A}irah.ae"
HOMOGLYPH_PUNYCODE = "xn--" + f"fuj{CYRILLIC_A}irah".encode("punycode").decode("ascii") + ".ae"


@pytest.fixture(scope="module")
def official() -> OfficialIndex:
    return OfficialIndex.from_domains(SEED_OFFICIAL_DOMAINS)


def test_feature_dict_has_every_feature_in_order(official: OfficialIndex) -> None:
    features = featurize("https://fujairah-refund.com/claim", official)
    assert tuple(features) == FEATURE_NAMES
    assert all(isinstance(value, float) and math.isfinite(value) for value in features.values())


def test_exact_official_domain_is_recognised(official: OfficialIndex) -> None:
    features = featurize("fujairah.ae", official)
    assert features["is_official_exact"] == 1.0
    assert features["nearest_official_dl"] == 0.0
    assert features["nearest_official_jw"] == 1.0
    assert features["official_as_subdomain"] == 0.0
    assert features["label_equals_official_label"] == 0.0
    assert features["official_label_contained"] == 0.0


def test_official_subdomain_and_full_url_count_as_official(official: OfficialIndex) -> None:
    features = featurize("https://eservices.fujairah.ae/en/pay?ref=1", official)
    assert features["is_official_exact"] == 1.0
    assert features["has_path"] == 1.0
    assert features["query_param_count"] == 1.0


def test_combosquat_lookalike(official: OfficialIndex) -> None:
    features = featurize("fujairah-refund.com", official)
    assert features["is_official_exact"] == 0.0
    assert features["official_label_contained"] == 1.0
    assert features["label_equals_official_label"] == 0.0
    assert features["brand_in_label"] == 1.0
    assert features["keyword_host_count"] >= 1.0
    assert features["host_hyphen_count"] == 1.0
    # Shares the whole "fujairah" prefix with fujairah.ae, which Jaro-Winkler rewards.
    assert features["nearest_official_jw"] > 0.85


def test_typo_lookalike_is_one_edit_away(official: OfficialIndex) -> None:
    features = featurize("fujirah.ae", official)
    assert features["is_official_exact"] == 0.0
    assert features["nearest_official_dl"] == 1.0
    assert features["label_nearest_dl"] == 1.0


def test_tld_swap_reuses_the_official_label(official: OfficialIndex) -> None:
    features = featurize("fujairah.com", official)
    assert features["is_official_exact"] == 0.0
    assert features["label_equals_official_label"] == 1.0
    assert features["label_nearest_dl"] == 0.0
    assert features["nearest_official_dl"] > 0.0


def test_official_domain_used_as_subdomain(official: OfficialIndex) -> None:
    features = featurize("fujairah.ae.secure-pay.xyz", official)
    assert features["is_official_exact"] == 0.0
    assert features["official_as_subdomain"] == 1.0
    assert features["brand_in_subdomain"] == 1.0
    assert features["tld_risk_group"] == 3.0
    assert features["keyword_host_count"] >= 2.0


def test_idn_homoglyph_matches_after_skeleton(official: OfficialIndex) -> None:
    unicode_form = featurize(HOMOGLYPH, official)
    punycode_form = featurize(HOMOGLYPH_PUNYCODE, official)
    for features in (unicode_form, punycode_form):
        assert features["is_official_exact"] == 0.0
        assert features["is_idn"] == 1.0
        assert features["is_mixed_script"] == 1.0
        assert features["skeleton_changed"] == 1.0
        assert features["skeleton_official_dl"] == 0.0
        assert features["nearest_official_dl"] >= 1.0
        assert features["label_equals_official_label"] == 1.0
    assert featurize("fujairah.ae", official)["is_idn"] == 0.0


def test_ip_address_url(official: OfficialIndex) -> None:
    features = featurize("http://203.0.113.24:8080/login.php?id=1&next=2", official)
    assert features["is_ip_host"] == 1.0
    assert features["nonstandard_port"] == 1.0
    assert features["query_param_count"] == 2.0
    assert features["path_depth"] == 1.0
    assert features["has_path"] == 1.0
    assert features["has_query"] == 1.0
    assert features["path_risky_extension"] == 1.0
    assert features["suffix_missing"] == 1.0
    # Edit distance from an IP address to a domain name is meaningless, so it stays at "no match".
    assert features["nearest_official_dl"] == NO_MATCH_DISTANCE


def test_decimal_ip_host_counts_as_ip(official: OfficialIndex) -> None:
    assert featurize("http://3405803800/pay", official)["is_ip_host"] == 1.0


def test_at_sign_hides_the_real_host(official: OfficialIndex) -> None:
    features = featurize("http://fujairah.ae@203.0.113.5/claim", official)
    assert features["at_in_url"] == 1.0
    assert features["is_official_exact"] == 0.0
    assert features["is_ip_host"] == 1.0


def test_shortener_domain(official: OfficialIndex) -> None:
    assert featurize("bit.ly/3xYzAb", official)["is_shortener"] == 1.0
    assert featurize("fujairah.ae", official)["is_shortener"] == 0.0


def test_gov_ae_outside_the_suffix(official: OfficialIndex) -> None:
    assert featurize("fujairah.gov.ae.pay-now.top", official)["gov_ae_misplaced"] == 1.0
    assert featurize("https://mof.gov.ae/en", official)["gov_ae_misplaced"] == 0.0


def test_official_domain_in_the_path(official: OfficialIndex) -> None:
    assert featurize("https://files.example-host.net/fujairah.ae/login", official)["official_in_path"] == 1.0
    assert featurize("https://files.example-host.net/docs/login", official)["official_in_path"] == 0.0


def test_obfuscated_link_matches_the_plain_link(official: OfficialIndex) -> None:
    plain = featurize("https://fujairah-refund.com/claim", official)
    assert featurize("hxxps://fujairah-refund[.]com/claim", official) == plain


@pytest.mark.parametrize(
    "garbage",
    [
        "",
        "   ",
        "http://",
        "::::",
        "http://[::1",
        "a" * 10_000,
        "\x00\x01",
        "http://exa mple.com/ x",
        "xn--zz.com",
    ]
    + ["http://host:99999/", chr(0x1F600) + ".com", "." * 50, "//double-slash.net/x"],
)
def test_garbage_inputs_never_raise(official: OfficialIndex, garbage: str) -> None:
    vector = feature_vector(garbage, official)
    assert vector.shape == (len(FEATURE_NAMES),)
    assert np.all(np.isfinite(vector))


def test_invalid_port_counts_as_nonstandard(official: OfficialIndex) -> None:
    assert featurize("http://host.com:99999/", official)["nonstandard_port"] == 1.0
    assert featurize("https://host.com:443/", official)["nonstandard_port"] == 0.0


def test_parse_url_decodes_punycode_and_full_width() -> None:
    assert parse_url(HOMOGLYPH_PUNYCODE).host == HOMOGLYPH
    assert parse_url(HOMOGLYPH_PUNYCODE).host_had_punycode is True
    full_width = "".join(chr(0xFF00 + ord(ch) - 0x20) for ch in "FUJAIRAH") + ".ae"
    assert parse_url(full_width).host == "fujairah.ae"


def test_skeleton_maps_confusables() -> None:
    assert skeleton("rnof.gov.ae") == "mof.gov.ae"
    assert skeleton("paypa1") == "paypal"
    assert skeleton("vvallet") == "wallet"
    assert skeleton(f"fuj{CYRILLIC_A}irah") == "fujairah"
    assert skeleton("f" + chr(0xFA) + "jairah") == "fujairah"


def test_entropy_vowels_and_consonant_runs() -> None:
    assert shannon_entropy("") == 0.0
    assert shannon_entropy("aaaa") == 0.0
    assert shannon_entropy("ab") == pytest.approx(1.0)
    assert vowel_ratio("fujairah") == pytest.approx(0.5)
    assert vowel_ratio("1234") == 0.0
    assert max_consonant_run("strngth") == 7
    assert max_consonant_run("banana") == 1


@pytest.mark.parametrize(
    ("suffix", "group"),
    [
        ("gov.ae", 0),
        ("gov", 0),
        ("com", 1),
        ("ae", 1),
        ("co.uk", 1),
        ("info", 2),
        ("", 2),
        ("xyz", 3),
        ("top", 3),
    ]
    + [("somebrandnewtld", 2)],
)
def test_tld_risk_groups(suffix: str, group: int) -> None:
    assert tld_risk_group(suffix) == group


def test_official_index_from_file(tmp_path: Path) -> None:
    path = tmp_path / "official.txt"
    path.write_text("# comment\n\nhttps://www.mof.gov.ae/en\nfujairah.ae\n", encoding="utf-8")
    index = OfficialIndex.from_file(path)
    assert index.hosts == {"mof.gov.ae", "fujairah.ae"}
    assert "mof.gov.ae" in index.registrable_set
    assert "fujairah" in index.long_labels
    assert "mof" in index.short_brand_tokens


def test_official_index_falls_back_to_seed(tmp_path: Path) -> None:
    missing = OfficialIndex.from_file(tmp_path / "missing.txt")
    empty_path = tmp_path / "empty.txt"
    empty_path.write_text("# only a comment\n", encoding="utf-8")
    empty = OfficialIndex.from_file(empty_path)
    assert len(missing.entries) == len(SEED_OFFICIAL_DOMAINS)
    assert empty.hosts == missing.hosts


def test_write_domain_list_normalises_and_sorts(tmp_path: Path) -> None:
    path = tmp_path / "out" / "official_domains.txt"
    written = write_domain_list(
        ["https://www.Tax.gov.ae/en", "tax.gov.ae", "u.ae"], path, header=("generated",)
    )
    assert written == ["tax.gov.ae", "u.ae"]
    assert path.read_text(encoding="utf-8").splitlines()[0] == "# generated"
    assert read_domain_list(path) == ["tax.gov.ae", "u.ae"]


def test_excluding_drops_one_domain(official: OfficialIndex) -> None:
    without = official.excluding("fujairah.ae")
    assert featurize("fujairah.ae", without)["is_official_exact"] == 0.0
    assert featurize("fujairah.ae", official)["is_official_exact"] == 1.0
    assert len(without.registrables) == len(official.registrables) - 1


def test_official_index_without_domains_uses_no_match_values() -> None:
    empty = OfficialIndex.from_domains([])
    features = featurize("fujairah-refund.com", empty)
    assert features["is_official_exact"] == 0.0
    assert features["nearest_official_dl"] == NO_MATCH_DISTANCE
    assert features["nearest_official_jw"] == 0.0


def test_featurize_many_matches_single_rows(official: OfficialIndex) -> None:
    urls = ["fujairah.ae", "fujairah-refund.com", "http://203.0.113.24/x"]
    matrix = featurize_many(urls, official)
    assert matrix.shape == (3, len(FEATURE_NAMES))
    assert matrix.dtype == np.float32
    np.testing.assert_array_equal(matrix[1], feature_vector(urls[1], official))


def test_featurize_is_fast(official: OfficialIndex) -> None:
    urls = [f"https://secure-{i}.fujairah-refund{i % 7}.com/claim?id={i}" for i in range(2000)]
    start = time.perf_counter()
    featurize_many(urls, official)
    per_url_ms = (time.perf_counter() - start) * 1000 / len(urls)
    # Typical is well under 0.2 ms; the bound is loose so a slow CI machine does not flake.
    assert per_url_ms < 1.0


def test_surface_form_does_not_change_the_features() -> None:
    from burhan_engine.models.url_features import FEATURE_NAMES, OfficialIndex, featurize

    official = OfficialIndex.from_domains(["fujairah.ae", "tax.gov.ae"])
    for host in ("carrefouruae.com", "login.secure-pay.xyz", "fujairah.ae"):
        forms = [host, f"{host}/", f"https://{host}", f"http://www.{host}", f"HTTPS://WWW.{host.upper()}/"]
        vectors = {tuple(featurize(form, official)[name] for name in FEATURE_NAMES) for form in forms}
        assert len(vectors) == 1, host
    assert featurize("https://www.x.com/a/b", official)["path_length"] == 4.0
