#!/usr/bin/env python3
"""Create the GitHub-raw manifest for a built Santiago Maps dataset."""
import argparse, hashlib, json
from pathlib import Path

p = argparse.ArgumentParser()
p.add_argument("dataset", type=Path)
p.add_argument("owner")
p.add_argument("repo")
p.add_argument("version")
p.add_argument("--osm-timestamp", default=None)
p.add_argument("--output", type=Path, default=Path("data/manifest.json"))
a = p.parse_args()
if not a.dataset.is_file():
    raise SystemExit(f"Dataset not found: {a.dataset}")
if not a.dataset.name.endswith(".json.gz"):
    raise SystemExit("Dataset must be a .json.gz file")
sha = hashlib.sha256(a.dataset.read_bytes()).hexdigest()
url = f"https://raw.githubusercontent.com/{a.owner}/{a.repo}/main/data/{a.dataset.name}"
manifest = {
    "schemaVersion": 1,
    "dataset": {
        "version": a.version,
        "format": "santiago-osm-json-v1",
        "compression": "gzip",
        "url": url,
        "sha256": sha
    },
    "osmTimestamp": a.osm_timestamp,
    "attribution": "© OpenStreetMap contributors, ODbL"
}
a.output.parent.mkdir(parents=True, exist_ok=True)
a.output.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"manifest": str(a.output), "dataset_url": url, "sha256": sha, "bytes": a.dataset.stat().st_size}, indent=2))
