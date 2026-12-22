"""IPv4 <-> IPv6 converter: mapped, 6to4 and NAT64 forms, plus IPv6 analysis."""
import ipaddress

NAT64 = ipaddress.ip_network("64:ff9b::/96")
ULA = ipaddress.ip_network("fc00::/7")
DOC = ipaddress.ip_network("2001:db8::/32")


def _v6(n: int) -> str:
    return ipaddress.IPv6Address(n).exploded


def _from_v4(ip):
    n = int(ip)
    hi, lo = n >> 16, n & 0xFFFF
    forms = [
        ("IPv4-mapped", f"::ffff:{hi:x}:{lo:x}", _v6((0xFFFF << 32) | n),
         "Lets IPv6 sockets represent an IPv4 host"),
        ("6to4", f"2002:{hi:x}:{lo:x}::/48", _v6((0x2002 << 112) | (n << 80)),
         "Prefix 2002::/16 + the IPv4 address (deprecated)"),
        ("NAT64", f"64:ff9b::{hi:x}:{lo:x}", _v6((0x0064FF9B << 96) | n),
         "Well-known prefix 64:ff9b::/96 + the IPv4 address"),
    ]
    return {
        "input": str(ip),
        "version": 4,
        "binary": ".".join(f"{o:08b}" for o in ip.packed),
        "hex": f"{hi:04x}:{lo:04x}",
        "conversions": [
            {"name": a, "compressed": b, "expanded": c, "note": d}
            for a, b, c, d in forms
        ],
    }


def _classify(ip):
    if ip.is_unspecified:
        return "Unspecified (::)"
    if ip.is_loopback:
        return "Loopback (::1)"
    if ip.is_multicast:
        return "Multicast (ff00::/8)"
    if ip.is_link_local:
        return "Link-local (fe80::/10)"
    if ip in ULA:
        return "Unique local (fc00::/7)"
    if ip in DOC:
        return "Documentation (2001:db8::/32)"
    return "Global unicast"


def _from_v6(ip):
    n = int(ip)
    v4 = ip.ipv4_mapped or ip.sixtofour
    if v4 is None and ip in NAT64:
        v4 = ipaddress.IPv4Address(n & 0xFFFFFFFF)
    return {
        "input": str(ip),
        "version": 6,
        "compressed": ip.compressed,
        "expanded": ip.exploded,
        "binary": ":".join(f"{(n >> s) & 0xFFFF:016b}" for s in range(112, -1, -16)),
        "type": _classify(ip),
        "embedded_ipv4": str(v4) if v4 else None,
    }


def convert(address: str) -> dict:
    text = (address or "").strip()
    if not text:
        raise ValueError("Enter an IPv4 or IPv6 address")
    try:
        ip = ipaddress.ip_address(text)
    except ValueError:
        raise ValueError(f"'{text}' is not a valid IPv4 or IPv6 address")
    return _from_v4(ip) if ip.version == 4 else _from_v6(ip)