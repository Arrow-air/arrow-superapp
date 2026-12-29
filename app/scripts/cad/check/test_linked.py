"""Offline tests for verify.py's layout rule: new parts, placements, moves and Make this one
independent, and nothing else (no CLI, no network).

Runs the cases in ../test/fixtures/caribou-pt15/layout-cases.json, the same ones
../test/placements.test.mjs runs against scripts/cad/placements.mjs.
"""
import copy
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I leaves the script's folder out
import verify  # noqa: E402

FIXTURES = Path(__file__).resolve().parent.parent / "test" / "fixtures" / "caribou-pt15"
SECTION = "mounts-and-guides"
KINDS = ("independent", "parts", "placements", "moved", "unlocked", "joints")


def fixture(name):
    return (FIXTURES / name).read_bytes()


def patch(doc, ops):
    """A path step is a key, an index, or {"id": N} for the list item with that id."""
    def step(node, key):
        if isinstance(key, dict):
            return next(i for i, x in enumerate(node) if isinstance(x, dict) and x.get("id") == key["id"])
        return key

    def parent(path):
        node = doc
        for key in path[:-1]:
            node = node[step(node, key)]
        return node, step(node, path[-1])

    for op, path, *value in ops:
        if op == "push":
            parent(path + [0])[0].append(value[0])
            continue
        node, key = parent(path)
        if op == "set":
            node[key] = value[0]
        elif op == "del":
            del node[key]
        elif op == "swap":
            other, at = parent(value[0])
            node[key], other[at] = other[at], node[key]
        else:
            raise ValueError("unknown op " + op)
    return doc


def encode(doc):
    return json.dumps(doc).encode()


class LayoutTest(unittest.TestCase):
    def setUp(self):
        self.raw = fixture("mounts-and-guides.json")
        self.base = json.loads(self.raw)

    def test_shared_cases(self):
        for case in json.loads(fixture("layout-cases.json"))["cases"]:
            with self.subTest(case["name"]):
                doc = patch(json.loads(fixture(case["from"])), copy.deepcopy(case["ops"]))
                if case["expect"] == "reject":
                    with self.assertRaises(ValueError) as refused:
                        verify.compare(SECTION, encode(doc), self.raw)
                    self.assertIn(case.get("message", ""), str(refused.exception))
                else:
                    _, changes = verify.compare(SECTION, encode(doc), self.raw)
                    self.assertEqual(changes, {k: case["expect"].get(k, []) for k in KINDS})

    def test_copy_frames(self):
        # Layout only: keep the pin's format gate separate while testing actual later saves.
        copies = json.loads(fixture("copy-cases.json"))

        def apply(name, ops):
            steps = [step for op in ops for step in (copies["patches"][op] if isinstance(op, str) else [op])]
            return patch(json.loads(fixture(name)), copy.deepcopy(steps))

        for case in copies["cases"]:
            with self.subTest(case["name"]):
                common = case.get("both", [])
                before = apply("mounts-and-guides.json", common)
                draft = apply("mounts-independent.json", copies["start"] + common + case["draft"])
                if "reject" in case:
                    with self.assertRaises(ValueError) as refused:
                        verify.layout_changes(before, draft)
                    self.assertTrue(str(refused.exception).startswith(case["reject"]))
                else:
                    self.assertEqual(verify.layout_changes(before, draft), {
                        "independent": [[26, 40]], "parts": [], "placements": [], "moved": case.get("moved", []),
                        "unlocked": [], "joints": [],
                    })

    def test_drafts_parse_with_one_import(self):
        # Copies and new parts are features, not new geometry: still the single reviewed STEP import.
        for name in ("mounts-edit-all.json", "mounts-independent.json", "mounts-new-part.json", "mounts-more-parts.json"):
            doc = verify.parse(SECTION, fixture(name))
            self.assertEqual(doc["features"][0], self.base["features"][0])
            self.assertEqual(sum(f["type"] == "import" for f in doc["features"]), 1)

    def test_messages_say_what_to_fix(self):
        doc = json.loads(fixture("mounts-independent.json"))
        patch(doc, [["set", ["features", {"id": 43}, "transform", 3, 1], -779.0]])  # the body transfer
        with self.assertRaisesRegex(ValueError, "unmoved copy"):
            verify.layout_changes(self.base, doc)
        dropped = dict(self.base, occurrences=self.base["occurrences"][1:])
        with self.assertRaisesRegex(ValueError, "Keep the original placements"):
            verify.layout_changes(self.base, dropped)

    def test_limits(self):
        """At most 64 new parts and 256 new placements (each part placed once here)."""
        def parts(n, places=1):
            doc = json.loads(fixture("mounts-new-part.json"))
            next_id = doc["next_id"]
            for k in range(n):
                part, next_id = next_id, next_id + 1
                doc["components"].append({"id": part, "identification_color_index": 0, "name": f"Part {k}", "parent": 1})
                for p in range(places):
                    doc["occurrences"].append({"component": part, "grounded": False, "id": next_id, "name": f"Part {k}:{p + 1}",
                                               "parent": 1, "transform": verify.IDENTITY})
                    next_id += 1
            doc["next_id"] = next_id
            return doc
        self.assertEqual(len(verify.layout_changes(self.base, parts(63))["parts"]), 64)
        self.assertRaisesRegex(ValueError, "At most 64 new parts", verify.layout_changes, self.base, parts(64))
        self.assertEqual(len(verify.layout_changes(self.base, parts(51, 5))["placements"]), 256)
        self.assertRaisesRegex(ValueError, "256 new placements", verify.layout_changes, self.base, parts(52, 5))

    def test_rigid(self):
        quarter = [[0, 1, 0, 0], [-1, 0, 0, 0], [0, 0, 1, 0], [10, 20, 30, 1]]
        self.assertTrue(verify.rigid(verify.IDENTITY) and verify.rigid(quarter))
        mirror = [[-1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
        nan = [[float("nan"), 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
        flag = [[True, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
        for t in (mirror, nan, flag, verify.IDENTITY[:3], [[2, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], None):
            self.assertFalse(verify.rigid(t), t)

    def test_json_equality_matches_javascript(self):
        self.assertTrue(verify.same({"a": [0, {"b": 1}]}, {"a": [-0.0, {"b": 1.0}]}))
        self.assertFalse(verify.same(True, 1) or verify.same(0, False) or verify.same(None, 0) or verify.same("1", 1))
        self.assertFalse(verify.same([1, 2], {"0": 1, "1": 2}))
        self.assertTrue(verify.integer(45.0) and not verify.integer(True) and not verify.integer(2**53))


if __name__ == "__main__":
    unittest.main()
