from scapy.all import IP

PROTOCOLS = {1: "ICMP", 2: "IGMP", 6: "TCP", 17: "UDP", 41: "IPv6", 89: "OSPF"}


def _checksum_ok(header: bytes) -> bool:
    if len(header) % 2:
        header += b"\x00"
    total = sum((header[i] << 8) | header[i + 1] for i in range(0, len(header), 2))
    while total >> 16:
        total = (total & 0xFFFF) + (total >> 16)
    return total == 0xFFFF


def analyze_header(hex_str: str) -> dict:
    cleaned = "".join(c for c in (hex_str or "") if c in "0123456789abcdefABCDEF")
    if not cleaned:
        raise ValueError("Paste the header as hex bytes")
    if len(cleaned) % 2:
        raise ValueError("Hex has an odd number of digits")

    data = bytes.fromhex(cleaned)
    if len(data) < 20:
        raise ValueError("An IPv4 header is at least 20 bytes (40 hex digits)")
    if data[0] >> 4 != 4:
        raise ValueError("Version nibble is not 4, so this is not an IPv4 header")

    ihl = data[0] & 0x0F
    if ihl < 5:
        raise ValueError("IHL is below 5, which is invalid")
    header_len = ihl * 4
    if len(data) < header_len:
        raise ValueError(f"IHL says {header_len} bytes but only {len(data)} were given")

    pkt = IP(data)
    flags = int(pkt.flags)
    flag_names = [n for n, bit in (("Reserved", 4), ("DF", 2), ("MF", 1)) if flags & bit]

    fields = [
        {"name": "Version", "bits": 4, "value": pkt.version, "note": "IPv4"},
        {"name": "IHL", "bits": 4, "value": pkt.ihl, "note": f"{header_len} bytes"},
        {"name": "DSCP", "bits": 6, "value": pkt.tos >> 2, "note": "service class"},
        {"name": "ECN", "bits": 2, "value": pkt.tos & 3, "note": "congestion bits"},
        {"name": "Total length", "bits": 16, "value": pkt.len, "note": "header + payload"},
        {"name": "Identification", "bits": 16, "value": pkt.id, "note": "fragment group id"},
        {"name": "Flags", "bits": 3, "value": flags, "note": ", ".join(flag_names) or "none"},
        {"name": "Fragment offset", "bits": 13, "value": pkt.frag, "note": f"{pkt.frag * 8} bytes"},
        {"name": "TTL", "bits": 8, "value": pkt.ttl, "note": "hops left"},
        {"name": "Protocol", "bits": 8, "value": pkt.proto,
         "note": PROTOCOLS.get(pkt.proto, "other")},
        {"name": "Header checksum", "bits": 16, "value": f"0x{pkt.chksum:04x}", "note": ""},
        {"name": "Source IP", "bits": 32, "value": pkt.src, "note": ""},
        {"name": "Destination IP", "bits": 32, "value": pkt.dst, "note": ""},
    ]
    if ihl > 5:
        fields.append({"name": "Options", "bits": (ihl - 5) * 32,
                       "value": data[20:header_len].hex(), "note": "variable"})

    return {
        "fields": fields,
        "header_bytes": header_len,
        "checksum_valid": _checksum_ok(data[:header_len]),
        "protocol": PROTOCOLS.get(pkt.proto, str(pkt.proto)),
    }


def sample_header() -> str:
    raw = bytes(IP(src="192.168.10.130", dst="192.168.10.191",
                   ttl=64, id=54321, flags="DF", proto=6))
    return raw[:20].hex()