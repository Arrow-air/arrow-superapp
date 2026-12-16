"""Caribou PT1.5: pinned offline rebuild, shared by the validation service and CI."""
import hashlib
import json
import math
import os
from pathlib import Path
import platform
import re
import resource
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zipfile

VERSION = "0.65.0"
MAX = 2 * 1024**2
STORE = "https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-public-v1/sha256/"
SECTIONS = {
    "frame": ("c5a1d0c437955ef766d64c6729257f6b61f31ecc9c8479a875f72e888a6e7286", 8373427),
    "mounts-and-guides": ("4210048d5d627e3bb41d364104cca5e2dc3ee51c03c923b5c5055fdf1bfe8106", 2883878),
    "landing-gear": ("83b2e96486040ffd8e614f7e18fb79b7eedbb3fd4af8d57b7194c065bbc40d2f", 2796169),
}
# Only this exact, reviewed source may introduce the third section. Once it
# exists, every PR must compare against the actual base, as for the other two.
GEAR_BASELINE = "8ad0e7f832d3c2632974f7d7cd8238835d851a85f0ad886bf9170fd53d9fac2a"
ARCHIVES = {
    "x86_64": "abd7690ea9cd1671af403e697f42891189dad7faa8f4b9b0d418243ec17dd8fb",
    "aarch64": "9bf3b74eaedd19c92c71233380f94105ca33e30d91c9d4dbe67ebce000a7b456",
}
FOLDERS = ("pt1.5/cad/solidcraft/", "cad/solidcraft/")


def ensure(condition, message):
    if not condition:
        raise ValueError(message)


def sha(source):
    return hashlib.sha256(source).hexdigest()


def install(root):
    # No URL, executable, digest or object name comes from a contributor.
    root.mkdir(parents=True, exist_ok=True)
    arch = platform.machine()
    expected = ARCHIVES[arch]
    folder = f"solidcraft-cli-{VERSION}-linux-{arch}"
    url = f"https://github.com/tangency-labs/solidcraft/releases/download/v{VERSION}/{folder}.tar.gz"
    with tempfile.TemporaryFile() as archive, urllib.request.urlopen(url, timeout=100) as response:
        shutil.copyfileobj(response, archive)
        archive.seek(0)
        ensure(hashlib.file_digest(archive, "sha256").hexdigest() == expected, "CLI checksum failed")
        archive.seek(0)
        with tarfile.open(fileobj=archive, mode="r:gz") as tar:
            for name in ("solidcraft-cli", "NOTICE", "LICENSE-MIT", "LICENSE-APACHE", "THIRD-PARTY-LICENSES.txt"):
                with tar.extractfile(folder + "/" + name) as src, (root / name).open("wb") as out:
                    shutil.copyfileobj(src, out)
    (root / "solidcraft-cli").chmod(0o755)
    for digest, size in SECTIONS.values():
        with urllib.request.urlopen(STORE + digest, timeout=60) as r:
            data = r.read(size + 1)
        ensure(len(data) == size and sha(data) == digest, "STEP checksum failed")
        (root / digest).write_bytes(data)
    version = subprocess.check_output([root / "solidcraft-cli", "--version"], text=True).strip()
    ensure(version == "solidcraft-cli " + VERSION, "Wrong CLI version")


def unique(pairs):
    d = dict(pairs)
    ensure(len(d) == len(pairs), "Duplicate JSON keys")
    return d


def parse(section, raw):
    ensure(section in SECTIONS and 0 < len(raw) <= MAX, "Choose a supported section up to 2 MiB.")
    doc = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
    ensure(doc.get("format") == "solidcraft/92" and doc.get("units") == "mm", "Unsupported design format.")
    items = doc["features"]
    ensure(isinstance(items, list) and 1 <= len(items) <= 512 and isinstance(doc.get("params"), list),
           "Missing or excessive features.")
    first = items[0]
    ensure(first.get("type") == "import" and not first.get("suppressed")
           and first.get("step") == "" and first.get("step_blob") == "blobs/" + SECTIONS[section][0] + ".step"
           and not any(x.get("type") == "import" for x in items[1:]), "Keep the original STEP import.")
    ids = [x["id"] for x in items]
    ensure(all(type(i) is int and i >= 0 for i in ids) and len(set(ids)) == len(ids), "Invalid feature IDs.")
    ensure(re.fullmatch(r"[A-Za-z0-9_. -]+\.(step|stp)", first.get("file", ""), re.I),
           "Unexpected import file name.")
    stack = [(doc, 0)]
    while stack:
        obj, depth = stack.pop()
        ensure(depth < 64, "Design is nested too deeply.")
        if isinstance(obj, dict):
            for key, value in obj.items():
                if obj is first and key in ("file", "step_blob", "step"):
                    continue
                ensure(key not in ("file", "step", "records", "links", "link_faces") and not key.endswith("_blob"),
                       "External references are not supported.")
                stack.append((value, depth + 1))
        elif isinstance(obj, list):
            stack.extend((x, depth + 1) for x in obj)
        elif isinstance(obj, float):
            ensure(math.isfinite(obj), "Non-finite number.")
    return doc


def limits():
    # CPU time is summed over both worker threads; the wall clock is capped separately.
    resource.setrlimit(resource.RLIMIT_CPU, (103, 106))
    resource.setrlimit(resource.RLIMIT_FSIZE, (64 * 1024**2, 64 * 1024**2))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    if sys.platform.startswith("linux"):
        resource.setrlimit(resource.RLIMIT_AS, (2 * 1024**3, 2 * 1024**3))


def rebuild(root, section, raw, before=None):
    doc = parse(section, raw)
    if before is not None:
        base = parse(section, before)
        ensure(doc["features"][0] == base["features"][0], "Original import changed.")
        ensure(all(doc.get(k) == base.get(k) for k in ("body_offsets", "body_components", "occurrences", "components", "assembly")),
               "The linked component layout changed. Keep the original placements.")
    key, size = SECTIONS[section]
    blob = (root / key).read_bytes()
    ensure(len(blob) == size and sha(blob) == key, "Invalid STEP object.")
    with tempfile.TemporaryDirectory() as td:
        folder = Path(td)
        with zipfile.ZipFile(folder / "part.sc", "x") as z:
            z.writestr("document.json", raw)
            z.writestr("blobs/" + key + ".step", blob)
            z.writestr("container.json", '{"format":"solidcraft-container/1"}')
        # Native evaluator receives no tokens, no shell and no user-controlled paths.
        p = subprocess.run([root.resolve() / "solidcraft-cli", "eval", "--in", "part.sc",
                            "--quiet", "--json-out", "report.json"], cwd=td, env={"HOME": td, "RAYON_NUM_THREADS": "2"},
                           stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                           preexec_fn=limits, timeout=55)
        if p.returncode in (-24, -9):
            raise subprocess.TimeoutExpired("rebuild", 55)
        report = folder / "report.json"
        ensure(report.is_file() and 0 < report.stat().st_size < 8 * 1024**2, "SolidCraft could not read this design.")
        data = json.loads(report.read_bytes())
    timeline = data["timeline"]
    for n, item in enumerate(timeline):
        if item.get("error") or item.get("rolled_back"):
            raise ValueError(f"Feature {n + 1} failed to rebuild. Check its references in SolidCraft.")
    ensure(p.returncode == 0 and len(timeline) == len(doc["features"]), "Incomplete rebuild. Check the timeline.")
    bodies = data["bodies"]
    ensure(0 < len(bodies) == data["body_count"] <= 512, "No complete set of solid bodies.")
    ensure(not data["total"]["open_bodies_skipped"], "Open bodies cannot be measured.")
    for b in bodies:
        ensure(b["closed"] and all(math.isfinite(b[k]) and b[k] > 0 for k in ("area_mm2", "volume_mm3")),
               "Open or unmeasurable solid.")
        bounds = b["bbox"]
        ensure(len(bounds["min"]) == len(bounds["max"]) == 3 and
               all(math.isfinite(a) and math.isfinite(c) and a < c for a, c in zip(bounds["min"], bounds["max"])),
               "Invalid solid bounds.")
    volume = data["total"]["volume_mm3"]
    ensure(math.isfinite(volume) and volume > 0, "Invalid solid volume.")
    return dict(version=VERSION, section=section, sha256=sha(raw), bodies=len(bodies), features=len(timeline),
                warnings=sum(bool(x.get("warning")) for x in timeline), volume_mm3=round(volume, 3))


def git(*args):
    return subprocess.check_output(["git", *args], timeout=60)


def snapshot(commit, name, *, allow_missing=False):
    found = []
    for folder in FOLDERS:
        path = folder + name + ".json"
        entry = git("ls-tree", commit, "--", path)
        if not entry:
            continue
        ensure(entry.startswith(b"100644 blob "), "Section must be a regular file.")
        obj = entry.split()[2].decode("ascii")
        ensure(int(git("cat-file", "-s", obj)) <= MAX, "Design too large.")
        found.append(git("cat-file", "blob", obj))
    if allow_missing and not found:
        return None
    ensure(len(found) == 1, "Expected exactly one copy of each section.")
    return found[0]


def ci(base, head):
    ensure(all(re.fullmatch("[a-f0-9]{40}", c) for c in (base, head)), "Invalid revision")
    print("Rebuilding exact PR head", head, "against", base, flush=True)
    files = git("diff", "--no-renames", "--name-only", "-z", base, head, "--", *FOLDERS).split(b"\0")
    allowed = {(d + n + ".json").encode() for d in FOLDERS for n in SECTIONS}
    ensure(all(not f or f in allowed for f in files), "Only approved sections are supported.")
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        install(root)
        for name in SECTIONS:
            raw = snapshot(head, name)
            before = snapshot(base, name, allow_missing=name == "landing-gear")
            if before is None:
                ensure(name == "landing-gear" and sha(raw) == GEAR_BASELINE, "Unreviewed section baseline.")
            report = rebuild(root, name, raw, before)
            print(json.dumps(report), flush=True)
    print("Rebuild only. Fit, tolerances, materials and engineering acceptance require human review.")


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "install":
        install(Path(sys.argv[2]).resolve())
    elif len(sys.argv) == 4 and sys.argv[1] == "ci":
        ci(*sys.argv[2:])
    else:
        raise SystemExit("verify.py install DIRECTORY | ci BASE HEAD")
