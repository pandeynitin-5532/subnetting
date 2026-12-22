"""
Core Subnetting Engine
-----------------------
Computes network address, broadcast address, usable host range, and
subnet/host counts from an IP + CIDR prefix, using raw bitwise
operations (no lookup tables).

Also provides classful (A/B/C) analysis and VLSM splitting.
"""

from dataclasses import dataclass, field
from typing import List


class InvalidInputError(ValueError):
    """Raised when an IP address or CIDR prefix is malformed."""
    pass


def ip_to_int(ip: str) -> int:
    """Convert dotted-decimal IPv4 string to a 32-bit integer."""
    parts = ip.strip().split(".")
    if len(parts) != 4:
        raise InvalidInputError(f"'{ip}' is not a valid IPv4 address")

    result = 0
    for part in parts:
        if not part.isdigit():
            raise InvalidInputError(f"'{ip}' is not a valid IPv4 address")
        octet = int(part)
        if not (0 <= octet <= 255):
            raise InvalidInputError(f"Octet '{octet}' out of range (0-255)")
        result = (result << 8) | octet
    return result


def int_to_ip(value: int) -> str:
    """Convert a 32-bit integer back to dotted-decimal IPv4 string."""
    return ".".join(str((value >> shift) & 0xFF) for shift in (24, 16, 8, 0))


def cidr_to_mask_int(prefix: int) -> int:
    """Convert a CIDR prefix length (0-32) to a 32-bit mask integer."""
    if not (0 <= prefix <= 32):
        raise InvalidInputError(f"CIDR prefix must be 0-32, got {prefix}")
    if prefix == 0:
        return 0
    return (0xFFFFFFFF << (32 - prefix)) & 0xFFFFFFFF


def mask_to_cidr(mask: str) -> int:
    """Convert a dotted-decimal subnet mask string to a CIDR prefix length."""
    mask_int = ip_to_int(mask)
    binary = f"{mask_int:032b}"
    if "01" in binary:
        raise InvalidInputError(f"'{mask}' is not a contiguous subnet mask")
    return binary.count("1")


def parse_prefix(mask_or_cidr: str) -> int:
    """Accepts either '/26', '26', or '255.255.255.192' and returns CIDR int."""
    s = str(mask_or_cidr).strip()
    if s.startswith("/"):
        s = s[1:]
    if s.isdigit():
        return int(s)
    return mask_to_cidr(s)


@dataclass
class SubnetInfo:
    input_ip: str
    input_prefix: int
    ip_int: int
    mask_int: int
    network_int: int
    broadcast_int: int

    @property
    def network(self) -> str:
        return int_to_ip(self.network_int)

    @property
    def broadcast(self) -> str:
        return int_to_ip(self.broadcast_int)

    @property
    def mask(self) -> str:
        return int_to_ip(self.mask_int)

    @property
    def wildcard(self) -> str:
        return int_to_ip((~self.mask_int) & 0xFFFFFFFF)

    @property
    def total_addresses(self) -> int:
        return 2 ** (32 - self.input_prefix)

    @property
    def usable_hosts(self) -> int:
        if self.input_prefix >= 31:
            # /31 and /32 have no traditional broadcast/usable split
            return self.total_addresses
        return max(self.total_addresses - 2, 0)

    @property
    def first_host(self) -> str:
        if self.input_prefix >= 31:
            return self.network
        return int_to_ip(self.network_int + 1)

    @property
    def last_host(self) -> str:
        if self.input_prefix >= 31:
            return self.broadcast
        return int_to_ip(self.broadcast_int - 1)

    def subnets_from(self, base_prefix: int) -> int:
        """How many /input_prefix subnets fit inside a /base_prefix block."""
        if self.input_prefix < base_prefix:
            raise InvalidInputError(
                "Target prefix must be >= base prefix to subdivide"
            )
        return 2 ** (self.input_prefix - base_prefix)

    def to_dict(self) -> dict:
        return {
            "input": f"{self.input_ip}/{self.input_prefix}",
            "ip": self.input_ip,
            "prefix": self.input_prefix,
            "mask": self.mask,
            "wildcard": self.wildcard,
            "network": self.network,
            "broadcast": self.broadcast,
            "first_host": self.first_host,
            "last_host": self.last_host,
            "usable_hosts": self.usable_hosts,
            "total_addresses": self.total_addresses,
        }


def calculate_subnet(ip: str, mask_or_cidr) -> SubnetInfo:
    """
    Main entry point. Give it an IP and a mask/CIDR (either '26', '/26',
    or '255.255.255.192') and get back a fully computed SubnetInfo.
    """
    ip_int = ip_to_int(ip)
    prefix = parse_prefix(mask_or_cidr)
    mask_int = cidr_to_mask_int(prefix)

    network_int = ip_int & mask_int
    broadcast_int = network_int | (~mask_int & 0xFFFFFFFF)

    return SubnetInfo(
        input_ip=ip,
        input_prefix=prefix,
        ip_int=ip_int,
        mask_int=mask_int,
        network_int=network_int,
        broadcast_int=broadcast_int,
    )


# ---------------------------------------------------------------------------
# Classful analysis (legacy Class A/B/C)
# ---------------------------------------------------------------------------

def classful_info(ip: str) -> dict:
    """Return legacy classful class + default mask for an IP address."""
    first_octet = ip_to_int(ip) >> 24

    if 0 <= first_octet <= 127:
        cls, default_prefix = "A", 8
    elif 128 <= first_octet <= 191:
        cls, default_prefix = "B", 16
    elif 192 <= first_octet <= 223:
        cls, default_prefix = "C", 24
    elif 224 <= first_octet <= 239:
        cls, default_prefix = "D (Multicast)", None
    else:
        cls, default_prefix = "E (Reserved)", None

    return {
        "class": cls,
        "default_prefix": default_prefix,
        "default_mask": int_to_ip(cidr_to_mask_int(default_prefix))
        if default_prefix
        else None,
    }


# ---------------------------------------------------------------------------
# VLSM: split a base network into subnets sized for given host requirements
# ---------------------------------------------------------------------------

def _prefix_for_hosts(required_hosts: int) -> int:
    """Smallest prefix length that accommodates required_hosts usable hosts."""
    needed = required_hosts + 2  # network + broadcast
    bits = 0
    while (2 ** bits) < needed:
        bits += 1
    return 32 - bits


def vlsm_split(base_ip: str, base_prefix: int, host_requirements: List[int]) -> List[dict]:
    """
    Given a base network and a list of required host counts (largest first
    is recommended but not required — this function sorts descending
    internally per VLSM best practice), allocate the smallest subnet that
    satisfies each requirement, packing them contiguously.
    """
    base = calculate_subnet(base_ip, base_prefix)
    if any(h < 1 for h in host_requirements):
      raise InvalidInputError("Each host requirement must be at least 1")
    cursor = base.network_int

    # VLSM convention: allocate largest requirements first to avoid fragmentation
    order = sorted(range(len(host_requirements)),
                    key=lambda i: host_requirements[i], reverse=True)

    results = [None] * len(host_requirements)
    limit = base.broadcast_int

    for idx in order:
        hosts = host_requirements[idx]
        prefix = _prefix_for_hosts(hosts)
        block_size = 2 ** (32 - prefix)

        # Align cursor to block boundary
        if cursor % block_size != 0:
            cursor = ((cursor // block_size) + 1) * block_size

        if cursor + block_size - 1 > limit:
            raise InvalidInputError(
                f"Base network {base_ip}/{base_prefix} is too small to fit "
                f"all requested host allocations"
            )

        subnet = calculate_subnet(int_to_ip(cursor), prefix)
        results[idx] = {
            "requested_hosts": hosts,
            **subnet.to_dict(),
        }
        cursor += block_size

    return results
