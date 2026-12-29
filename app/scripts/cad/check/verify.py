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
import signal
import subprocess
import sys
import tarfile
import tempfile
import threading
from typing import NamedTuple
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
# Each published section's accepted geometry object, {digest: bytes}: its import in the 17 Dec
# baseline (Julius's STEP, the last import from Fusion). Nothing else is accepted. The app's
# src/modules/cad/releases.ts holds the same.
SECTIONS = {
    "frame": {"0f66c4162ffb75825a98ced725011976f0fee678287e9e15fbf3417a78bedb00": 12867367},
    "mounts-and-guides": {"d5417e9ae958ee76a9bd387714f9011a82ac7bf2187b4d8424e0228a4099e7b1": 1449435},
    "landing-gear": {"71e0ce469625b860b422f488417d26b9875fea5c656154a890229025a3c54575": 7844412},
}
# The other imports are native geometry in an immutable complete release. Each release: its archive
# digest -> (bytes, {section: record}). Only the 18 Dec release: Julius's 17 Dec STEP without section
# 10, Longshot (decision d-2f6ca), six native sections. The 17 Dec release with Longshot was dropped
# after Caribou #88 took it out of main; it stays in storage (app releases.ts says how it comes back).
# A later baseline is listed beside this one until project-caribou has moved (records() extracts each
# record once).
ASSEMBLIES = 'https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-assemblies-v1/sha256/'
RELEASES = {
    "59a6169727c10d079522c4421594e391924417a31eb39ac24a03e47ac6deaffa": (83484715, {
        "propulsion": "502185dc449322b73944ef4c9524c5d4c19bd09ff607f33320ab4e85e83e0906",
        "power": "d54061a6d3bd28093f6263c71566ea72e40e5f7e01c3a8c2c463b95088647744",
        "avionics": "facb04c3069a55eccbf6968c662e3b11ad17a377e8bad3c83af81495c2673d1c",
        "sensors": "fd1f5f5075a3907c20873aba288f022b824ce56a77716472436d334cf885bbdf",
        "harness": "68602eb1b75449730fa102aaf5fa1e0b93bc9983982b0294b66a57531d05dc7a",
        "fasteners": "c1380d34578b2648d44022ca9a7098c1898b46fa5b8716f196be0b2013088101",
    }),
}
EMPTY = hashlib.sha256(b"").hexdigest()
# Native section -> {record: (bytes, reviewed source, digest of sheet/flat-body exceptions)}
# (name, open flag and zero-width axes). Never permit new ones: a check measures only the bodies a
# draft's own features build or change (check_native()), and each of those must be a closed solid, so
# the record's imported bodies, pinned by its digest, keep exactly the reviewed exceptions.
DETAILS = {
    "propulsion": {"502185dc449322b73944ef4c9524c5d4c19bd09ff607f33320ab4e85e83e0906": (
        111266912, "4251f15b9388e043ffbe26366fe7039caaf932a7ee2b17ef6e052403fcbfbfa6",
        "9f2f1f067332f51388de1fd4d90fa9ac8b619f7be5537eb1030f72e570a2e2c4")},
    "power": {"d54061a6d3bd28093f6263c71566ea72e40e5f7e01c3a8c2c463b95088647744": (
        145874762, "62383fb8a3775157fcfbe373e4e4e6b9992d86f27577722d5954460421a5eec0",
        "f2d9d5544fd2e90f2ee16356f2c924c7548800407f8f2a6f1e718a2c4ccd3dd0")},
    "avionics": {"facb04c3069a55eccbf6968c662e3b11ad17a377e8bad3c83af81495c2673d1c": (
        128929779, "61e7557f987c5189d7ef2100730e950b7e8dd02242efddf7fd4e0017e86c12f4",
        "0c70e9e248e6664672656760331916e9cc6b212b2ba635f4fcdcc1185ce3add0")},
    "sensors": {"fd1f5f5075a3907c20873aba288f022b824ce56a77716472436d334cf885bbdf": (
        7790123, "a005024552619b79fe937b7180ae8cfc1a7c270e9781624263c07834a8bb9a71",
        "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945")},
    "harness": {"68602eb1b75449730fa102aaf5fa1e0b93bc9983982b0294b66a57531d05dc7a": (
        19949581, "cd549469887d5142bd28badbef836730dd10e0fdc9314cd91d30f07792b397ba",
        "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945")},
    "fasteners": {"c1380d34578b2648d44022ca9a7098c1898b46fa5b8716f196be0b2013088101": (
        25700801, "71bfa0dddfc26f8676522241798f78cb684715d4e79f6666da3e9af8f1200717",
        "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945")},
    # Section 10, the Longshot test pack, is no section any more: a PR that touches longshot.json fails
    # ("Only approved sections"). It comes back with the 17 Dec release listed again (RELEASES, its
    # record here and in COUNTS); a PR adding exactly its reviewed source is then a baseline (ci()).
}
SECTIONS.update({k: {record: v[0] for record, v in records.items()} for k, records in DETAILS.items()})
# What each native record's reviewed source rebuilds to: its placed bodies, as SolidCraft counts
# them (inspect.measure count_only, eval's body_count). The app's details JSON has the same counts.
COUNTS = {
    "502185dc449322b73944ef4c9524c5d4c19bd09ff607f33320ab4e85e83e0906": 1092,  # propulsion
    "d54061a6d3bd28093f6263c71566ea72e40e5f7e01c3a8c2c463b95088647744": 14556,  # power
    "facb04c3069a55eccbf6968c662e3b11ad17a377e8bad3c83af81495c2673d1c": 2818,  # avionics
    "fd1f5f5075a3907c20873aba288f022b824ce56a77716472436d334cf885bbdf": 20,  # sensors
    "68602eb1b75449730fa102aaf5fa1e0b93bc9983982b0294b66a57531d05dc7a": 1940,  # harness
    "c1380d34578b2648d44022ca9a7098c1898b46fa5b8716f196be0b2013088101": 1270,  # fasteners
}

# Only this exact, reviewed source (17 Dec) may introduce the third section. Once it
# exists, every PR must compare against the actual base, as for the other two.
GEAR_BASELINE = "43edd06edc78bec12030cbbdb43ffa22197f572e46baa1ebd74ea287f7bf8bc9"
# Reviewed removals, {section: source SHA-256}: a PR may delete a published section only when its base
# holds exactly this source. None now: the one there was, section 10, Longshot (decision d-2f6ca), was
# taken out by Caribou #88 and is no section any more (DETAILS). Any other removal fails.
REMOVALS = {}
# A bare STEP can select a different import mode (closed_surface_models) than the
# saved design. Warm exactly the reviewed imports, including their saved settings.
# Never use a PR's base or head as input to the more generous WARM budget.
IMPORT_SOURCE = ("https://raw.githubusercontent.com/Arrow-air/project-caribou/"
                 "eb6e4db5e51c2e11f15a8ca5fe6d41d85e51f37a/pt1.5/cad/solidcraft/")
IMPORT_BASELINES = {
    "frame": "5b083ee98c8ce611654362e0e0aa6a57a41ed7d2e4447237169533fa83337fe1",
    "mounts-and-guides": "c29d8e9afc9c06c0cf510c22be10888caefe7ebd35da98b18fb932a6c6a77ddd",
    "landing-gear": GEAR_BASELINE,
}
IMPORT_NAMES = {"frame": "01_Frame.step", "mounts-and-guides": "06_Mounts_and_guides.step",
                "landing-gear": "07_Landing_gear.step"}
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


def records(root):
    """Every native record of every complete release, extracted from its checked archive."""
    for archive, (size, held) in RELEASES.items():
        path = root / archive
        if not path.is_file():
            with urllib.request.urlopen(ASSEMBLIES + archive, timeout=120) as response:
                data = response.read(size + 1)
            ensure(len(data) == size and sha(data) == archive, "Aircraft checksum failed")
            path.write_bytes(data)
        ensure(path.stat().st_size == size and sha(path.read_bytes()) == archive, "Aircraft checksum failed")
        with zipfile.ZipFile(path) as package:
            for section, record in held.items():
                if (root / record).is_file() and sha((root / record).read_bytes()) == record:
                    continue
                member = "blobs/" + record + ".records"
                ensure(package.getinfo(member).file_size == DETAILS[section][record][0], "Unexpected record length")
                blob = package.read(member)
                ensure(sha(blob) == record, "Record checksum failed")
                (root / record).write_bytes(blob)
    (root / EMPTY).write_bytes(b"")


def install(root):
    """The pinned CLI, every accepted object and their converted imports. {digest: CPU seconds}."""
    # No URL, executable, digest or object name comes from a contributor.
    install_cli(root)
    records(root)
    for name, objects in SECTIONS.items():
        if name in DETAILS:
            continue
        for digest, size in objects.items():
            with urllib.request.urlopen(STORE + digest, timeout=60) as r:
                data = r.read(size + 1)
            ensure(len(data) == size and sha(data) == digest, "STEP checksum failed")
            (root / digest).write_bytes(data)
    return warm(root)


def link_imports(home, root):
    """Give a run with this HOME root's converted imports (warm()) as SolidCraft's import cache."""
    cache, where = root.resolve() / "imports", IMPORT_CACHE.get(platform.system())
    if where and cache.is_dir():
        (home / where).parent.mkdir(parents=True, exist_ok=True)
        (home / where).symlink_to(cache, target_is_directory=True)


def warm(root):
    """Convert each accepted STEP import once into root/imports, then make it read-only.

    A rebuild then reads its section's import from there: on the checker's two CPUs the 17 Dec
    frame took 96 s and 185 CPU seconds converted, past DEFAULT, every time. Only pinned objects
    are converted, so drafts never add to it. Returns, and keeps in root/imports.json, the CPU
    seconds each took, which test_verify.py compares a rebuild with.
    """
    cache = root / "imports"
    if cache.exists():
        cache.chmod(0o700)
        shutil.rmtree(cache)
    cache.mkdir()
    cli = root.resolve() / "solidcraft-cli"
    spent = {}
    for section, name in IMPORT_NAMES.items():
        with urllib.request.urlopen(IMPORT_SOURCE + section + ".json", timeout=60) as response:
            raw = response.read(MAX + 1)
        ensure(sha(raw) == IMPORT_BASELINES[section], f"{section}: baseline checksum failed")
        doc = json.loads(raw)
        digest, size = geometry(section, doc)
        ensure(len(SECTIONS[section]) == 1 and len(doc["features"]) == 1
               and doc["features"][0]["file"] == name, f"{section}: unexpected baseline import")
        blob = (root / digest).read_bytes()
        ensure(len(blob) == size and sha(blob) == digest, f"{section}: STEP checksum failed")
        with tempfile.TemporaryDirectory() as td:
            folder = Path(td)
            write_part(folder, raw, digest, blob, native=False)
            start = resource.getrusage(resource.RUSAGE_CHILDREN)
            p = subprocess.run([cli, "eval", "--in", "part.sc", "--quiet", "--json-out", "report.json"], cwd=td,
                               env={"HOME": td, "MALLOC_ARENA_MAX": "2"}, stdin=subprocess.DEVNULL,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                               preexec_fn=lambda: limits(WARM, IMPORT_FILE), timeout=WARM.wall)
            end = resource.getrusage(resource.RUSAGE_CHILDREN)
            ensure(p.returncode == 0, f"{section}: SolidCraft could not convert {digest}.")
            # Discard the rest of this private HOME, including any opened-designs model cache.
            kept = list((folder / IMPORT_CACHE[platform.system()]).glob("*.step-import"))
            ensure(len(kept) == 1 and not kept[0].is_symlink() and kept[0].is_file()
                   and 0 < kept[0].stat().st_size <= IMPORT_FILE and not (cache / kept[0].name).exists(),
                   f"{section}: expected one new converted import of {digest}.")
            shutil.copyfile(kept[0], cache / kept[0].name)
            spent[digest] = round(end.ru_utime - start.ru_utime + end.ru_stime - start.ru_stime, 1)
    for f in cache.iterdir():
        f.chmod(0o444)
    cache.chmod(0o555)
    (root / "imports.json").write_text(json.dumps(spent, indent=1) + "\n")
    return spent


def unique(pairs):
    d = dict(pairs)
    ensure(len(d) == len(pairs), "Duplicate JSON keys")
    return d


def geometry(section, doc):
    """(digest, bytes) of the accepted object this document's import names, else ValueError."""
    first = doc.get("features", [{}])[0] if isinstance(doc.get("features"), list) and doc["features"] else {}
    detail = section in DETAILS
    ref = first.get("records_blob") if detail else first.get("step_blob")
    for digest, size in SECTIONS[section].items():
        if ref == "blobs/" + digest + (".records" if detail else ".step"):
            return digest, size
    raise ValueError("Keep the original aircraft import." if detail else "Keep the original STEP import.")


def parse(section, raw):
    ensure(section in SECTIONS and 0 < len(raw) <= MAX, "Choose a supported section up to 2 MiB.")
    doc = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
    check_format(doc.get("format"), section + ".json")
    ensure(doc.get("units") == "mm", "Unsupported design format.")
    items = doc["features"]
    ensure(isinstance(items, list) and 1 <= len(items) <= 512 and isinstance(doc.get("params"), list),
           "Missing or excessive features.")
    first = items[0]
    detail = section in DETAILS
    step = EMPTY if detail else geometry(section, doc)[0]
    if detail:
        geometry(section, doc)
        ensure(first.get("records") is None and isinstance(first.get("link_faces"), list),
               "Keep the original aircraft import.")
    ensure(first.get("type") == "import" and not first.get("suppressed")
           and first.get("step") == "" and first.get("step_blob") == "blobs/" + step + ".step"
           and not any(x.get("type") == "import" for x in items[1:]), "Keep the original STEP import.")
    ids = [x["id"] for x in items]
    ensure(all(type(i) is int and i >= 0 for i in ids) and len(set(ids)) == len(ids), "Invalid feature IDs.")
    pattern = r"[A-Za-z0-9_. -]+\.sc" if detail else r"[A-Za-z0-9_. -]+\.(step|stp)"
    ensure(re.fullmatch(pattern, first.get("file", ""), re.I),
           "Unexpected import file name.")
    stack = [(doc, 0)]
    while stack:
        obj, depth = stack.pop()
        ensure(depth < 64, "Design is nested too deeply.")
        if isinstance(obj, dict):
            for key, value in obj.items():
                if detail and obj is first and key in ("records", "records_blob", "link_faces"):
                    if key == "link_faces":
                        stack.append((value, depth + 1))
                    continue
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


# What a change may do to a section's layout: its components, placements (occurrences), body maps
# and assembly. Mirrors scripts/cad/placements.mjs layoutChanges(); check/test_linked.py and
# test/placements.test.mjs run the same cases (test/fixtures/caribou-pt15/layout-cases.json).
LAYOUT = ("Parts and placements can be added or moved, not deleted or rearranged. "
          "Keep the original placements.")
COPY = ("An independent placement must be an unmoved copy of its linked part, in the same place. "
        "Make it with Make this one independent in the editor.")
BODY_MAPS = "Imported bodies keep their parts and STEP offsets (body_components and body_offsets)."
KEEP_PART = "Existing parts keep their names, parents and properties. Change a part with features instead."
MOVE_ONLY = "An existing placement can only move: keep its part, parent, name and grounding."
RIGID = "A placement must be a plain move and turn (no scale, mirror or shear) within 100 m of the origin."
NEW_PART = ("A new part needs a name of up to 200 characters, a parent in this section and a placement. "
            "Make it with New Component in the editor.")
NEW_PLACEMENT = ("A new placement must place a new part, or an existing part with its own bodies, in this section. "
                 "Use New Component or Copy in the editor.")
REFERENCE = "New parts and joints can't name files, links or stored geometry."
FRESH = "New parts, placements and joints need ids of their own, from the section's next_id on."
NESTING = "A part can't be placed inside itself or more than 64 levels deep."
ASSEMBLY = ("The assembly can gain joints for new parts and lose a whole rigid group (Unlock Contents). "
            "Nothing else in it can change.")
JOINT = "A new joint must attach a new part or placement to placements in this section."
LIMITS = "At most 64 new parts, 256 new placements, 256 new joints and 16 independent placements in one change."

MAX_PARTS, MAX_PLACEMENTS, MAX_JOINTS, MAX_INDEPENDENT, MAX_DEPTH = 64, 256, 256, 16, 64
MAX_TRANSLATION = 100_000  # mm
SAFE = 2**53 - 1  # JavaScript's safe integers: both checkers read the same ids
IDENTITY = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
LAYOUT_KEYS = ("assembly", "body_components", "body_offsets", "components", "occurrences")
COMPONENT_KEYS = {"id", "identification_color_index", "name", "parent"}
PART_EXTRAS = {"identification_color", "metadata", "properties"}  # Set Color and part properties
PLACEMENT_KEYS = {"component", "grounded", "id", "name", "parent", "transform"}
COPY_KEYS = {"bodies", "body_names", "component", "copy", "copy_frames", "id", "name", "param_names", "suppressed",
             "translate", "type"}
TRANSFER_KEYS = {"bodies", "component", "from", "id", "name", "suppressed", "to", "transform", "type"}
CORRECTION_KEYS = {"angle", "bodies", "component", "id", "name", "origin", "param_names", "rotate_axis", "suppressed",
                   "translate", "type"}
REFERENCE_KEYS = {"file", "step", "records", "link_faces", "links", "link", "linked"}


def same(a, b):
    """JSON equality, as placements.mjs equal(): 1 equals 1.0 and -0.0 equals 0, but true is not 1."""
    if isinstance(a, bool) or isinstance(b, bool):
        return type(a) is type(b) and a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a == b
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(same(x, y) for x, y in zip(a, b))
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(same(a[k], b[k]) for k in a)
    return type(a) is type(b) and a == b


def integer(value):
    """A whole number as JavaScript reads JSON: 45 and 45.0 alike, within its safe integers."""
    return (type(value) is int or (type(value) is float and value.is_integer())) and -SAFE <= value <= SAFE


def number(value):
    return integer(value) or (type(value) is float and math.isfinite(value))


def rigid(t):
    """A placement transform as SolidCraft writes it: 4 columns of 4 numbers, the translation last, a
    rotation with no mirror, scale or shear (to 1e-9) and a translation within MAX_TRANSLATION mm."""
    if not (isinstance(t, list) and len(t) == 4
            and all(isinstance(c, list) and len(c) == 4 and all(number(v) for v in c) for c in t)):
        return False
    if any(t[c][3] != 0 for c in range(3)) or t[3][3] != 1 or any(abs(v) > MAX_TRANSLATION for v in t[3][:3]):
        return False
    r = [c[:3] for c in t[:3]]
    for i in range(3):
        for j in range(3):
            if abs(r[i][0] * r[j][0] + r[i][1] * r[j][1] + r[i][2] * r[j][2] - (1 if i == j else 0)) > 1e-9:
                return False
    det = (r[0][0] * (r[1][1] * r[2][2] - r[1][2] * r[2][1]) - r[0][1] * (r[1][0] * r[2][2] - r[1][2] * r[2][0])
           + r[0][2] * (r[1][0] * r[2][1] - r[1][1] * r[2][0]))
    return det > 0


def references(value):
    """Whether JSON names a file, a link or stored geometry: a key as lib.mjs sectionRefs() and
    design-links.mjs read them, or a blobs/ path."""
    stack = [value]
    while stack:
        v = stack.pop()
        if isinstance(v, str) and v.startswith("blobs/"):
            return True
        if isinstance(v, list):
            stack.extend(v)
        elif isinstance(v, dict):
            if any(k in REFERENCE_KEYS or k.endswith("_blob") for k in v):
                return True
            stack.extend(v.values())
    return False


def text_map(value):
    """Part properties as SolidCraft saves them: up to 256 names, each with its text."""
    return isinstance(value, dict) and len(value) <= 256 and all(
        0 < len(k) <= 128 and isinstance(v, str) and len(v) <= 4096 for k, v in value.items())


def listed(obj, key):
    """obj[key] where null or absent means none, as `?? []` reads it."""
    value = obj.get(key)
    return [] if value is None else value


def by_id(items, message=LAYOUT):
    ensure(isinstance(items, list), message)
    out = {}
    for item in items:
        ensure(isinstance(item, dict) and integer(item.get("id")) and item["id"] not in out, message)
        out[item["id"]] = item
    return out


def nesting(occurrences):
    """Every placed component sits under the design (0) without a cycle, at most MAX_DEPTH deep."""
    parents = {}
    for o in occurrences.values():
        ensure(integer(o.get("component")) and integer(o.get("parent")), LAYOUT)
        parents.setdefault(o["component"], set()).add(o["parent"])
    depth = {0: 0}

    def level(component, trail):
        if component not in depth:
            ensure(component in parents and component not in trail and len(trail) < MAX_DEPTH, NESTING)
            depth[component] = 1 + max(level(p, trail | {component}) for p in parents[component])
            ensure(depth[component] <= MAX_DEPTH, NESTING)
        return depth[component]

    for component in parents:
        level(component, frozenset())


def millimetres(value):
    """solid.move in a transformed parent writes constant linear combinations, e.g. "-1 * (780 mm) + 5 mm".
    Read only that bounded syntax, never parameters or arbitrary SolidCraft expressions."""
    if not isinstance(value, str) or len(value) > 512:
        return math.nan
    terms = value.replace(" - ", " + -").split(" + ")
    if len(terms) > 4:
        return math.nan
    total = 0.0
    for term in terms:
        m = re.fullmatch(r"(-?[0-9]+(?:\.[0-9]+)?) mm|(?:(-?[0-9]+(?:\.[0-9]+)?) \* )?\((-?[0-9]+(?:\.[0-9]+)?) mm\)", term)
        if not m:
            return math.nan
        total += float(m[1]) if m[1] is not None else float(m[2] or 1) * float(m[3])
    return total


def restores_offset(f, t, offset):
    """For transfer T and STEP offset O, the bridge's old world-space fix is W O W^-1.
    SolidCraft stores move M in the new part's coordinates (the parent cancels): M T = T O.
    Only axis-angle reconstruction needs floating-point tolerance; frames and transfers are exact."""
    if not (isinstance(f, dict) and f.get("type") == "move" and f.get("copy") is not True and f.get("suppressed") is False
            and same(f.get("component"), t["to"]) and same(f.get("bodies"), t["bodies"])
            and all(isinstance(f.get(k), list) and len(f[k]) == 3 for k in ("translate", "origin", "rotate_axis"))
            and all(number(v) for v in f["rotate_axis"])
            and isinstance(f.get("angle"), str) and re.fullmatch(r"-?[0-9]+(?:\.[0-9]+)? rad", f["angle"])):
        return False
    origin, delta = [list(map(millimetres, f[k])) for k in ("origin", "translate")]
    x, y, z = f["rotate_axis"]
    angle = float(f["angle"][:-4])
    if abs(x*x + y*y + z*z - 1) > 1e-9 or abs(angle) > math.pi:
        return False
    c, s = math.cos(angle), math.sin(angle)
    d = 1 - c
    rotation = [[c+x*x*d, x*y*d-z*s, x*z*d+y*s],
                [y*x*d+z*s, c+y*y*d, y*z*d-x*s], [z*x*d-y*s, z*y*d+x*s, c+z*z*d]]
    for i, col in enumerate(t["transform"]):
        for j, row in enumerate(rotation):
            actual = sum(a * (col[k] - col[3] * origin[k]) for k, a in enumerate(row)) + col[3] * (origin[j] + delta[j])
            expected = sum(a * t["transform"][k][j] for k, a in enumerate(offset[i]))
            if not abs(actual - expected) <= 1e-9:
                return False
    return True


def copy_frames(base, doc, c, t, fresh):
    offsets = base.get("body_offsets")
    if offsets is None:
        offsets = {}
    ensure(isinstance(offsets, dict) and rigid(t["transform"]), COPY)
    # Pair by the copy's source order, NOT the sorted coverage list or the new names.
    frames = [offsets.get(name, IDENTITY) for name in c["bodies"]]
    ensure(all(map(rigid, frames)), COPY)
    features = doc["features"]
    at = features.index(t)
    ensure(features.index(c) + 1 == at, COPY)
    native = same(c["copy_frames"], frames)
    shared = all(same(m, frames[0]) for m in frames)
    if not shared or same(frames[0], IDENTITY):
        ensure(native, COPY)
        return

    # A resaved old file still has identity frames and a separate, common correction.
    # Recognize the generated sequence, not its names or the release that last saved it.
    if not native:
        ensure(all(same(m, IDENTITY) for m in c["copy_frames"]), COPY)
        # Pre-0.68 (format 95) also allowed a bare pair as the final layout operation.
        if doc.get("format") == "solidcraft/95" and at + 1 == len(features):
            return
        ensure(at + 1 < len(features), COPY)
        fix = features[at + 1]
        ensure(fix in fresh and set(fix) == CORRECTION_KEYS and restores_offset(fix, t, frames[0]), COPY)
        at += 1
    # Do not apply the same correction twice. Later edits and placement moves are free.
    ensure(at + 1 == len(features) or not restores_offset(features[at + 1], t, frames[0]), COPY)


def independent(base, doc, removed, created, added):
    """[[removed occurrence, new component, its placement]] for each placement made independent,
    else ValueError: each removed placement of a shared definition became a definition of its own,
    the way the editor's Make this one independent makes it. In the same parent, placed once, holding
    a copy of every body of the shared definition, unmoved, that a body transfer moved there by the
    old placement's exact transform. The new placement may move afterwards, like any other.
    """
    known = {f.get("id") for f in base["features"] if isinstance(f, dict)}
    fresh = [f for f in doc["features"] if isinstance(f, dict) and f.get("id") not in known]
    owners = base.get("body_components") or {}
    before, after = by_id(base["occurrences"]), by_id(doc["occurrences"])
    out, taken = [], set()
    for r in removed:
        shared = r["component"]
        bodies = sorted(n for n, c in owners.items() if same(c, shared))
        # A placed definition with bodies and nothing placed inside it, still placed elsewhere.
        ensure(bodies and not any(same(o.get("parent"), shared) for o in before.values()), LAYOUT)
        ensure(any(same(o.get("component"), shared) for o in after.values()), LAYOUT)
        made = [f for f in fresh if f.get("type") == "body_transfer" and same(f.get("from"), shared)]
        ensure(made, LAYOUT)  # nothing came out of it: the placement was deleted
        transfers = [f for f in made if same(f.get("transform"), r.get("transform")) and integer(f.get("to"))
                     and f["to"] in created and same(created[f["to"]].get("parent"), r.get("parent"))]
        ensure(len(transfers) == 1, COPY)
        t = transfers[0]
        own = t["to"]
        ensure(own not in taken, COPY)
        taken.add(own)
        component = created[own]
        ensure(set(component) == COMPONENT_KEYS and isinstance(component["name"], str)
               and 0 < len(component["name"]) <= 200, COPY)
        places = [o for o in added.values() if same(o.get("component"), own)]
        ensure(len(places) == 1 and not any(same(o.get("parent"), own) for o in added.values()), COPY)
        n = places[0]
        ensure(set(n) == set(r) and same(n.get("parent"), r.get("parent")) and same(n.get("grounded"), r.get("grounded"))
               and rigid(n.get("transform")) and isinstance(n.get("name"), str) and len(n["name"]) <= 200, COPY)
        ensure(set(t) == TRANSFER_KEYS and same(t["component"], own) and t["suppressed"] is False
               and isinstance(t["bodies"], list), COPY)
        # The copy: every body of the shared definition, unmoved, made just before the transfer.
        copies = [f for f in fresh if f.get("type") == "move" and f.get("copy") is True and same(f.get("body_names"), t["bodies"])]
        ensure(len(copies) == 1, COPY)
        c = copies[0]
        names = c.get("body_names")
        ensure(all(isinstance(x, str) for x in names), COPY)
        ensure(set(c) == COPY_KEYS and same(c["component"], shared) and c["suppressed"] is False
               and isinstance(c["bodies"], list) and all(isinstance(x, str) for x in c["bodies"])
               and sorted(c["bodies"]) == bodies
               and len(names) == len(set(names)) == len(bodies)
               and all(x not in owners for x in names)
               and isinstance(c["copy_frames"], list) and len(c["copy_frames"]) == len(bodies)
               and same(c["translate"], ["0", "0", "0"]), COPY)
        copy_frames(base, doc, c, t, fresh)
        out.append([r["id"], own, n["id"]])
    return out


def assembly_of(doc):
    a = doc.get("assembly")
    ensure(a is None or isinstance(a, dict), ASSEMBLY)
    return a or {}


def settings(assembly):
    """An assembly without its rigid groups and joints."""
    return {k: v for k, v in assembly.items() if k not in ("rigid_groups", "joints")}


def layout_changes(base, doc):
    """What a change does to the section's layout, else ValueError naming what to keep.

    Imported parts keep their definitions: the same components, body maps (body_components,
    body_offsets) and placements (parent, part, name, grounding). On top of that a change may
      - move placements: any placement's transform may change to another plain rigid one;
      - add parts: new components, each with a name, a parent and at least one placement, whose
        bodies the timeline builds (features); their color and part properties are free;
      - add placements: of a new part, or another placement of an existing part with bodies of its
        own (a 7th battery guide), anywhere in the section, never inside itself;
      - make placements independent (Make this one independent), as independent() describes;
      - add joints that attach a new part or placement, and unlock a whole rigid group (SolidCraft
        asks for Unlock Contents before it moves a part an imported group holds).
    New ids come from the base's next_id on, used once. Deleting parts or placements is refused.
    Returns {"independent": [[removed occurrence, new component]], "parts": [component ids],
    "placements": [occurrence ids], "moved": [occurrence ids], "unlocked": [rigid group ids],
    "joints": [joint ids]}, ids in order.
    """
    changes = {"independent": [], "parts": [], "placements": [], "moved": [], "unlocked": [], "joints": []}
    if all(same(doc.get(k), base.get(k)) for k in LAYOUT_KEYS):
        return changes
    ensure(all(same(doc.get(k), base.get(k)) for k in ("body_components", "body_offsets")), BODY_MAPS)
    ca, cb = by_id(base.get("components")), by_id(doc.get("components"))
    oa, ob = by_id(base.get("occurrences")), by_id(doc.get("occurrences"))
    ensure(all(i in cb for i in ca), LAYOUT)
    ensure(all(same(cb[i], c) for i, c in ca.items()), KEEP_PART)
    for i, o in ob.items():
        if i in oa:
            r = oa[i]
            ensure(o.keys() == r.keys() and all(same(o[k], r[k]) for k in o if k != "transform"), MOVE_ONLY)
            if not same(o.get("transform"), r.get("transform")):
                ensure(rigid(o.get("transform")), RIGID)
                changes["moved"].append(i)
    removed = [o for i, o in oa.items() if i not in ob]
    added = {i: o for i, o in ob.items() if i not in oa}
    created = {i: c for i, c in cb.items() if i not in ca}
    ensure(len(removed) <= MAX_INDEPENDENT, LIMITS)
    for r_id, own, place in independent(base, doc, removed, created, added):
        changes["independent"].append([r_id, own])
        if not same(added[place]["transform"], IDENTITY):
            changes["moved"].append(place)
        del created[own], added[place]
    ensure(len(created) <= MAX_PARTS and len(added) <= MAX_PLACEMENTS, LIMITS)

    definitions = {c for c in (base.get("body_components") or {}).values() if integer(c)}
    for i, c in created.items():
        ensure(COMPONENT_KEYS <= c.keys() <= COMPONENT_KEYS | PART_EXTRAS, NEW_PART)
        ensure(not references(c), REFERENCE)
        ensure(isinstance(c["name"], str) and 0 < len(c["name"]) <= 200
               and integer(c["identification_color_index"]) and 0 <= c["identification_color_index"] <= 10**6
               and integer(c["parent"]) and c["parent"] != i and (c["parent"] == 0 or c["parent"] in cb)
               and any(same(o.get("component"), i) for o in added.values()), NEW_PART)
        color = c.get("identification_color")
        color = [0, 0, 0] if color is None else color
        ensure(isinstance(color, list) and len(color) == 3 and all(number(v) and 0 <= v <= 255 for v in color)
               and all(text_map(c[k]) for k in ("metadata", "properties") if k in c), NEW_PART)
    for i in created:
        at, steps = i, 0
        while at in created:  # a chain of new parents ends in the section's own components
            ensure(steps < MAX_DEPTH, NESTING)
            at, steps = created[at]["parent"], steps + 1
    for o in added.values():
        ensure(o.keys() == PLACEMENT_KEYS and integer(o["component"]) and integer(o["parent"])
               and (o["component"] in created or o["component"] in definitions)
               and (o["parent"] == 0 or o["parent"] in cb)
               and type(o["grounded"]) is bool and isinstance(o["name"], str) and len(o["name"]) <= 200, NEW_PLACEMENT)
        ensure(rigid(o["transform"]), RIGID)
    nesting(ob)

    aa, ab = assembly_of(base), assembly_of(doc)
    ensure(same(settings(aa), settings(ab)), ASSEMBLY)
    gone = {r["id"] for r in removed}
    ga, gb = by_id(listed(aa, "rigid_groups"), ASSEMBLY), by_id(listed(ab, "rigid_groups"), ASSEMBLY)
    ensure(all(i in ga for i in gb) and [i for i in ga if i in gb] == list(gb), ASSEMBLY)
    for i, group in ga.items():
        if i not in gb:
            changes["unlocked"].append(i)  # Unlock Contents
            continue
        # Make this one independent takes the old placement out of its group.
        expected = dict(group, members=[m for m in listed(group, "members") if m not in gone])
        ensure(same(gb[i], expected), ASSEMBLY)
    ja, jb = by_id(listed(aa, "joints"), ASSEMBLY), by_id(listed(ab, "joints"), ASSEMBLY)
    ensure(all(i in jb and same(jb[i], j) for i, j in ja.items()), ASSEMBLY)
    joints = {i: j for i, j in jb.items() if i not in ja}
    ensure(len(joints) <= MAX_JOINTS, LIMITS)
    new = set(ob) - set(oa)
    for j in joints.values():
        ensure(not references(j), REFERENCE)
        sides = [j.get("a"), j.get("b")]
        ensure(isinstance(j.get("name"), str) and len(j["name"]) <= 200 and isinstance(j.get("kind"), str)
               and all(isinstance(s, dict) and integer(s.get("occurrence")) and s["occurrence"] in ob
                       and isinstance(listed(s, "inside"), list)
                       and all(integer(x) and x in ob for x in listed(s, "inside")) for s in sides)
               and any(s["occurrence"] in new for s in sides), JOINT)

    # SolidCraft numbers everything from one counter: each new id is fresh and used once.
    ids = [f.get("id") for f in doc["features"] if isinstance(f, dict)] + list(cb) + list(ob) + list(gb) + list(jb)
    fresh = set(cb) - set(ca) | new | set(joints)
    start = base.get("next_id")
    ensure(len(ids) == len(set(ids)) and all(i > 0 and (not integer(start) or i >= start) for i in fresh), FRESH)

    changes["parts"] = sorted(created)
    changes["placements"] = sorted(added)
    changes["moved"].sort()
    changes["unlocked"].sort()
    changes["joints"] = sorted(joints)
    return changes


class Budget(NamedTuple):
    cpu: int  # seconds summed over all evaluator threads
    wall: int
    gib: int  # Linux address space, not resident memory


# A STEP section's rebuild reads its converted import (warm()), so DEFAULT bounds what a draft adds.
DEFAULT = Budget(103, 55, 2)
POWER = Budget(200, 180, 2)
# Converting one accepted STEP import (warm()): fixed, reviewed input, so a bound against a hang, not
# a contributor. The 17 Dec frame took 185 CPU seconds and 754 MB on the checker's two CPUs.
WARM = Budget(1800, 900, 6)
IMPORT_FILE = 512 * 1024**2  # SolidCraft's own import cache budget
# Where SolidCraft keeps converted STEP imports, under HOME.
IMPORT_CACHE = {"Linux": ".local/share/solidcraft/imports",
                "Darwin": "Library/Application Support/SolidCraft/imports"}
# Only CI can request these, and only for the exact release bytes.
# On GitHub's Linux runners Power took 301 CPU seconds and on another
# exceeded 380; Avionics exceeded 165. Allow for host variation on these
# fixed inputs within the 30-minute job. Power peaked above 11 GB locally.
RELEASE = {
    "propulsion": Budget(300, 160, 3),
    "power": Budget(640, 320, 13),
    "avionics": Budget(300, 160, 3),
}


def budget(section, raw, *, release_check=False):
    if release_check and section in RELEASE and sha(raw) in {v[1] for v in DETAILS[section].values()}:
        return RELEASE[section]
    return POWER if section == "power" else DEFAULT


def limits(bound, file_size=64 * 1024**2):
    grace = 3 if bound == DEFAULT else 5
    resource.setrlimit(resource.RLIMIT_CPU, (bound.cpu, bound.cpu + grace))
    resource.setrlimit(resource.RLIMIT_FSIZE, (file_size, file_size))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    if sys.platform.startswith("linux"):
        resource.setrlimit(resource.RLIMIT_AS, (bound.gib * 1024**3,) * 2)


def compare(section, raw, before=None):
    """The checks a draft gets before its rebuild: it parses (the one reviewed import, no file
    references or links), keeps its base's import exactly and changes the layout only as
    layout_changes() allows. Returns the parsed draft and its layout changes (None without a base).
    """
    doc = parse(section, raw)
    if before is None:
        return doc, None
    base = parse(section, before)
    ensure(same(doc["features"][0], base["features"][0]), "Original import changed.")
    return doc, layout_changes(base, doc)


def solid(b):
    """The rule for each body a check measures: finite bounds with no zero-width axis, closed (no
    sheet or flat body), and a finite, positive area and volume."""
    bounds = b["bbox"]
    axes = list(zip(bounds["min"], bounds["max"]))
    ensure(len(bounds["min"]) == len(bounds["max"]) == 3 and
           all(math.isfinite(a) and math.isfinite(c) and a <= c for a, c in axes),
           "Invalid solid bounds.")
    ensure(b["closed"] is True and not any(a == c for a, c in axes), "Open bodies cannot be measured.")
    ensure(all(math.isfinite(b[k]) and b[k] > 0 for k in ("area_mm2", "volume_mm3")),
           "Open or unmeasurable solid.")


def failed(timeline, features):
    """Refuse the first feature that failed, rolled back or was suppressed by SolidCraft itself."""
    for n, (item, feature) in enumerate(zip(timeline, features)):
        if item.get("error") or item.get("rolled_back") or item.get("suppressed") is not (feature.get("suppressed") is True):
            raise ValueError(f"Feature {n + 1} failed to rebuild. Check its references in SolidCraft.")


REPLY = 64 * 1024**2  # the longest JSON-RPC line read from the headless server


class Headless:
    """part.sc open in `solidcraft-cli mcp --headless`, which rebuilds the design's timeline when
    it opens it but measures nothing until asked (eval measures every body).

    verify.py sends it only its own fixed, read-only requests and no file path; the only names
    it sends back are body names the server listed. The server runs under the same limits as
    eval, in a session of its own. Past bound.wall, on any error and when the check ends, the
    whole session is killed; a check that did not get every answer fails.
    """

    def __init__(self, cli, folder, bound, env, *more):
        # more: tests only (test_verify.py lets the server save a draft with --allow-path).
        self.bound, self.expired, self.n = bound, False, 0
        # A one-shot native check never reopens the model. Avoid building its background
        # cache and reserving extra allocator arenas under RLIMIT_AS. STEP eval still caches.
        env = {**env, "SOLIDCRAFT_NO_MODEL_CACHE": "1", "MALLOC_ARENA_MAX": "2"}
        self.p = subprocess.Popen([cli, "mcp", "--headless", "--in", "part.sc", "--structured", *more], cwd=folder,
                                  env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                  preexec_fn=lambda: limits(bound), start_new_session=True)
        self.timer = threading.Timer(bound.wall, self.expire)
        self.timer.start()

    def __enter__(self):
        return self

    def __exit__(self, *error):
        self.timer.cancel()
        if self.p.returncode is None:
            self.kill()
            self.p.wait()
        for pipe in (self.p.stdin, self.p.stdout):
            try:
                pipe.close()
            except OSError:
                pass

    def kill(self):
        """Kill the server's whole session, while its process is not yet reaped (its id still names it)."""
        if self.p.returncode is None:
            try:
                os.killpg(self.p.pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                pass  # already gone

    def expire(self):
        self.expired = True
        self.kill()

    def stopped(self):
        """The server stopped answering or exited: say why, as eval's limits say it."""
        if self.p.returncode is None:
            os.waitid(os.P_PID, self.p.pid, os.WEXITED | os.WNOWAIT)  # exited; reaped below
            self.kill()  # anything it left running in its session
        code = self.p.wait()
        if self.expired:
            raise subprocess.TimeoutExpired("solidcraft-cli mcp", self.bound.wall)
        if code == -signal.SIGXCPU:
            raise subprocess.TimeoutExpired("solidcraft-cli mcp CPU", self.bound.cpu)
        if code == -signal.SIGKILL:
            raise ValueError("SolidCraft was killed before completion.")
        return code

    def send(self, message):
        try:
            self.p.stdin.write(json.dumps({"jsonrpc": "2.0", **message}).encode("utf-8") + b"\n")
            self.p.stdin.flush()
        except (BrokenPipeError, ValueError):
            self.stopped()
            raise ValueError("SolidCraft could not read this design.")

    def request(self, method, params):
        self.n += 1
        self.send({"id": self.n, "method": method, "params": params})
        while True:
            line = self.p.stdout.readline(REPLY + 1)
            if not line.endswith(b"\n"):
                ensure(not line, "SolidCraft's reply was too long.")
                self.stopped()
                raise ValueError("SolidCraft could not read this design.")
            message = json.loads(line)
            if isinstance(message, dict) and type(message.get("id")) is int and message["id"] == self.n \
                    and "method" not in message:
                result = message.get("result")
                ensure("error" not in message and isinstance(result, dict), "SolidCraft could not read this design.")
                return result

    def open(self):
        server = self.request("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                             "clientInfo": {"name": "arrow-cad-check", "version": VERSION}})
        ensure((server.get("serverInfo") or {}).get("version") == VERSION, "Wrong CLI version")
        self.send({"method": "notifications/initialized"})

    def tool(self, name, arguments):
        result = self.request("tools/call", {"name": name, "arguments": arguments})
        data = result.get("structuredContent")
        ensure(result.get("isError") is not True and isinstance(data, dict) and isinstance(data.get("result"), dict),
               "SolidCraft could not read this design.")
        return data["result"]

    def command(self, name, params):
        return self.tool("call_command", {"id": name, "params": params})

    def close(self):
        """End the session (its stdin) and require a clean exit."""
        self.p.stdin.close()
        code = self.stopped()
        ensure(code == 0, f"SolidCraft exited with status {code}.")


def check_native(cli, folder, section, raw, doc, key, bound, env):
    """A native section's check, in the headless server: every feature rebuilds; the section has
    1 to 16,384 placed bodies (the reviewed source exactly its reviewed count, COUNTS); and every
    placed body that a feature after the pinned import built or changed (model.body_features) is a
    closed solid, which inspect.measure measures. The imported bodies are the reviewed record's
    (its digest) wherever the layout rule lets a draft place them, so they are not measured again:
    Power alone has 14,556, past the checker's limits.
    """
    features = doc["features"]
    names, volume = [], 0.0
    with Headless(cli, folder, bound, env) as server:
        server.open()
        timeline = server.tool("inspect_design", {"measure": False, "sketches": False, "timeline": True,
                                                  "bodies": False, "joints": False})["timeline"]
        ensure(isinstance(timeline, list) and all(isinstance(item, dict) for item in timeline),
               f"{section}: incomplete rebuild. Check the timeline.")
        failed(timeline, features)
        ensure([item.get("id") for item in timeline] == [f["id"] for f in features],
               f"{section}: incomplete rebuild. Check the timeline.")
        count = server.command("inspect.measure", {"count_only": True})["body_count"]
        ensure(type(count) is int and 0 < count <= 16384, "No complete set of solid bodies.")
        if sha(raw) == DETAILS[section][key][1]:
            ensure(count == COUNTS[key], f"{section}: {count} bodies, not the reviewed {COUNTS[key]}.")
        made = server.command("model.body_features", {})["bodies"]
        own = {b["body"] for b in made if any(f["id"] != features[0]["id"] for f in b["features"])}
        if own:
            placed = server.command("inspect.measure", {"names_only": True})
            ensure(placed["body_count"] == len(placed["bodies"]) == count
                   and {b["definition"] for b in placed["bodies"]} == {b["body"] for b in made},
                   "No complete set of solid bodies.")
            names = [b["name"] for b in placed["bodies"] if b["definition"] in own]
            # Never an empty list: inspect.measure measures every body without one.
            ensure(names, "No complete set of solid bodies.")
            data = server.command("inspect.measure", {"bodies": names})
            bodies = data["bodies"]
            ensure(data["body_count"] == len(bodies) == len(names) and sorted(b["name"] for b in bodies) == sorted(names)
                   and not data.get("unmeasured_bodies") and not data.get("warnings"), "No complete set of solid bodies.")
            for b in bodies:
                solid(b)
            ensure(data["total"]["open_bodies_skipped"] == 0, "Unexpected sheet count.")
            volume = data["total"]["volume_mm3"]
            ensure(math.isfinite(volume) and volume > 0, "Invalid solid volume.")
        server.close()
    # volume_mm3: of the bodies measured, none for a draft that only moves or adds placements.
    return dict(version=VERSION, section=section, sha256=sha(raw), bodies=count, features=len(timeline),
                warnings=sum(bool(item.get("warning")) for item in timeline), measured=len(names),
                volume_mm3=round(volume, 3))


def write_part(folder, raw, key, blob, *, native):
    with zipfile.ZipFile(folder / "part.sc", "x") as z:
        z.writestr("document.json", raw)
        if native:
            z.writestr("blobs/" + EMPTY + ".step", b"")
            z.writestr("blobs/" + key + ".records", blob)
        else:
            z.writestr("blobs/" + key + ".step", blob)
        z.writestr("container.json", '{"format":"solidcraft-container/1"}')


def rebuild(root, section, raw, before=None, *, release_check=False):
    doc, _ = compare(section, raw, before)
    key, size = geometry(section, doc)
    blob = (root / key).read_bytes()
    ensure(len(blob) == size and sha(blob) == key, "Invalid geometry object.")
    with tempfile.TemporaryDirectory() as td:
        folder = Path(td)
        link_imports(folder, root)  # read-only: a draft's own evaluation is never kept
        write_part(folder, raw, key, blob, native=section in DETAILS)
        # Native evaluator receives no tokens, no shell and no user-controlled paths.
        bound = budget(section, raw, release_check=release_check)
        env = {"HOME": td, "TMPDIR": td, "RAYON_NUM_THREADS": "2"}  # its temporary files go with td
        if bound.gib > 2:
            env["MALLOC_ARENA_MAX"] = "2"
        if section in DETAILS:
            return check_native(root.resolve() / "solidcraft-cli", folder, section, raw, doc, key, bound, env)
        # A STEP section: eval measures its every body, a few hundred at most, from the converted import.
        p = subprocess.run([root.resolve() / "solidcraft-cli", "eval", "--in", "part.sc",
                            "--quiet", "--json-out", "report.json"], cwd=td, env=env,
                           stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                           preexec_fn=lambda: limits(bound), timeout=bound.wall)
        if p.returncode == -24:
            raise subprocess.TimeoutExpired(section + " CPU", bound.cpu)
        if p.returncode == -9:
            raise ValueError(f"{section}: SolidCraft was killed before completion.")
        report = folder / "report.json"
        ensure(p.returncode == 0 or report.is_file(),
               f"{section}: SolidCraft exited with status {p.returncode} without a report.")
        ensure(report.is_file() and 0 < report.stat().st_size < 8 * 1024**2, "SolidCraft could not read this design.")
        data = json.loads(report.read_bytes())
    timeline = data["timeline"]
    for n, item in enumerate(timeline):
        if item.get("error") or item.get("rolled_back"):
            raise ValueError(f"Feature {n + 1} failed to rebuild. Check its references in SolidCraft.")
    ensure(p.returncode == 0, f"{section}: SolidCraft exited with status {p.returncode} after writing a report.")
    ensure(len(timeline) == len(doc["features"]), f"{section}: incomplete rebuild. Check the timeline.")
    bodies = data["bodies"]
    ensure(0 < len(bodies) == data["body_count"] <= 512, "No complete set of solid bodies.")
    for b in bodies:
        solid(b)
    ensure(data["total"]["open_bodies_skipped"] == 0, "Unexpected sheet count.")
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
        print(json.dumps({"converted_imports_cpu_s": install(root)}), flush=True)
        for name in SECTIONS:
            # The landing gear is published separately; until it is on main, PRs without it are fine.
            optional = name == "landing-gear" or name in DETAILS
            raw = snapshot(head, name, allow_missing=optional)
            before = snapshot(base, name, allow_missing=optional)
            if raw is None:
                if before is not None:
                    ensure(REMOVALS.get(name) == sha(before), "A published section was removed.")
                    print(json.dumps({"section": name, "removed": "reviewed removal", "sha256": sha(before)}), flush=True)
                    continue
                print(json.dumps({"section": name, "skipped": "not published at base or head"}), flush=True)
                continue
            if before is None:
                reviewed = {v[1] for v in DETAILS[name].values()} if name in DETAILS else {GEAR_BASELINE}
                ensure(optional and sha(raw) in reviewed, "Unreviewed section baseline.")
            report = rebuild(root, name, raw, before, release_check=True)
            print(json.dumps(report), flush=True)
    print("Rebuild only. Fit, tolerances, materials and engineering acceptance require human review.")


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "install":
        print(json.dumps({"converted_imports_cpu_s": install(Path(sys.argv[2]).resolve())}), flush=True)
    elif len(sys.argv) == 4 and sys.argv[1] == "ci":
        try:
            ci(*sys.argv[2:])
        except ValueError as error:
            # Our own messages (ensure) and JSON errors: say what to fix, without a traceback.
            raise SystemExit(f"CAD check failed: {error}")
    else:
        raise SystemExit("verify.py install DIRECTORY | ci BASE HEAD")
