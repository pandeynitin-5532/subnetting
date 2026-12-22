import pytest
from subnet_engine import (
    InvalidInputError,
    _prefix_for_hosts,
    calculate_subnet,
    classful_info,
    int_to_ip,
    ip_to_int,
    mask_to_cidr,
    parse_prefix,
    vlsm_split,
)


# ---------- conversions & parsing ----------

def test_ip_roundtrip():
    for ip in ["0.0.0.0", "192.168.10.130", "255.255.255.255"]:
        assert int_to_ip(ip_to_int(ip)) == ip


def test_ip_to_int_known_value():
    assert ip_to_int("192.168.1.1") == 3232235777


@pytest.mark.parametrize("bad", ["256.1.1.1", "1.2.3", "a.b.c.d", "1.2.3.4.5", "-1.2.3.4"])
def test_invalid_ips_rejected(bad):
    with pytest.raises(InvalidInputError):
        ip_to_int(bad)


@pytest.mark.parametrize("value", ["/26", "26", "255.255.255.192", " 26 "])
def test_parse_prefix_accepts_all_formats(value):
    assert parse_prefix(value) == 26


def test_mask_to_cidr():
    assert mask_to_cidr("255.255.255.0") == 24


def test_non_contiguous_mask_rejected():
    with pytest.raises(InvalidInputError):
        mask_to_cidr("255.0.255.0")


def test_prefix_out_of_range_rejected():
    with pytest.raises(InvalidInputError):
        calculate_subnet("10.0.0.1", "33")


# ---------- calculate_subnet ----------

def test_standard_slash_26():
    s = calculate_subnet("192.168.10.130", "26")
    assert s.network == "192.168.10.128"
    assert s.broadcast == "192.168.10.191"
    assert s.mask == "255.255.255.192"
    assert s.wildcard == "0.0.0.63"
    assert s.first_host == "192.168.10.129"
    assert s.last_host == "192.168.10.190"
    assert s.usable_hosts == 62
    assert s.total_addresses == 64


def test_mask_form_matches_prefix_form():
    a = calculate_subnet("192.168.10.130", "255.255.255.192").to_dict()
    b = calculate_subnet("192.168.10.130", "/26").to_dict()
    assert a == b


def test_slash_30():
    s = calculate_subnet("10.0.0.0", "30")
    assert s.usable_hosts == 2
    assert s.first_host == "10.0.0.1"
    assert s.last_host == "10.0.0.2"


def test_slash_31_point_to_point():
    s = calculate_subnet("10.0.0.0", "31")
    assert s.usable_hosts == 2
    assert s.first_host == "10.0.0.0"
    assert s.last_host == "10.0.0.1"


def test_slash_32_single_host():
    s = calculate_subnet("10.0.0.5", "32")
    assert s.usable_hosts == 1
    assert s.network == s.broadcast == s.first_host == s.last_host == "10.0.0.5"


def test_slash_0_covers_everything():
    s = calculate_subnet("8.8.8.8", "0")
    assert s.network == "0.0.0.0"
    assert s.broadcast == "255.255.255.255"
    assert s.total_addresses == 2 ** 32


def test_subnets_from():
    s = calculate_subnet("10.0.0.0", "26")
    assert s.subnets_from(24) == 4
    with pytest.raises(InvalidInputError):
        s.subnets_from(27)


# ---------- classful ----------

@pytest.mark.parametrize("ip, cls, prefix", [
    ("10.0.0.1", "A", 8),
    ("172.16.0.1", "B", 16),
    ("192.168.1.1", "C", 24),
    ("224.0.0.1", "D (Multicast)", None),
    ("240.0.0.1", "E (Reserved)", None),
])
def test_classful_info(ip, cls, prefix):
    info = classful_info(ip)
    assert info["class"] == cls
    assert info["default_prefix"] == prefix
    if prefix is None:
        assert info["default_mask"] is None


# ---------- VLSM ----------

@pytest.mark.parametrize("hosts, prefix", [
    (1, 30), (2, 30), (30, 27), (62, 26), (63, 25), (126, 25), (127, 24),
])
def test_prefix_for_hosts(hosts, prefix):
    assert _prefix_for_hosts(hosts) == prefix


def test_vlsm_classic_example():
    out = vlsm_split("192.168.1.0", 24, [100, 50, 20, 10])
    assert [(a["network"], a["prefix"]) for a in out] == [
        ("192.168.1.0", 25),
        ("192.168.1.128", 26),
        ("192.168.1.192", 27),
        ("192.168.1.224", 28),
    ]


def test_vlsm_results_follow_input_order():
    out = vlsm_split("192.168.1.0", 24, [10, 100, 20, 50])
    assert out[0]["requested_hosts"] == 10
    assert out[0]["network"] == "192.168.1.224"   # smallest goes last
    assert out[1]["network"] == "192.168.1.0"     # largest goes first


def test_vlsm_blocks_never_overlap():
    out = vlsm_split("10.0.0.0", 16, [500, 200, 100, 60, 30, 10, 2])
    ranges = sorted(
        (ip_to_int(a["network"]), ip_to_int(a["broadcast"])) for a in out
    )
    for (_, prev_end), (next_start, _) in zip(ranges, ranges[1:]):
        assert next_start > prev_end


def test_vlsm_too_small_base_rejected():
    with pytest.raises(InvalidInputError):
        vlsm_split("192.168.1.0", 24, [200, 100])

        
def test_vlsm_zero_hosts_rejected():
    with pytest.raises(InvalidInputError):
        vlsm_split("192.168.1.0", 24, [50, 0])