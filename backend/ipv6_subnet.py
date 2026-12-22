"""Split an IPv6 prefix into smaller subnets (lists only the first few)."""
import ipaddress
from itertools import islice


def split_v6(network, new_prefix, limit=16):
    try:
        net = ipaddress.ip_network((network or "").strip(), strict=False)
    except ValueError:
        raise ValueError(f"'{network}' is not a valid IPv6 network")
    if net.version != 6:
        raise ValueError("Enter an IPv6 network such as 2001:db8::/32")
    try:
        new_prefix = int(new_prefix)
    except (TypeError, ValueError):
        raise ValueError("New prefix must be a whole number")
    if not net.prefixlen < new_prefix <= 128:
        raise ValueError(f"New prefix must be between /{net.prefixlen + 1} and /128")

    subs = islice(net.subnets(new_prefix=new_prefix), limit)
    return {
        "network": str(net),
        "new_prefix": new_prefix,
        "total_subnets": str(2 ** (new_prefix - net.prefixlen)),   # string: can exceed JS precision
        "addresses_per_subnet": str(2 ** (128 - new_prefix)),
        "shown": limit,
        "subnets": [
            {"cidr": str(s), "first": str(s.network_address), "last": str(s.broadcast_address)}
            for s in subs
        ],
    }