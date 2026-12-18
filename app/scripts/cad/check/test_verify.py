"""Offline checks with CAD_STORE and CARIBOU_ROOT set."""
from pathlib import Path
import json
import math
import os
import resource
import subprocess
import tempfile
import unittest
import zipfile
import verify

FIXTURES = Path(__file__).resolve().parent.parent / "test" / "fixtures" / "caribou-pt15"


def column(t):
    """A stored transform (one list per column) as row-major 4x4."""
    return [[t[c][r] for c in range(4)] for r in range(4)]


def times(a, b):
    return [[sum(a[r][k] * b[k][c] for k in range(4)) for c in range(4)] for r in range(4)]


def inverse(m):
    """Of a rigid transform."""
    rt = [[m[c][r] for c in range(3)] for r in range(3)]
    t = [-sum(rt[r][k] * m[k][3] for k in range(3)) for r in range(3)]
    return [rt[0] + [t[0]], rt[1] + [t[1]], rt[2] + [t[2]], [0, 0, 0, 1]]


class RebuildTest(unittest.TestCase):
    def source(self, name):
        candidates = [Path(os.environ["CARIBOU_ROOT"]) / folder / (name + ".json") for folder in verify.FOLDERS]
        return next(p for p in candidates if p.is_file()).read_bytes()

    def test_baselines(self):
        for name, count in (("frame", 63), ("mounts-and-guides", 20)):
            raw = self.source(name)
            report = verify.rebuild(Path(os.environ["CAD_STORE"]), name, raw, raw)
            self.assertEqual(report["bodies"], count)
            self.assertEqual(report["sha256"], verify.sha(raw))

    def test_converted_imports(self):
        # install() converted each accepted STEP import once, read-only (verify.warm()), and a rebuild
        # reads that copy: converting the 17 Dec frame again is past DEFAULT on the checker's CPUs.
        store = Path(os.environ["CAD_STORE"])
        cache = store / "imports"
        spent = json.loads((store / "imports.json").read_bytes())
        self.assertEqual(spent.keys(), {d for name in verify.IMPORT_NAMES for d in verify.SECTIONS[name]})
        kept = sorted(cache.iterdir())
        self.assertEqual(len(kept), len(spent))
        self.assertTrue(all(f.suffix == ".step-import" and not os.access(f, os.W_OK) for f in kept))
        self.assertFalse(os.access(cache, os.W_OK))
        for name, file in verify.IMPORT_NAMES.items():
            raw = self.source(name)
            self.assertEqual(json.loads(raw)["features"][0]["file"], file, "the import's name keys its copy")
            start = resource.getrusage(resource.RUSAGE_CHILDREN)
            verify.rebuild(store, name, raw, raw)
            end = resource.getrusage(resource.RUSAGE_CHILDREN)
            cpu = end.ru_utime - start.ru_utime + end.ru_stime - start.ru_stime
            converted = spent[verify.geometry(name, json.loads(raw))[0]]
            self.assertLess(cpu, converted / 2, f"{name} converted its STEP import again")
        self.assertEqual(sorted(cache.iterdir()), kept)

    def test_native_rebuilds(self):
        # The shared checker must work on the native sections *before* Caribou can land them: every
        # native section of every complete release, as release-section.mjs splits it from the release.
        store = Path(os.environ["CAD_STORE"])
        split = Path(__file__).with_name("release-section.mjs")
        app = Path(__file__).resolve().parents[3]
        counts = {  # body_names lists definitions; the evaluator returns every installed occurrence.
            "d6b85169ed3b3230012ad8705862fff5f37db8cb23ec5bb912ff138e3a4e5819": "src/modules/cad/details.json",
            "7ff1754f8b2b0ff3c3cb8053e908b7ba4cf0998a199d453a1357c1287bc69c1d": "src/modules/cad/details-2026-12-17.json",
        }
        self.assertEqual(counts.keys(), verify.RELEASES.keys())
        done = set()
        for archive, (size, held) in verify.RELEASES.items():
            self.assertEqual(verify.sha((store / archive).read_bytes()), archive)
            details = json.loads((app / counts[archive]).read_bytes())
            self.assertEqual(details.keys(), verify.DETAILS.keys())
            self.assertEqual(held.keys(), verify.DETAILS.keys())
            with zipfile.ZipFile(store / archive) as package:
                aircraft = package.read("document.json")
            for name, record in held.items():
                _, digest, _ = verify.DETAILS[name][record]
                with self.subTest(release=archive[:8], section=name):
                    raw = subprocess.check_output(["node", split, name, record], input=aircraft, timeout=30)
                    self.assertEqual(verify.sha(raw), digest)
                    self.assertEqual(details[name]["records"], record)
                    self.assertEqual(details[name]["src"], digest)
                    if record in done:
                        continue  # the same section in both releases: rebuilt once
                    done.add(record)
                    ordinary = (200, 180, 2) if name == "power" else (103, 55, 2)
                    self.assertEqual(verify.budget(name, raw), ordinary)  # the HTTP worker
                    self.assertEqual(verify.budget(name, raw + b" ", release_check=True), ordinary)
                    self.assertEqual(verify.budget(name, raw, release_check=True), verify.RELEASE.get(name, ordinary))
                    start = resource.getrusage(resource.RUSAGE_CHILDREN)
                    result = verify.rebuild(store, name, raw, release_check=True)
                    end = resource.getrusage(resource.RUSAGE_CHILDREN)
                    cpu = end.ru_utime + end.ru_stime - start.ru_utime - start.ru_stime
                    self.assertEqual(result["bodies"], details[name]["count"])
                    print(f'{name} ({archive[:8]}): {result["bodies"]} bodies, {cpu:.1f} CPU seconds', flush=True)

    def test_published_aircraft_sections(self):
        for name in verify.DETAILS:
            if not any((Path(os.environ["CARIBOU_ROOT"]) / d / (name + ".json")).is_file()
                       for d in verify.FOLDERS):
                continue
            raw = self.source(name)
            with self.subTest(section=name):
                data = verify.parse(name, raw)
                data["features"][0]["records_blob"] = "blobs/" + "0" * 64 + ".records"
                with self.assertRaises(ValueError):
                    verify.parse(name, json.dumps(data, separators=(",", ":")).encode())

    def test_reject_before_cli(self):
        raw = self.source("frame")
        self.assertRaises(ValueError, verify.parse, "mounts-and-guides", raw)
        self.assertRaises(ValueError, verify.parse, "frame", b'{"a":1,"a":2}')
        for key, value in [("occurrences", []), ("links", ["unapproved"]), ("units", "in")]:
            changed = json.dumps({**json.loads(raw), key: value}).encode()
            self.assertRaises(ValueError, verify.rebuild, Path("/absent"), "frame", changed, raw)

    def test_linked_drafts(self):
        # Edit all and Make this one independent, made with the CLI on the published section.
        base = (FIXTURES / "mounts-and-guides.json").read_bytes()
        for name in ("mounts-edit-all.json", "mounts-independent.json"):
            report = verify.rebuild(Path(os.environ["CAD_STORE"]), "mounts-and-guides", (FIXTURES / name).read_bytes(), base)
            self.assertEqual(report["bodies"], 20)

    def test_linked_sketch(self):
        """A sketch on a face with the face's edges projected into it (the editor's default before
        this check) is refused. After Break Link, as Review draft converts it, the same cut rebuilds.
        The app finds the same links first (design-links.mjs, test/design-links.test.mjs)."""
        store = Path(os.environ["CAD_STORE"])
        base = (FIXTURES / "mounts-and-guides.json").read_bytes()
        with self.assertRaisesRegex(ValueError, "^External references are not supported.$"):
            verify.rebuild(store, "mounts-and-guides", (FIXTURES / "mounts-cut-linked.json").read_bytes(), base)
        report = verify.rebuild(store, "mounts-and-guides", (FIXTURES / "mounts-cut-unlinked.json").read_bytes(), base)
        self.assertEqual((report["bodies"], report["features"]), (20, 3))
        # The cable path through each of the six battery guides: 3,107.246 mm3 apiece.
        before = verify.rebuild(store, "mounts-and-guides", base, base)["volume_mm3"]
        self.assertAlmostEqual(before - report["volume_mm3"], 6 * 3107.246, places=2)

    def test_make_independent_with_the_pinned_cli(self):
        """The editor's Make this one independent, run by the pinned SolidCraft on Caribou main.

        The checker must accept the result and every body must stay exactly where it was. A
        SolidCraft release that saves the copy differently fails here, on its upgrade PR.
        """
        store, name = Path(os.environ["CAD_STORE"]), "mounts-and-guides"
        raw = self.source(name)
        doc = json.loads(raw)
        occurrence = {o["id"]: o for o in doc["occurrences"]}
        # "[BatGuide_LB_P]:1" in the 16 Dec baseline, "[BatGuide_LB_P]" in the 17 Dec one.
        r = next(o for o in doc["occurrences"] if "[BatGuide_LB_P]" in o["name"])
        path = [r["id"]]
        while occurrence[path[0]]["parent"]:
            path.insert(0, next(o["id"] for o in doc["occurrences"] if o["component"] == occurrence[path[0]]["parent"]))
        label = "/".join(occurrence[i]["name"] for i in path)
        guides = sorted(n for n, c in doc["body_components"].items() if c == r["component"])
        key, size = verify.geometry(name, doc)
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)

            def run(steps, save=None, text=raw):
                with zipfile.ZipFile(work / "in.sc", "w") as z:
                    z.writestr("document.json", text)
                    z.writestr("blobs/" + key + ".step", (store / key).read_bytes())
                    z.writestr("container.json", '{"format":"solidcraft-container/1"}')
                (work / "steps.json").write_text(json.dumps(steps))
                args = [store / "solidcraft-cli", "run", work / "steps.json", "--in", work / "in.sc", "--results"]
                out = subprocess.run(args + (["--save", save] if save else []), capture_output=True, text=True, check=True)
                return json.loads(out.stdout)

            def report(text):
                with zipfile.ZipFile(work / "eval.sc", "w") as z:
                    z.writestr("document.json", text)
                    z.writestr("blobs/" + key + ".step", (store / key).read_bytes())
                    z.writestr("container.json", '{"format":"solidcraft-container/1"}')
                subprocess.run([store / "solidcraft-cli", "eval", work / "eval.sc", "--quiet", "--json-out", work / "r.json"], check=True)
                return sorted(json.dumps([round(b[k], 6) for k in ("volume_mm3", "area_mm2")] + [round(x, 6) for x in b["center_of_mass"]])
                              for b in json.loads((work / "r.json").read_bytes())["bodies"])

            copy = [{"command": "component.create", "params": {"name": "Independent guide", "parent": r["parent"], "activate": False}},
                    {"command": "component.copy_bodies", "params": {
                        "bodies": [g + " (" + label + ")" for g in guides], "component": "Independent guide"}}]
            measure = [{"command": "occurrence.properties", "params": {"occurrence": r["id"], "path": path}},
                       {"command": "occurrence.properties", "params": {"occurrence": "Independent guide:1"}}]
            results = run(copy + measure)
            copies = results[1]["bodies"]
            a, b = results[-2]["total"], results[-1]["total"]
            fix = []
            if not all(math.isclose(x, y, abs_tol=1e-6) for x, y in zip(a["center_of_mass"], b["center_of_mass"])):
                # SolidCraft 0.66 leaves body_offsets off a copy, as the bridge corrects it.
                w = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
                for i in path:
                    w = times(w, column(occurrence[i]["transform"]))
                m = times(times(w, column(doc["body_offsets"][guides[0]])), inverse(w))
                fix = [{"command": "component.activate", "params": {"component": "Independent guide"}},
                       {"command": "solid.move", "params": {"bodies": copies, "name": "Restore STEP offset", "matrix": m[:3]}}]
            delete = [{"command": "selection.delete", "params": {"occurrences": [r["id"]]}}]
            run(copy + fix + delete, save=work / "out.sc")
            with zipfile.ZipFile(work / "out.sc") as z:
                draft = z.read("document.json")
            self.assertEqual(verify.layout_changes(doc, json.loads(draft))["independent"][0][0], r["id"])
            self.assertEqual(verify.rebuild(store, name, draft, raw)["bodies"], 20)
            self.assertEqual(report(draft), report(raw), "a body moved")

    def test_new_part_and_move_with_the_pinned_cli(self):
        """A new part and a moved one, made by the pinned SolidCraft on Caribou main (decision d-b5c91).

        A 40 x 20 x 3 mm plate as a part of its own under a battery bay, then Unlock Contents (the
        imported rigid group holds every part) and one battery guide moved 5 mm along x. The checker
        must accept it, and exactly that guide moves and that plate appears. A SolidCraft release that
        saves these differently fails here, on its upgrade PR.
        """
        store, name = Path(os.environ["CAD_STORE"]), "mounts-and-guides"
        raw = self.source(name)
        doc = json.loads(raw)
        guide = next(o for o in doc["occurrences"] if "[BatGuide_LF_N]" in o["name"])
        top = next(o for o in doc["occurrences"] if o["parent"] == 0)
        key, size = verify.geometry(name, doc)
        steps = [
            {"command": "component.create", "params": {"name": "Bay plate", "parent": top["component"], "activate": True}},
            {"command": "sketch.create", "params": {"plane": "XY", "offset": "-55 mm"}},
            {"command": "sketch.rectangle.two_point", "params": {"p0": [175, -790], "p1": [215, -770]}},
            {"command": "sketch.finish", "params": {}},
            {"command": "solid.extrude", "params": {"distance": "3 mm"}},
            {"command": "component.activate", "params": {"component": 0}},
            {"command": "component.unlock", "params": {"component": top["component"]}},
            {"command": "occurrence.move", "params": {"occurrence": guide["id"], "translate": [5, 0, 0]}},
        ]
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)

            def package(text, path):
                with zipfile.ZipFile(path, "w") as z:
                    z.writestr("document.json", text)
                    z.writestr("blobs/" + key + ".step", (store / key).read_bytes())
                    z.writestr("container.json", '{"format":"solidcraft-container/1"}')
                return path

            def bodies(text):
                subprocess.run([store / "solidcraft-cli", "eval", package(text, work / "eval.sc"), "--quiet",
                                "--json-out", work / "r.json"], check=True)
                return [(round(b["volume_mm3"], 6), [round(x, 6) for x in b["center_of_mass"]])
                        for b in json.loads((work / "r.json").read_bytes())["bodies"]]

            (work / "steps.json").write_text(json.dumps(steps))
            subprocess.run([store / "solidcraft-cli", "run", work / "steps.json", "--in", package(raw, work / "in.sc"),
                            "--save", work / "out.sc", "--quiet"], check=True)
            with zipfile.ZipFile(work / "out.sc") as z:
                draft = z.read("document.json")
            changes = verify.layout_changes(doc, json.loads(draft))
            self.assertEqual((len(changes["parts"]), len(changes["placements"])), (1, 1))
            self.assertEqual(changes["moved"], [guide["id"]])
            self.assertEqual(changes["unlocked"], [g["id"] for g in doc["assembly"]["rigid_groups"]])
            self.assertEqual(verify.rebuild(store, name, draft, raw)["bodies"], 21)
            before, after = bodies(raw), bodies(draft)
            added = [b for b in after if b not in before]
            gone = [b for b in before if b not in after]
            self.assertEqual(len(gone), 1, "exactly one body moves")
            moved = [b for b in added if b[0] == gone[0][0]]
            self.assertEqual(len(moved), 1)
            self.assertEqual([round(a - b, 6) for a, b in zip(moved[0][1], gone[0][1])], [5, 0, 0])
            plate = [b for b in added if b is not moved[0]]
            self.assertEqual([round(b[0], 3) for b in plate], [2400])

    def test_failed_feature(self):
        name = "mounts-and-guides"
        raw = self.source(name)
        doc = json.loads(raw)
        doc["features"].append({'about': {'type': 'centre'},
                                'bodies': ['No such solid'],
                                'component': 22,
                                'factor': '1.01',
                                'id': 45,
                                'name': 'Scale',
                                'origin': [0.0, 0.0, 0.0],
                                'param_names': ['d1'],
                                'suppressed': False,
                                'type': 'scale'})
        doc["next_id"] += 1
        with self.assertRaisesRegex(ValueError, "Feature 2"):
            verify.rebuild(Path(os.environ["CAD_STORE"]), name, json.dumps(doc).encode(), raw)


if __name__ == "__main__":
    unittest.main()
