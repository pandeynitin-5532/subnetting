import pytest
from header_analyzer import analyze_header, sample_header


def test_sample_header_is_valid():
    result = analyze_header(sample_header())
    assert result["checksum_valid"] is True
    assert result["header_bytes"] == 20
    assert result["protocol"] == "TCP"


def test_fields_parsed_correctly():
    result = analyze_header(sample_header())
    values = {f["name"]: f["value"] for f in result["fields"]}
    assert values["Version"] == 4
    assert values["IHL"] == 5
    assert values["TTL"] == 64
    assert values["Source IP"] == "192.168.10.130"
    assert values["Destination IP"] == "192.168.10.191"


def test_corrupted_header_fails_checksum():
    hex_str = sample_header()
    # change one hex digit in the source IP
    corrupted = hex_str[:26] + ("0" if hex_str[26] != "0" else "1") + hex_str[27:]
    assert analyze_header(corrupted)["checksum_valid"] is False


def test_spaces_in_hex_are_allowed():
    h = sample_header()
    spaced = " ".join(h[i:i + 2] for i in range(0, len(h), 2))
    assert analyze_header(spaced)["checksum_valid"] is True


def test_empty_input_rejected():
    with pytest.raises(ValueError):
        analyze_header("")


def test_odd_length_hex_rejected():
    with pytest.raises(ValueError):
        analyze_header("450")


def test_too_short_rejected():
    with pytest.raises(ValueError):
        analyze_header("4500001400")


def test_non_ipv4_rejected():
    # first nibble 6 = IPv6
    with pytest.raises(ValueError):
        analyze_header("6" + sample_header()[1:])