"""SolidCraft upgrade gate: rebuild every published design with two releases and compare them.

    python3 -I gate.py compare --old-pin FILE --new-pin FILE [--old-cli PATH --new-cli PATH]
                               [--work DIR] [--markdown FILE] [--timeout SECONDS]
    python3 -I gate.py projects

compare exits 0 when every design rebuilds identically, 1 on any difference and 2 when the gate
itself could not run. Without --old-cli/--new-cli it installs both releases' CLIs for this machine
from the pins (verify.py checks each archive against its SHA-256).

Published designs are the SolidCraft JSON files in each project's CAD folders on its default
branch, read from a partial bare clone: nothing is checked out and no repository code runs.
Geometry that a design imports (blobs/<sha256>.step or .records) comes from Arrow's public store,
checked against its name, and is packed with the design into a .sc container as verify.py does.

The two rebuilds must agree on: exit status; which timeline features fail or roll back; the
number of bodies; and per body, matched by name (then by order among equal names): closed, faces,
edges, vertices, face types, volume, area and mass (relative 1e-7 plus absolute 1e-6), centre of
mass and bounding box (1e-5 mm). Changed warning text is reported but does not fail the gate.
Standard library only, like verify.py.
"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

# python3 -I leaves this script's folder off sys.path; verify.py lives next to it.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import verify  # noqa: E402

# Published designs: JSON files in these folders on each repository's default branch. The same
# projects and folders as lib.mjs GITHUB_REPOS and CAD_FOLDERS (scripts/cad/test/folders.test.mjs).
PROJECTS = {
    "quiver": ("Arrow-air/project-quiver", ("cad/solidcraft/",)),
    "longshot": ("Arrow-air/project-longshot", ("cad/solidcraft/",)),
    "caribou": ("Arrow-air/project-caribou", verify.FOLDERS),
}
MAX_DESIGN = 8 * 1024**2  # lib.mjs MAX_DOCUMENT_BYTES
MAX_OBJECT = 512 * 1024**2
MAX_REPORT = 64 * 1024**2
BLOB = re.compile(r"blobs/([0-9a-f]{64})\.(step|records)")

RELATIVE, ABSOLUTE = 1e-7, 1e-6  # volume, area and mass
POSITION = 1e-5  # mm, for the centre of mass and the bounding box
EXACT = ("closed", "faces", "edges", "vertices", "face_types")
MEASURES = ("volume_mm3", "area_mm2", "mass_g")
# Both releases get the same worker count, so parallel sums add up in a comparable order.
CLI_ENV = {"RAYON_NUM_THREADS": "4", "PATH": "/usr/bin:/bin"}


# ---- comparing two reports (pure functions; test_gate.py) ----

def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def close(a, b, relative, absolute):
    if not (is_number(a) and is_number(b)):
        return a == b
    if not (math.isfinite(a) and math.isfinite(b)):
        return a == b
    return abs(a - b) <= absolute + relative * max(abs(a), abs(b))


def points_close(a, b):
    if not (isinstance(a, list) and isinstance(b, list)):
        return a == b
    return len(a) == len(b) and all(close(x, y, 0, POSITION) for x, y in zip(a, b))


def shorten(text, limit=120):
    text = " ".join(str(text).split())
    return text if len(text) <= limit else text[:limit - 1] + "…"


def show(value):
    return f"{value:,.6f}".rstrip("0").rstrip(".") if is_number(value) else str(value)


def compare_timeline(old, new, failures, notes):
    if len(old) != len(new):
        failures.append(f"timeline has {len(old)} → {len(new)} features")
    for index, (a, b) in enumerate(zip(old, new)):
        name = f"feature {index + 1}" + (f" ({shorten(b.get('name'), 40)})" if b.get("name") else "")
        if bool(a.get("error")) != bool(b.get("error")):
            failures.append(f"{name}: new error: {shorten(b['error'])}" if b.get("error") else f"{name}: error fixed")
        elif a.get("error") != b.get("error"):
            notes.append(f"{name}: error text changed to {shorten(b['error'])}")
        if bool(a.get("rolled_back")) != bool(b.get("rolled_back")):
            failures.append(f"{name}: rolled back {bool(a.get('rolled_back'))} → {bool(b.get('rolled_back'))}")
        if (a.get("warning") or None) != (b.get("warning") or None):
            notes.append(f"{name}: warning {shorten(a.get('warning'))!r} → {shorten(b.get('warning'))!r}")


def pair_bodies(old, new):
    """(label, old body, new body) by name, in order among bodies of the same name; None if missing."""
    def by_name(bodies):
        groups = {}
        for body in bodies:
            groups.setdefault(str(body.get("name")), []).append(body)
        return groups

    old_groups, new_groups = by_name(old), by_name(new)
    pairs = []
    for name in dict.fromkeys([*old_groups, *new_groups]):
        a, b = old_groups.get(name, []), new_groups.get(name, [])
        count = max(len(a), len(b))
        for i in range(count):
            label = name if count == 1 else f"{name} #{i + 1}"
            pairs.append((label, a[i] if i < len(a) else None, b[i] if i < len(b) else None))
    return pairs


def compare_body(a, b):
    problems = [f"{key} {show(a.get(key))} → {show(b.get(key))}" for key in EXACT if a.get(key) != b.get(key)]
    problems += [f"{key} {show(a.get(key))} → {show(b.get(key))}"
                 for key in MEASURES if not close(a.get(key), b.get(key), RELATIVE, ABSOLUTE)]
    if not points_close(a.get("center_of_mass"), b.get("center_of_mass")):
        problems.append(f"center_of_mass {a.get('center_of_mass')} → {b.get('center_of_mass')}")
    box_a, box_b = a.get("bbox") or {}, b.get("bbox") or {}
    for corner in ("min", "max"):
        if not points_close(box_a.get(corner), box_b.get(corner)):
            problems.append(f"bbox {corner} {box_a.get(corner)} → {box_b.get(corner)}")
    return problems


def compare(old, new):
    """Differences between two rebuilds of one design, as (failures, notes).

    old and new are {"exit": status or "timeout", "report": the CLI's --json-out data or None}.
    """
    failures, notes = [], []
    timed_out = [name for name, run in (("old", old), ("new", new)) if run["exit"] == "timeout"]
    if timed_out:
        return [f"the {' and '.join(timed_out)} release timed out"], notes
    if old["exit"] != new["exit"]:
        failures.append(f"exit status {old['exit']} → {new['exit']}")
    a, b = old.get("report"), new.get("report")
    if a is None or b is None:
        # Without both reports nothing shows the rebuilds agree, so this never passes.
        missing = "neither release" if a is b else f"only the {'old' if b is None else 'new'} release"
        failures.append(f"{missing} wrote a report")
        return failures, notes
    compare_timeline(a.get("timeline") or [], b.get("timeline") or [], failures, notes)
    if a.get("body_count") != b.get("body_count"):
        failures.append(f"body count {a.get('body_count')} → {b.get('body_count')}")
    differing = []
    for label, body_a, body_b in pair_bodies(a.get("bodies") or [], b.get("bodies") or []):
        if body_a is None or body_b is None:
            differing.append(f'body "{label}" only in the {"old" if body_b is None else "new"} release')
        elif problems := compare_body(body_a, body_b):
            differing.append(f'body "{label}": ' + "; ".join(problems))
    failures += differing[:20]
    if len(differing) > 20:
        failures.append(f"… and {len(differing) - 20} more bodies differ")
    return failures, notes


# ---- the summary ----

def summary(results, old_version, new_version, skipped=()):
    """Markdown: one row per design, then the differences and notes."""
    different = [r for r in results if r["failures"]]
    lines = [f"### SolidCraft upgrade gate: {old_version} → {new_version}", "",
             "| Design | Bodies | Volume mm³, old → new | Verdict |", "| --- | --- | --- | --- |"]
    for r in results:
        bodies = r["bodies"][0] if r["bodies"][0] == r["bodies"][1] else f"{r['bodies'][0]} → {r['bodies'][1]}"
        volume = f"{show(r['volume'][0])} → {show(r['volume'][1])}"
        verdict = "**different**" if r["failures"] else "identical"
        lines.append(f"| {r['project']} `{r['path']}` | {bodies} | {volume} | {verdict} |")
    lines.append("")
    if different:
        lines.append(f"{len(different)} of {len(results)} designs rebuilt differently:")
        lines += [f"- {r['project']} `{r['path']}`: {failure}" for r in different for failure in r["failures"]]
    else:
        lines.append(f"All {len(results)} designs rebuilt identically.")
    notes = [f"- {r['project']} `{r['path']}`: {note}" for r in results for note in r["notes"]]
    if notes:
        lines += ["", "Notes (not failures):", *notes[:40]]
    if skipped:
        lines += ["", "Skipped (not SolidCraft designs):", *[f"- {s}" for s in skipped]]
    return "\n".join(lines) + "\n"


# ---- fetching and rebuilding (network and CLIs) ----

def git(*args, cwd=None):
    env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": os.environ.get("HOME", "/"),
           "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull}
    return subprocess.run(["git", *args], cwd=cwd, env=env, check=True, capture_output=True, timeout=300).stdout


def published_designs(work):
    """(project, path, raw bytes) for every JSON file in each project's CAD folders on its default branch."""
    designs = []
    for project, (repository, folders) in PROJECTS.items():
        clone = work / "repos" / (project + ".git")
        shutil.rmtree(clone, ignore_errors=True)
        clone.parent.mkdir(parents=True, exist_ok=True)
        # Trees now, file contents on demand; a bare clone never checks out or runs anything.
        git("clone", "--bare", "--quiet", "--filter=blob:none", "--depth=1", "--no-tags",
            f"https://github.com/{repository}.git", str(clone))
        listing = git("ls-tree", "-r", "-z", "HEAD", "--", *folders, cwd=clone)
        for entry in filter(None, listing.split(b"\0")):
            meta, path = entry.split(b"\t", 1)
            mode, kind, oid = meta.decode("ascii").split()
            path = path.decode("utf-8")
            if kind != "blob" or not path.endswith(".json"):
                continue
            verify.ensure(mode == "100644", f"{project} {path} is not a regular file")
            verify.ensure(int(git("cat-file", "-s", oid, cwd=clone)) <= MAX_DESIGN, f"{project} {path} is over 8 MiB")
            designs.append((project, path, git("cat-file", "blob", oid, cwd=clone)))
    return designs


def file_sha256(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def fetch_object(digest, objects):
    """A public geometry object, downloaded once per work folder and checked against its name."""
    path = objects / digest
    if path.is_file() and file_sha256(path) == digest:
        return path
    objects.mkdir(parents=True, exist_ok=True)
    if digest == verify.EMPTY or any(digest in records for records in verify.DETAILS.values()):
        verify.records(objects)
        return path
    partial = objects / (digest + ".part")
    with urllib.request.urlopen(verify.STORE + digest, timeout=120) as response, partial.open("wb") as out:
        size = 0
        while chunk := response.read(1 << 20):
            size += len(chunk)
            verify.ensure(size <= MAX_OBJECT, f"Object {digest} is over {MAX_OBJECT} bytes")
            out.write(chunk)
    verify.ensure(file_sha256(partial) == digest, f"Object {digest} does not match its SHA-256")
    partial.replace(path)
    return path


def blob_refs(design):
    """(sha256, extension) for each blobs/<sha256>.step or .records that an import feature names."""
    refs = set()
    for feature in design.get("features") or []:
        if isinstance(feature, dict) and feature.get("type") == "import":
            for key in ("step_blob", "records_blob"):
                value = feature.get(key)
                match = BLOB.fullmatch(value) if isinstance(value, str) else None
                if match:
                    refs.add((match[1], match[2]))
    return sorted(refs)


def prepare(raw, design, objects, folder):
    """The file to rebuild: the JSON itself, or a .sc container holding it and its imported geometry."""
    folder.mkdir(parents=True, exist_ok=True)
    refs = blob_refs(design)
    if not refs:
        source = folder / "design.json"
        source.write_bytes(raw)
        return source
    source = folder / "design.sc"
    with zipfile.ZipFile(source, "x") as container:
        container.writestr("document.json", raw)
        for digest, extension in refs:
            container.write(fetch_object(digest, objects), f"blobs/{digest}.{extension}")
        container.writestr("container.json", '{"format":"solidcraft-container/1"}')
    return source


def cli_version(cli):
    output = subprocess.run([str(cli), "--version"], env={**CLI_ENV, "HOME": tempfile.gettempdir()},
                            capture_output=True, text=True, timeout=60).stdout.strip()
    return output.removeprefix("solidcraft-cli ")


def rebuild(cli, source, folder, timeout):
    """One release rebuilds one design in a fresh folder with its own HOME."""
    folder.mkdir(parents=True)
    home = folder / "home"
    home.mkdir()
    shutil.copyfile(source, folder / source.name)
    try:
        process = subprocess.run([str(cli), "eval", "--in", source.name, "--quiet", "--json-out", "report.json"],
                                 cwd=folder, env={**CLI_ENV, "HOME": str(home)}, stdin=subprocess.DEVNULL,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=timeout)
    except subprocess.TimeoutExpired:
        return {"exit": "timeout", "report": None}
    report_file = folder / "report.json"
    report = None
    if report_file.is_file() and 0 < report_file.stat().st_size <= MAX_REPORT:
        try:
            report = json.loads(report_file.read_bytes())
        except ValueError:
            report = None
    (folder / "stderr.txt").write_bytes(process.stderr[-64 * 1024:])
    return {"exit": process.returncode, "report": report if isinstance(report, dict) else None}


def run_compare(args):
    old_pin, new_pin = verify.load_pin(Path(args.old_pin)), verify.load_pin(Path(args.new_pin))
    with tempfile.TemporaryDirectory(prefix="solidcraft-gate-") as scratch:
        work = Path(args.work).resolve() if args.work else Path(scratch)
        if args.old_cli:
            clis = {"old": Path(args.old_cli).resolve(), "new": Path(args.new_cli).resolve()}
        else:
            print(f"Installing SolidCraft {old_pin['version']} and {new_pin['version']} for {verify.cli_platform()}", flush=True)
            clis = {name: verify.install_cli(work / "cli" / name, pin) for name, pin in (("old", old_pin), ("new", new_pin))}
        for name, pin in (("old", old_pin), ("new", new_pin)):
            found = cli_version(clis[name])
            verify.ensure(found == pin["version"], f"--{name}-cli is SolidCraft {found or '?'}, not {pin['version']}")

        designs = published_designs(work)
        verify.ensure(designs, "No published designs found. Check the repositories and CAD folders.")
        results, skipped = [], []
        rebuilds = work / "rebuilds"
        shutil.rmtree(rebuilds, ignore_errors=True)
        for index, (project, path, raw) in enumerate(designs):
            try:
                design = json.loads(raw.decode("utf-8"), object_pairs_hook=verify.unique)
            except ValueError:
                design = None
            if not isinstance(design, dict) or not isinstance(design.get("format"), str) or not design["format"].startswith("solidcraft/"):
                skipped.append(f"{project} `{path}`")
                continue
            folder = rebuilds / f"{index:03d}-{project}-{re.sub('[^A-Za-z0-9._-]+', '_', path)}"
            source = prepare(raw, design, work / "objects", folder)
            started = time.monotonic()
            runs = {name: rebuild(clis[name], source, folder / name, args.timeout) for name in ("old", "new")}
            failures, notes = compare(runs["old"], runs["new"])
            counts = [(r["report"] or {}).get("body_count") for r in runs.values()]
            volumes = [((r["report"] or {}).get("total") or {}).get("volume_mm3") for r in runs.values()]
            results.append(dict(project=project, path=path, bodies=counts, volume=volumes, failures=failures, notes=notes))
            print(f"{project} {path}: {'different' if failures else 'identical'} ({time.monotonic() - started:.0f} s)", flush=True)
        verify.ensure(results, "None of the published JSON files is a SolidCraft design.")

    text = summary(results, old_pin["version"], new_pin["version"], skipped)
    print("\n" + text, flush=True)
    if args.markdown:
        Path(args.markdown).write_text(text, "utf-8")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as out:
            out.write(text)
    return 1 if any(r["failures"] for r in results) else 0


def main(argv):
    parser = argparse.ArgumentParser(prog="gate.py", description="SolidCraft upgrade gate (see the module docstring).")
    commands = parser.add_subparsers(dest="command", required=True)
    compare_command = commands.add_parser("compare", help="rebuild every published design with both releases")
    compare_command.add_argument("--old-pin", required=True, help="solidcraft.json of the release in use")
    compare_command.add_argument("--new-pin", required=True, help="solidcraft.json of the candidate release")
    compare_command.add_argument("--old-cli", help="an installed CLI for the old pin (default: download it)")
    compare_command.add_argument("--new-cli", help="an installed CLI for the new pin (default: download it)")
    compare_command.add_argument("--work", help="keep clones, objects and reports here (default: a temporary folder)")
    compare_command.add_argument("--markdown", help="also write the summary table to this file")
    compare_command.add_argument("--timeout", type=float, default=900, help="seconds per rebuild (default 900)")
    commands.add_parser("projects", help="print the repositories and CAD folders the gate reads, as JSON")
    args = parser.parse_args(argv)
    if args.command == "projects":
        print(json.dumps({name: {"repository": repo, "folders": list(folders)} for name, (repo, folders) in PROJECTS.items()}))
        return 0
    if bool(args.old_cli) != bool(args.new_cli):
        parser.error("give both --old-cli and --new-cli, or neither")
    try:
        return run_compare(args)
    except Exception as error:  # noqa: BLE001 — any failure to run the gate is exit 2, not a verdict
        print(f"gate.py: could not compare: {type(error).__name__}: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
