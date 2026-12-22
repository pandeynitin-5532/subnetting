"""Route summarization: merge networks, and find the smallest single supernet."""
import ipaddress


def summarize(cidrs):
    nets = []
    for c in cidrs:
        c = c.strip()
        if not c:
            continue
        try:
            n = ipaddress.ip_network(c, strict=False)
        except ValueError:
            raise ValueError(f"'{c}' is not a valid network")
        if n.version != 4:
            raise ValueError(f"'{c}' is not IPv4")
        nets.append(n)
    if not nets:
        raise ValueError("Enter at least one network, one per line")

    collapsed = list(ipaddress.collapse_addresses(nets))
    lo = min(int(n.network_address) for n in nets)
    hi = max(int(n.broadcast_address) for n in nets)

    p = 32
    while (lo >> (32 - p)) != (hi >> (32 - p)):
        p -= 1
    base = (lo >> (32 - p)) << (32 - p) if p else 0
    supernet = ipaddress.IPv4Network((base, p))

    covered = sum(n.num_addresses for n in collapsed)
    return {
        "inputs": [str(n) for n in nets],
        "minimal": [str(n) for n in collapsed],
        "supernet": str(supernet),
        "common_bits": format(lo, "032b")[:p],
        "prefix": p,
        "covered_addresses": covered,
        "supernet_addresses": supernet.num_addresses,
        "extra_addresses": supernet.num_addresses - covered,
        "exact": len(collapsed) == 1,
    }