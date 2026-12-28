#!/usr/bin/env python3
"""Convert a province-clipped OSM PBF into Santiago Maps JSON + gzip.

Input must already be clipped to the Santiago de Cuba provincial boundary.
The script deliberately does not invent missing geometry or tags.
Requires: pip install osmium
"""
from __future__ import annotations
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import osmium

ROAD_TYPES = {
    "motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link",
    "secondary", "secondary_link", "tertiary", "tertiary_link", "unclassified",
    "residential", "living_street", "service", "road", "track"
}
POI_KEYS = {"amenity", "shop", "tourism", "healthcare", "office", "leisure", "public_transport", "historic"}

class DatasetHandler(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.elements = []
        self.invalid_ways = 0

    def way(self, way):
        tags = dict(way.tags)
        if tags.get("highway") not in ROAD_TYPES:
            return
        nodes = []
        geometry = []
        try:
            for node in way.nodes:
                if not node.location.valid():
                    self.invalid_ways += 1
                    return
                nodes.append(int(node.ref))
                geometry.append({"lon": float(node.location.lon), "lat": float(node.location.lat)})
        except (RuntimeError, ValueError):
            self.invalid_ways += 1
            return
        if len(geometry) < 2 or len(nodes) != len(geometry):
            self.invalid_ways += 1
            return
        self.elements.append({"type": "way", "id": int(way.id), "nodes": nodes, "geometry": geometry, "tags": tags})

    def node(self, node):
        tags = dict(node.tags)
        if not tags or not any(key in tags for key in POI_KEYS):
            return
        if not node.location.valid():
            return
        self.elements.append({
            "type": "node", "id": int(node.id),
            "lon": float(node.location.lon), "lat": float(node.location.lat), "tags": tags
        })


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("input_pbf", type=Path, help="Provincial clipped .osm.pbf")
    parser.add_argument("output_gz", type=Path, help="Output .json.gz")
    parser.add_argument("--osm-timestamp", default=None, help="Timestamp of source extract")
    args = parser.parse_args()
    if not args.input_pbf.is_file():
        raise SystemExit(f"Input PBF does not exist: {args.input_pbf}")

    handler = DatasetHandler()
    handler.apply_file(str(args.input_pbf), locations=True)
    roads = sum(1 for item in handler.elements if item["type"] == "way")
    places = len(handler.elements) - roads
    if roads == 0:
        raise SystemExit("No valid roads found. Refusing to create an empty dataset.")

    payload = {
        "format": "santiago-osm-json-v1",
        "province": "Santiago de Cuba",
        "osmTimestamp": args.osm_timestamp,
        "elements": handler.elements
    }
    args.output_gz.parent.mkdir(parents=True, exist_ok=True)
    with args.output_gz.open("wb") as raw:
        with gzip.GzipFile(fileobj=raw, mode="wb", compresslevel=9, mtime=0) as compressed:
            compressed.write(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))

    digest = hashlib.sha256(args.output_gz.read_bytes()).hexdigest()
    print(json.dumps({
        "output": str(args.output_gz), "roads": roads, "places": places,
        "invalid_ways_skipped": handler.invalid_ways,
        "compressed_bytes": args.output_gz.stat().st_size,
        "sha256": digest
    }, indent=2))

if __name__ == "__main__":
    main()
