"""A section's own package for build.mjs: its Git JSON with the geometry objects its features name (a
.records blob or a STEP), read from the complete release archive. Local files only.

  python3 -I scripts/cad/overview/section-package.py <complete release .sc> <out dir> <section.json>...

Writes <out dir>/<name>.sc for each section.json (the name is the file's), as SolidCraft's packages are
laid out: the objects under blobs/, document.json, container.json."""
import hashlib
import json
import sys
import zipfile
from pathlib import Path

release, out, *sections = sys.argv[1:]
Path(out).mkdir(parents=True, exist_ok=True)
EMPTY = "blobs/" + hashlib.sha256(b"").hexdigest() + ".step"
with zipfile.ZipFile(release) as full:
    container = full.read("container.json")
    for source in map(Path, sections):
        raw = source.read_bytes()
        blobs = {f[key] for f in json.loads(raw)["features"] for key in ("records_blob", "step_blob") if f.get(key)}
        target = Path(out) / (source.stem + ".sc")
        entry = lambda name: zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))  # the same bytes every time
        with zipfile.ZipFile(target, "w", zipfile.ZIP_STORED) as package:
            for blob in sorted(blobs):
                data = b"" if blob == EMPTY else full.read(blob)
                assert hashlib.sha256(data).hexdigest() == blob[6:].split(".")[0], blob
                package.writestr(entry(blob), data)
            package.writestr(entry("document.json"), raw)
            package.writestr(entry("container.json"), container)
        print(source.stem, target.stat().st_size, hashlib.sha256(raw).hexdigest())
