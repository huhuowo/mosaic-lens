# SPDX-License-Identifier: MIT
"""Ordered search alphabets shared by the fixed and proportional matchers."""

import json
from pathlib import Path


# GB 2312 level one occupies rows 16–55, ending five slots before row 56.
COMMON = bytes(byte for i in range(3755) for byte in (0xB0 + i // 94, 0xA1 + i % 94)).decode("gb2312")
ASCII = "".join(map(chr, range(32, 127)))
MIXED = COMMON + ASCII + "，。！？、；：‘’“”（）【】《》…—·￥％＋－／～"
NUMERIC = "0123456789 .,+-/:()%#=$<>*，。：￥％"

_TABLES = {"mixed": MIXED, "ascii": ASCII, "numeric": NUMERIC}
# The offline page and the Python tools share one data file. Decode only JSON.
def _load_variants():
    line = Path(__file__).with_name("variants.js").read_text(encoding="utf-8").splitlines()[-1]
    return json.loads(line.removeprefix("globalThis.MosaicVariantData = ").removesuffix(";"))


_DATA = _load_variants()
_S2T, _T2S = _DATA["s2t"], _DATA["t2s"]


def variants(text: str) -> list[dict]:
    """Unihan relationships for the input, not additional pixel matches."""
    return [{"position": i, "char": c, "simplified": _T2S.get(c, ""), "traditional": _S2T.get(c, "")}
            for i, c in enumerate(text, 1) if c in _S2T or c in _T2S]


def _han_alphabet(kind: str) -> str:
    # Expand one step, preserving all original forms and multi-character alternatives.
    union = dict.fromkeys("".join(c + _S2T.get(c, "") + _T2S.get(c, "") for c in COMMON))
    first = _S2T if kind == "hant" else _T2S if kind == "hans" else {}
    # Prefer the distinct target on ties even if the mapping includes its source.
    preferred = "".join(first[c].replace(c, "") if c in first else c for c in COMMON) if first else ""
    return "".join(dict.fromkeys(preferred + "".join(union) + MIXED[len(COMMON):]))


_TABLES.update({kind: _han_alphabet(kind) for kind in ("han", "hans", "hant")})
ALPHABETS = tuple(_TABLES)


def alphabet(name: str) -> str:
    return _TABLES[name]
