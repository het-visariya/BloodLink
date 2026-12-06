#!/usr/bin/env python3
"""Import banks from a CSV into the same JSON schema used by banks_maharashtra.json.

Expected CSV columns: name, type, city, address, latitude, longitude, phone
Rows without valid coordinates are skipped and printed to stderr.

Usage:
    python import_banks.py input.csv > banks.json

This makes no network calls. The output source field is "data.gov.in" and an
attribution field is included for compliance with the Government of India
Open Data License.
"""
import csv
import json
import re
import sys


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def main():
    if len(sys.argv) < 2:
        print("Usage: python import_banks.py <input.csv>", file=sys.stderr)
        sys.exit(1)

    path = sys.argv[1]
    banks = []
    skipped = []
    with open(path, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        for i, row in enumerate(reader, start=2):  # row 1 is header
            try:
                lat = float(row.get("latitude", "").strip())
                lng = float(row.get("longitude", "").strip())
            except (ValueError, AttributeError):
                skipped.append(f"Row {i}: invalid coordinates -> {row}")
                continue
            if not (15.6 <= lat <= 22.1 and 72.6 <= lng <= 80.9):
                skipped.append(f"Row {i}: coordinates outside Maharashtra bounds -> {row}")
                continue
            name = (row.get("name") or "").strip()
            if not name:
                skipped.append(f"Row {i}: missing name -> {row}")
                continue
            banks.append({
                "key": slugify(name),
                "name": name,
                "type": (row.get("type") or "Private").strip(),
                "city": (row.get("city") or "").strip(),
                "address": (row.get("address") or "").strip(),
                "latitude": lat,
                "longitude": lng,
                "contactPhone": (row.get("phone") or "").strip(),
                "sizeTier": "medium",
                "source": "data.gov.in",
                "attribution": "Government of India Blood Bank Directory, Open Government Data License",
                "license": "",
            })

    for s in skipped:
        print(f"SKIPPED: {s}", file=sys.stderr)

    # Validate no duplicates
    names = [b["name"] for b in banks]
    dupes = [n for n in names if names.count(n) > 1]
    if dupes:
        print(f"WARNING: duplicate names: {set(dupes)}", file=sys.stderr)

    json.dump(banks, sys.stdout, indent=2, ensure_ascii=False)
    print()  # trailing newline
    print(f"Imported {len(banks)} banks, skipped {len(skipped)} rows.", file=sys.stderr)


if __name__ == "__main__":
    main()
