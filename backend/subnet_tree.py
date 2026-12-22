"""
Subnet Tree
-----------
Splits a block into two halves (for the click-to-split tree) and maps a
VLSM plan onto the tree, marking every block as allocated, free or split.
"""

from typing import List, Optional

from subnet_engine import (
    InvalidInputError,
    calculate_subnet,
    int_to_ip,
    ip_to_int,
    vlsm_split,
)


def _node(network_int: int, prefix: int) -> dict:
    info = calculate_subnet(int_to_ip(network_int), prefix)
    return {
        "cidr": f"{info.network}/{prefix}",
        "network": info.network,
        "prefix": prefix,
        "broadcast": info.broadcast,
        "first_host": info.first_host,
        "last_host": info.last_host,
        "usable_hosts": info.usable_hosts,
        "total_addresses": info.total_addresses,
    }


# ---------- click-to-split ----------

def split_block(ip: str, prefix) -> dict:
    """Split a block into its two equal halves (one prefix bit longer)."""
    base = calculate_subnet(ip, prefix)
    if base.input_prefix >= 32:
        raise InvalidInputError("A /32 is a single address and cannot be split")

    child_prefix = base.input_prefix + 1
    half = 2 ** (32 - child_prefix)
    return {
        "parent": _node(base.network_int, base.input_prefix),
        "children": [
            _node(base.network_int, child_prefix),
            _node(base.network_int + half, child_prefix),
        ],
    }


# ---------- allocation tree ----------

def _clean_allocations(base, allocations: List[dict]) -> List[dict]:
    cleaned = []
    for a in allocations:
        info = calculate_subnet(a["network"], a["prefix"])
        if info.network_int != ip_to_int(a["network"]):
            raise InvalidInputError(
                f"{a['network']}/{info.input_prefix} does not start on a block boundary"
            )
        if info.network_int < base.network_int or info.broadcast_int > base.broadcast_int:
            raise InvalidInputError(
                f"{a['network']}/{info.input_prefix} is outside the base network"
            )
        cleaned.append({
            "start": info.network_int,
            "end": info.broadcast_int,
            "prefix": info.input_prefix,
            "label": a.get("label"),
            "requested_hosts": a.get("requested_hosts"),
        })

    cleaned.sort(key=lambda x: x["start"])
    for prev, nxt in zip(cleaned, cleaned[1:]):
        if nxt["start"] <= prev["end"]:
            raise InvalidInputError(
                f"Allocations overlap: {int_to_ip(prev['start'])}/{prev['prefix']} "
                f"and {int_to_ip(nxt['start'])}/{nxt['prefix']}"
            )
    return cleaned


def _build(start: int, prefix: int, allocs: List[dict]) -> dict:
    size = 2 ** (32 - prefix)
    end = start + size - 1
    node = _node(start, prefix)

    inside = [a for a in allocs if a["start"] <= end and a["end"] >= start]

    if not inside:
        node.update(status="free", children=[])
        return node

    exact = next(
        (a for a in inside if a["start"] == start and a["prefix"] == prefix), None
    )
    if exact:
        requested: Optional[int] = exact["requested_hosts"]
        wasted = (
            max(node["usable_hosts"] - requested, 0) if requested is not None else None
        )
        node.update(
            status="allocated",
            label=exact["label"],
            requested_hosts=requested,
            wasted_hosts=wasted,
            children=[],
        )
        return node

    half = size // 2
    node["status"] = "split"
    node["children"] = [
        _build(start, prefix + 1, inside),
        _build(start + half, prefix + 1, inside),
    ]
    return node


def _leaves(node: dict, out: list) -> None:
    if node["status"] == "split":
        for child in node["children"]:
            _leaves(child, out)
    else:
        out.append(node)


def allocation_tree(base_ip: str, base_prefix, allocations: List[dict]) -> dict:
    """
    allocations: [{"network": "10.0.0.0", "prefix": 25,
                   "label": "Sales", "requested_hosts": 100}, ...]
    Returns the tree plus a usage summary.
    """
    base = calculate_subnet(base_ip, base_prefix)
    cleaned = _clean_allocations(base, allocations)
    root = _build(base.network_int, base.input_prefix, cleaned)

    leaves: list = []
    _leaves(root, leaves)
    allocated = [n for n in leaves if n["status"] == "allocated"]
    free = [n for n in leaves if n["status"] == "free"]

    requested_total = sum(n["requested_hosts"] or 0 for n in allocated)
    summary = {
        "total_addresses": base.total_addresses,
        "allocated_addresses": sum(n["total_addresses"] for n in allocated),
        "free_addresses": sum(n["total_addresses"] for n in free),
        "requested_hosts": requested_total,
        "wasted_hosts": sum(n["wasted_hosts"] or 0 for n in allocated),
        "utilization_percent": round(requested_total / base.total_addresses * 100, 1),
    }
    return {
        "base": f"{base.network}/{base.input_prefix}",
        "tree": root,
        "summary": summary,
    }


def allocation_tree_from_vlsm(
    base_ip: str,
    base_prefix,
    host_requirements: List[int],
    labels: Optional[List[str]] = None,
) -> dict:
    """Run VLSM, then show the result on the tree."""
    results = vlsm_split(base_ip, int(base_prefix), host_requirements)
    allocations = []
    for i, r in enumerate(results):
        label = labels[i] if labels and i < len(labels) and labels[i] else f"Subnet {i + 1}"
        allocations.append({
            "network": r["network"],
            "prefix": r["prefix"],
            "requested_hosts": r["requested_hosts"],
            "label": label,
        })
    return allocation_tree(base_ip, base_prefix, allocations)