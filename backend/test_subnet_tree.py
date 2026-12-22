import pytest
from subnet_engine import InvalidInputError
from subnet_tree import allocation_tree, allocation_tree_from_vlsm, split_block


def flatten(node, out=None):
    out = [] if out is None else out
    out.append(node)
    for c in node["children"]:
        flatten(c, out)
    return out


# ---------- split ----------

def test_split_slash_24():
    r = split_block("192.168.1.0", 24)
    assert [c["cidr"] for c in r["children"]] == [
        "192.168.1.0/25",
        "192.168.1.128/25",
    ]
    assert r["children"][0]["usable_hosts"] == 126


def test_split_normalises_host_ip():
    r = split_block("192.168.1.77", 24)
    assert r["parent"]["cidr"] == "192.168.1.0/24"


def test_split_slash_31_gives_two_slash_32():
    r = split_block("10.0.0.0", 31)
    assert [c["cidr"] for c in r["children"]] == ["10.0.0.0/32", "10.0.0.1/32"]


def test_split_slash_32_rejected():
    with pytest.raises(InvalidInputError):
        split_block("10.0.0.1", 32)


# ---------- allocation tree ----------

def test_classic_vlsm_tree():
    r = allocation_tree_from_vlsm(
        "192.168.1.0", 24, [100, 50, 20, 10], ["Sales", "HR", "IT", "Lab"]
    )
    nodes = flatten(r["tree"])
    allocated = {n["cidr"]: n for n in nodes if n["status"] == "allocated"}

    assert set(allocated) == {
        "192.168.1.0/25",
        "192.168.1.128/26",
        "192.168.1.192/27",
        "192.168.1.224/28",
    }
    assert allocated["192.168.1.0/25"]["label"] == "Sales"
    assert allocated["192.168.1.0/25"]["wasted_hosts"] == 26
    assert allocated["192.168.1.224/28"]["label"] == "Lab"

    free = [n["cidr"] for n in nodes if n["status"] == "free"]
    assert free == ["192.168.1.240/28"]


def test_summary_numbers():
    s = allocation_tree_from_vlsm("192.168.1.0", 24, [100, 50, 20, 10])["summary"]
    assert s["total_addresses"] == 256
    assert s["allocated_addresses"] == 240
    assert s["free_addresses"] == 16
    assert s["requested_hosts"] == 180
    assert s["wasted_hosts"] == 52
    assert s["utilization_percent"] == 70.3


def test_default_labels():
    r = allocation_tree_from_vlsm("192.168.1.0", 24, [100, 50])
    labels = [n["label"] for n in flatten(r["tree"]) if n["status"] == "allocated"]
    assert labels == ["Subnet 1", "Subnet 2"]


def test_no_allocations_is_one_free_block():
    r = allocation_tree("10.0.0.0", 24, [])
    assert r["tree"]["status"] == "free"
    assert r["tree"]["children"] == []
    assert r["summary"]["free_addresses"] == 256


def test_whole_base_allocated():
    r = allocation_tree(
        "10.0.0.0", 24, [{"network": "10.0.0.0", "prefix": 24, "requested_hosts": 200}]
    )
    assert r["tree"]["status"] == "allocated"
    assert r["summary"]["free_addresses"] == 0


def test_overlapping_allocations_rejected():
    with pytest.raises(InvalidInputError):
        allocation_tree("10.0.0.0", 24, [
            {"network": "10.0.0.0", "prefix": 24},
            {"network": "10.0.0.0", "prefix": 25},
        ])


def test_allocation_outside_base_rejected():
    with pytest.raises(InvalidInputError):
        allocation_tree("10.0.0.0", 24, [{"network": "10.0.1.0", "prefix": 25}])


def test_misaligned_allocation_rejected():
    with pytest.raises(InvalidInputError):
        allocation_tree("10.0.0.0", 24, [{"network": "10.0.0.64", "prefix": 25}])


def test_free_and_allocated_cover_whole_base():
    r = allocation_tree_from_vlsm("10.0.0.0", 16, [500, 200, 100, 60, 30, 10, 2])
    leaves = [n for n in flatten(r["tree"]) if n["status"] != "split"]
    assert sum(n["total_addresses"] for n in leaves) == 2 ** 16