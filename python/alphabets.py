# SPDX-License-Identifier: MIT
"""Ordered search alphabets shared by the fixed and proportional matchers."""

# GB 2312 level one occupies rows 16–55, ending five slots before row 56.
COMMON = bytes(byte for i in range(3755) for byte in (0xB0 + i // 94, 0xA1 + i % 94)).decode("gb2312")
ASCII = "".join(map(chr, range(32, 127)))
MIXED = COMMON + ASCII + "，。！？、；：‘’“”（）【】《》…—·￥％＋－／～"
NUMERIC = "0123456789 .,+-/:()%#=$<>*，。：￥％"

_TABLES = {"mixed": MIXED, "ascii": ASCII, "numeric": NUMERIC}
ALPHABETS = tuple(_TABLES)


def alphabet(name: str) -> str:
    return _TABLES[name]
