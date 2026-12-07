#!/usr/bin/env python3
"""Geocode bank addresses missing coordinates using Geoapify.

Usage:
    python scripts/geocode_banks.py [--input needs_geocoding.csv] [--max 200]

Reads a CSV with columns: name, address, city, district, pincode.
Geocodes each row via Geoapify, caches results in data/geocode_cache.json,
and writes geocoded.csv (success) and failed.csv (failures).

Requires GEOAPIFY_API_KEY in the environment.

Throttle: 4 requests per second.
Cap: 200 rows per run (configurable with --max).
Maharashtra bounds: lat 15.6–22.1, lng 72.6–80.9.
Minimum confidence: rank.confidence >= 0.6.
"""

import argparse
import csv
import json
import os
import sys
import time
from pathlib import Path

try:
    import httpx
except ImportError:
    print("pip install httpx")
    sys.exit(1)

GEOCODE_URL = "https://api.geoapify.com/v1/geocode/search"
MH_LAT_MIN, MH_LAT_MAX = 15.6, 22.1
MH_LNG_MIN, MH_LNG_MAX = 72.6, 80.9
MIN_CONFIDENCE = 0.6

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
CACHE_PATH = DATA_DIR / "geocode_cache.json"


def load_cache() -> dict:
    if CACHE_PATH.exists():
        with open(CACHE_PATH) as f:
            return json.load(f)
    return {}


def save_cache(cache: dict):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with open(CACHE_PATH, "w") as f:
        json.dump(cache, f, indent=2)


def cache_key(text: str) -> str:
    return text.strip().lower()


def geocode_one(client: httpx.Client, api_key: str, text: str) -> dict | None:
    """Call Geoapify geocode/search. Returns the first valid result or None."""
    params = {
        "text": text,
        "filter": "countrycode:in",
        "limit": "1",
        "apiKey": api_key,
    }
    try:
        r = client.get(GEOCODE_URL, params=params, timeout=10)
        if r.status_code != 200:
            return None
        data = r.json()
        features = data.get("features", [])
        if not features:
            return None
        props = features[0].get("properties", {})
        lat = props.get("lat")
        lon = props.get("lon")
        rank = props.get("rank", {})
        confidence = rank.get("confidence", 0)

        if lat is None or lon is None:
            return None
        if not (MH_LAT_MIN <= lat <= MH_LAT_MAX and MH_LNG_MIN <= lon <= MH_LNG_MAX):
            return None
        if confidence < MIN_CONFIDENCE:
            return None

        return {
            "latitude": lat,
            "longitude": lon,
            "confidence": confidence,
            "match_type": rank.get("match_type", "unknown"),
            "geocodeSource": "geoapify",
            "formatted": props.get("formatted", ""),
        }
    except Exception as e:
        print(f"  Error: {e}")
        return None


def main():
    parser = argparse.ArgumentParser(description="Geocode bank addresses via Geoapify")
    parser.add_argument("--input", default="needs_geocoding.csv", help="Input CSV file")
    parser.add_argument("--max", type=int, default=200, help="Max rows per run")
    args = parser.parse_args()

    api_key = os.environ.get("GEOAPIFY_API_KEY", "")
    if not api_key:
        print("ERROR: GEOAPIFY_API_KEY not set in environment.")
        sys.exit(1)

    input_path = Path(args.input)
    if not input_path.exists():
        print(f"ERROR: Input file {input_path} not found.")
        sys.exit(1)

    cache = load_cache()
    rows = []
    with open(input_path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            rows.append(row)

    print(f"Loaded {len(rows)} rows from {input_path}")
    rows = rows[:args.max]
    print(f"Processing up to {len(rows)} rows")

    geocoded = []
    failed = []
    client = httpx.Client()
    calls_made = 0

    for i, row in enumerate(rows):
        name = row.get("name", "").strip()
        address = row.get("address", "").strip()
        city = row.get("city", "").strip()
        district = row.get("district", "").strip()
        pincode = row.get("pincode", "").strip()

        # Skip rows that already have valid coordinates
        try:
            existing_lat = float(row.get("latitude", 0))
            existing_lng = float(row.get("longitude", 0))
            if (MH_LAT_MIN <= existing_lat <= MH_LAT_MAX and
                    MH_LNG_MIN <= existing_lng <= MH_LNG_MAX):
                row["geocodeSource"] = "existing"
                row["confidence"] = 1.0
                geocoded.append(row)
                print(f"  [{i+1}/{len(rows)}] {name}: already has valid coordinates")
                continue
        except (ValueError, TypeError):
            pass

        # Primary query
        primary_text = f"{name}, {address}, {city}, {pincode}, Maharashtra, India"
        ck = cache_key(primary_text)

        if ck in cache:
            result = cache[ck]
            if result:
                row.update(result)
                geocoded.append(row)
                print(f"  [{i+1}/{len(rows)}] {name}: cached ({result['confidence']:.2f})")
            else:
                # Cached failure
                row["failure_reason"] = "cached: no result"
                failed.append(row)
                print(f"  [{i+1}/{len(rows)}] {name}: cached failure")
            continue

        # Throttle: 4 req/s
        if calls_made > 0 and calls_made % 4 == 0:
            time.sleep(1.0)

        print(f"  [{i+1}/{len(rows)}] {name}: geocoding...", end=" ")
        result = geocode_one(client, api_key, primary_text)
        calls_made += 1

        if result is None:
            # Fallback query: address + pincode only
            fallback_text = f"{address}, {pincode}, Maharashtra, India"
            fk = cache_key(fallback_text)
            if fk in cache:
                result = cache[fk]
            else:
                if calls_made % 4 == 0:
                    time.sleep(1.0)
                result = geocode_one(client, api_key, fallback_text)
                calls_made += 1
                cache[fk] = result

        cache[ck] = result

        if result:
            row.update(result)
            geocoded.append(row)
            print(f"OK ({result['confidence']:.2f})")
        else:
            row["failure_reason"] = "no result above confidence threshold or outside Maharashtra"
            failed.append(row)
            print("FAILED")

    client.close()
    save_cache(cache)

    # Write output CSVs
    if geocoded:
        out_path = Path("geocoded.csv")
        fieldnames = list(geocoded[0].keys())
        with open(out_path, "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(geocoded)
        print(f"\nWrote {len(geocoded)} rows to {out_path}")

    if failed:
        out_path = Path("failed.csv")
        fieldnames = list(failed[0].keys())
        with open(out_path, "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(failed)
        print(f"Wrote {len(failed)} rows to {out_path}")

    print(f"\nSummary: {len(geocoded)} geocoded, {len(failed)} failed, {calls_made} API calls")


if __name__ == "__main__":
    main()
