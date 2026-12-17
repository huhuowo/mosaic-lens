# SPDX-License-Identifier: MIT
"""Build variants.js from the official Unicode 17.0.0 Unihan archive, offline.

Source: https://www.unicode.org/Public/17.0.0/ucd/Unihan.zip
Fields: https://www.unicode.org/reports/tr38/tr38-39.html#SCTC
Data license: https://www.unicode.org/license.txt (distribute LICENSE-UNICODE.txt)
Usage: python make_variants.py Unihan.zip -o variants.js
"""

import argparse
import hashlib
import io
import json
from pathlib import Path
import zipfile


# SHA-256 of the bytes downloaded from the versioned URL above.
ARCHIVE_SHA256 = "f7a48b2b545acfaa77b2d607ae28747404ce02baefee16396c5d2d7a8ef34b5e"
FIELDS = {"kTraditionalVariant": "s2t", "kSimplifiedVariant": "t2s"}


def build(archive: Path) -> dict[str, dict[str, str]]:
    raw = archive.read_bytes()
    if hashlib.sha256(raw).hexdigest() != ARCHIVE_SHA256:
        raise ValueError("Expected the official Unicode 17.0.0 Unihan.zip (SHA-256 mismatch)")
    with zipfile.ZipFile(io.BytesIO(raw), "r") as z:
        data = z.read("Unihan_Variants.txt").decode("utf-8")

    tables = {"s2t": {}, "t2s": {}}
    for line in data.splitlines():
        if not line or line.startswith("#"):
            continue
        source, field, values = line.split("\t")
        if field not in FIELDS:
            continue
        table = tables[FIELDS[field]]
        char = chr(int(source[2:], 16))
        variants = "".join(chr(int(code[2:], 16)) for code in values.split())
        # Keep order and any self-variant when another reading is possible.
        if variants != char:
            table[char] = variants
    return tables


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="Local Unicode 17.0.0 Unihan.zip")
    parser.add_argument("-o", "--output", type=Path, default=Path("variants.js"))
    args = parser.parse_args()
    if args.archive.resolve() == args.output.resolve():
        parser.error("Output path must differ from input archive")
    try:
        tables = build(args.archive)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    payload = json.dumps(tables, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    payload = (b"// SPDX-License-Identifier: Unicode-3.0\n"
               b"// Unicode 17.0.0 Unihan. See LICENSE-UNICODE.txt and tools/make_variants.py.\n"
               b"globalThis.MosaicVariantData = " + payload + b";\n")
    args.output.write_bytes(payload)
    for name, table in tables.items():
        multiple = sum(len(options) > 1 for options in table.values())
        print(f"{name}: {len(table)} entries, {multiple} with multiple candidates")
    print(f"{len(payload)} bytes, SHA-256 {hashlib.sha256(payload).hexdigest()}")


if __name__ == "__main__":
    main()
