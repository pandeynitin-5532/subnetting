import pytest
from supernet import summarize
from ipv6_subnet import split_v6


def test_four_c_classes_merge_exactly():
    r = summarize(["192.168.0.0/24", "192.168.1.0/24", "192.168.2.0/24", "192.168.3.0/24"])
    assert r["supernet"] == "192.168.0.0/22" and r["exact"] and r["extra_addresses"] == 0


def test_gap_reports_extra_addresses():
    r = summarize(["10.0.0.0/24", "10.0.2.0/24"])
    assert r["supernet"] == "10.0.0.0/22" and not r["exact"]
    assert r["extra_addresses"] == 512


def test_single_network():
    assert summarize(["10.1.2.0/24"])["supernet"] == "10.1.2.0/24"


@pytest.mark.parametrize("bad", [[], ["abc"], ["2001:db8::/32"]])
def test_supernet_invalid(bad):
    with pytest.raises(ValueError):
        summarize(bad)


def test_v6_split_48_to_64():
    r = split_v6("2001:db8::/48", 64)
    assert r["total_subnets"] == "65536" and r["subnets"][1]["cidr"] == "2001:db8:0:1::/64"
    assert len(r["subnets"]) == 16


@pytest.mark.parametrize("net,p", [("2001:db8::/48", 48), ("2001:db8::/48", 129), ("10.0.0.0/8", 16)])
def test_v6_invalid(net, p):
    with pytest.raises(ValueError):
        split_v6(net, p)