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

HERE = Path(__file__).resolve().parent
CLI_PLATFORMS = ("linux-x86_64", "linux-aarch64", "macos-aarch64")
CLI_FILES = ("solidcraft-cli", "NOTICE", "LICENSE-MIT", "LICENSE-APACHE", "THIRD-PARTY-LICENSES.txt")


def ensure(condition, message):
    if not condition:
        raise ValueError(message)


def load_pin(path=None):
    """The SolidCraft release Arrow runs (solidcraft.json): version, newest format, CLI digests.

    The deployed checker keeps solidcraft.json next to this file; in the repository it is one
    folder up, in app/scripts/cad/.
    """
    if path is None:
        path = next((p for p in (HERE / "solidcraft.json", HERE.parent / "solidcraft.json") if p.is_file()), None)
        ensure(path is not None, f"solidcraft.json not found next to {HERE / 'verify.py'} or one folder up")
    pin = json.loads(Path(path).read_text("utf-8"))
    ensure(isinstance(pin, dict) and isinstance(pin.get("version"), str)
           and re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)", pin["version"]),
           f"{path}: version must be a stable release number such as 0.65.0")
    ensure(type(pin.get("format")) is int and pin["format"] >= 1, f"{path}: format must be a whole number, 1 or more")
    cli = pin.get("cli")
    ensure(isinstance(cli, dict) and sorted(cli) == sorted(CLI_PLATFORMS)
           and all(isinstance(digest, str) and re.fullmatch("[0-9a-f]{64}", digest) for digest in cli.values()),
           f"{path}: cli needs the archive SHA-256 for each of {', '.join(CLI_PLATFORMS)}")
    return pin


PIN = load_pin()
VERSION = PIN["version"]
FORMAT = PIN["format"]  # newest solidcraft/N the pinned release saves; every older format opens too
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
# Linux CLI archive digests by machine (platform.machine()), for the checker and CI.
ARCHIVES = {key.removeprefix("linux-"): digest for key, digest in PIN["cli"].items() if key.startswith("linux-")}
FOLDERS = ("pt1.5/cad/solidcraft/", "cad/solidcraft/")


def sha(source):
    return hashlib.sha256(source).hexdigest()


def check_format(value, label):
    """N for a "solidcraft/N" design the pinned SolidCraft can open; ValueError otherwise."""
    match = re.fullmatch(r"solidcraft/([1-9][0-9]{0,8})", value) if isinstance(value, str) else None
    ensure(match, "Unsupported design format.")
    number = int(match[1])
    ensure(number <= FORMAT,
           f"{label} was saved by a newer SolidCraft (format {number}). Arrow runs SolidCraft {VERSION} "
           f"(format {FORMAT}) and updates daily. Try again after the next update, or make the change in the browser editor.")
    return number


def cli_platform():
    """This machine's key in the pin's "cli" table, such as "linux-x86_64"."""
    system = {"Linux": "linux", "Darwin": "macos"}.get(platform.system(), platform.system().lower())
    machine = platform.machine().lower()
    return system + "-" + {"amd64": "x86_64", "arm64": "aarch64"}.get(machine, machine)


def install_cli(root, pin=None):
    """Download a pinned SolidCraft CLI for this machine into root, checked against the release digest."""
    pin = pin or PIN
    root.mkdir(parents=True, exist_ok=True)
    key = cli_platform()
    ensure(key in pin["cli"], f"No pinned SolidCraft CLI for {key}")
    version = pin["version"]
    folder = f"solidcraft-cli-{version}-{key}"
    archive_name = folder + (".zip" if key.startswith("macos-") else ".tar.gz")
    url = f"https://github.com/tangency-labs/solidcraft/releases/download/v{version}/{archive_name}"
    with tempfile.TemporaryFile() as archive, urllib.request.urlopen(url, timeout=100) as response:
        shutil.copyfileobj(response, archive)
        archive.seek(0)
        ensure(hashlib.file_digest(archive, "sha256").hexdigest() == pin["cli"][key], "CLI checksum failed")
        archive.seek(0)
        if archive_name.endswith(".zip"):
            bundle = zipfile.ZipFile(archive)
            member = bundle.open
        else:
            bundle = tarfile.open(fileobj=archive, mode="r:gz")
            member = bundle.extractfile
        with bundle:
            for name in CLI_FILES:
                with member(folder + "/" + name) as src, (root / name).open("wb") as out:
                    shutil.copyfileobj(src, out)
    cli = root / "solidcraft-cli"
    cli.chmod(0o755)
    output = subprocess.check_output([cli, "--version"], text=True).strip()
    ensure(output == "solidcraft-cli " + version, "Wrong CLI version")
    return cli


def install(root):
    # No URL, executable, digest or object name comes from a contributor.
    install_cli(root)
    for digest, size in SECTIONS.values():
        with urllib.request.urlopen(STORE + digest, timeout=60) as r:
            data = r.read(size + 1)
        ensure(len(data) == size and sha(data) == digest, "STEP checksum failed")
        (root / digest).write_bytes(data)


def unique(pairs):
    d = dict(pairs)
    ensure(len(d) == len(pairs), "Duplicate JSON keys")
    return d


def parse(section, raw):
    ensure(section in SECTIONS and 0 < len(raw) <= MAX, "Choose a supported section up to 2 MiB.")
    doc = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
    check_format(doc.get("format"), section + ".json")
    ensure(doc.get("units") == "mm", "Unsupported design format.")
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


LAYOUT = "The linked component layout changed. Keep the original placements."
COPY = ("An independent placement must be an unmoved copy of its linked part, in the same place. "
        "Make it with Make this one independent in the editor.")
IDENTITY = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
COMPONENT_KEYS = {"id", "identification_color_index", "name", "parent"}
COPY_KEYS = {"bodies", "body_names", "component", "copy", "copy_frames", "id", "name", "param_names", "suppressed",
             "translate", "type"}
TRANSFER_KEYS = {"bodies", "component", "from", "id", "name", "suppressed", "to", "transform", "type"}


def by_id(items):
    ensure(isinstance(items, list), LAYOUT)
    out = {}
    for item in items:
        ensure(isinstance(item, dict) and type(item.get("id")) is int and item["id"] not in out, LAYOUT)
        out[item["id"]] = item
    return out


def independent_placements(base, doc):
    """[(removed occurrence, new component)] for each placement made independent, else ValueError.

    A section keeps its base's components, occurrences, body maps and assembly, except that a
    placement of a shared definition may become a definition of its own, made the way the editor's
    Make this one independent makes it: in the same parent, placed once at identity, holding a copy
    of every body of the shared definition, unmoved, that a body transfer moved there by the old
    placement's exact transform. Mirrors scripts/cad/placements.mjs; both run
    test/fixtures/caribou-pt15/layout-cases.json.
    """
    layout = ("assembly", "body_components", "body_offsets", "components", "occurrences")
    if all(doc.get(k) == base.get(k) for k in layout):
        return []
    for k in ("body_offsets", "body_components"):
        ensure(doc.get(k) == base.get(k), LAYOUT)
    ca, cb = by_id(base.get("components")), by_id(doc.get("components"))
    oa, ob = by_id(base.get("occurrences")), by_id(doc.get("occurrences"))
    ensure(all(cb.get(i) == c for i, c in ca.items()), LAYOUT)
    ensure(all(o == oa[i] for i, o in ob.items() if i in oa), LAYOUT)
    removed = [o for i, o in oa.items() if i not in ob]
    added = [o for i, o in ob.items() if i not in oa]
    created = [c for i, c in cb.items() if i not in ca]
    ensure(0 < len(removed) == len(added) == len(created) <= 16, LAYOUT)
    known = {f.get("id") for f in base["features"] if isinstance(f, dict)}
    fresh = [f for f in doc["features"] if isinstance(f, dict) and f.get("id") not in known]
    owners = base.get("body_components") or {}
    pairs, taken = [], set()
    for r in removed:
        shared = r["component"]
        bodies = sorted(n for n, c in owners.items() if c == shared)
        # A placed definition with bodies and nothing placed inside it, still placed elsewhere.
        ensure(bodies and not any(o.get("parent") == shared for o in oa.values()), LAYOUT)
        ensure(any(o.get("component") == shared for o in ob.values()), LAYOUT)
        transfers = [f for f in fresh if f.get("type") == "body_transfer" and f.get("from") == shared
                     and f.get("transform") == r.get("transform")
                     and any(c["id"] == f.get("to") and c.get("parent") == r.get("parent") for c in created)]
        ensure(len(transfers) == 1, COPY)
        t = transfers[0]
        own = t["to"]
        ensure(own not in taken, COPY)
        taken.add(own)
        component = cb[own]
        ensure(set(component) == COMPONENT_KEYS and isinstance(component["name"], str)
               and 0 < len(component["name"]) <= 200, COPY)
        places = [o for o in added if o.get("component") == own]
        ensure(len(places) == 1 and not any(o.get("parent") == own for o in added), COPY)
        n = places[0]
        ensure(set(n) == set(r) and n.get("parent") == r.get("parent") and n.get("grounded") == r.get("grounded")
               and n.get("transform") == IDENTITY and isinstance(n.get("name"), str) and len(n["name"]) <= 200, COPY)
        ensure(set(t) == TRANSFER_KEYS and t["component"] == own and t["suppressed"] is False
               and isinstance(t["bodies"], list), COPY)
        # The copy: every body of the shared definition, unmoved, made just before the transfer.
        copies = [f for f in fresh if f.get("type") == "move" and f.get("copy") is True and f.get("body_names") == t["bodies"]]
        ensure(len(copies) == 1, COPY)
        c = copies[0]
        names = c.get("body_names")
        ensure(set(c) == COPY_KEYS and c["component"] == shared and c["suppressed"] is False
               and isinstance(c["bodies"], list) and sorted(c["bodies"]) == bodies
               and len(names) == len(set(names)) == len(bodies)
               and all(isinstance(x, str) and x not in owners for x in names)
               and isinstance(c["copy_frames"], list) and len(c["copy_frames"]) == len(bodies)
               and all(m == IDENTITY for m in c["copy_frames"]) and c["translate"] == ["0", "0", "0"]
               and doc["features"].index(c) < doc["features"].index(t), COPY)
        pairs.append([r["id"], own])
    # The section's rigid groups lose the removed placements and nothing else.
    gone = {r["id"] for r in removed}
    expected = json.loads(json.dumps(base.get("assembly")))
    for group in (expected or {}).get("rigid_groups", []):
        group["members"] = [m for m in group["members"] if m not in gone]
    ensure(doc.get("assembly") == expected, LAYOUT)
    return pairs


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
        independent_placements(base, doc)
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
            # The landing gear is published separately; until it is on main, PRs without it are fine.
            optional = name == "landing-gear"
            raw = snapshot(head, name, allow_missing=optional)
            before = snapshot(base, name, allow_missing=optional)
            if raw is None:
                ensure(before is None, "A published section was removed.")
                print(json.dumps({"section": name, "skipped": "not published at base or head"}), flush=True)
                continue
            if before is None:
                ensure(optional and sha(raw) == GEAR_BASELINE, "Unreviewed section baseline.")
            report = rebuild(root, name, raw, before)
            print(json.dumps(report), flush=True)
    print("Rebuild only. Fit, tolerances, materials and engineering acceptance require human review.")


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "install":
        install(Path(sys.argv[2]).resolve())
    elif len(sys.argv) == 4 and sys.argv[1] == "ci":
        try:
            ci(*sys.argv[2:])
        except ValueError as error:
            # Our own messages (ensure) and JSON errors: say what to fix, without a traceback.
            raise SystemExit(f"CAD check failed: {error}")
    else:
        raise SystemExit("verify.py install DIRECTORY | ci BASE HEAD")
