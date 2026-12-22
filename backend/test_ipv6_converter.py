import pytest
from ipv6_converter import convert


def test_v4_mapped():
    r = convert("192.168.1.1")
    assert r["conversions"][0]["compressed"] == "::ffff:c0a8:101"
    assert r["conversions"][2]["compressed"] == "64:ff9b::c0a8:101"


def test_v6_mapped_extracts_v4():
    assert convert("::ffff:192.168.1.1")["embedded_ipv4"] == "192.168.1.1"


def test_nat64_extracts_v4():
    assert convert("64:ff9b::c0a8:101")["embedded_ipv4"] == "192.168.1.1"


def test_6to4_extracts_v4():
    assert convert("2002:c0a8:101::1")["embedded_ipv4"] == "192.168.1.1"


@pytest.mark.parametrize("addr,kind", [
    ("::1", "Loopback"), ("fe80::1", "Link-local"), ("fd00::1", "Unique local"),
    ("ff02::1", "Multicast"), ("2001:db8::1", "Documentation"),
])
def test_types(addr, kind):
    assert kind in convert(addr)["type"]


@pytest.mark.parametrize("bad", ["", "999.1.1.1", "gggg::1", "1.2.3"])
def test_invalid(bad):
    with pytest.raises(ValueError):
        convert(bad)