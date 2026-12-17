"""Offline tests for verify.py's layout rule: Make this one independent, and nothing else (no CLI, no network).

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


class LayoutTest(unittest.TestCase):
    def setUp(self):
        self.base = json.loads(fixture("mounts-and-guides.json"))

    def test_shared_cases(self):
        for case in json.loads(fixture("layout-cases.json"))["cases"]:
            with self.subTest(case["name"]):
                doc = patch(json.loads(fixture(case["from"])), copy.deepcopy(case["ops"]))
                if case["expect"] == "reject":
                    self.assertRaises(ValueError, verify.independent_placements, self.base, doc)
                else:
                    self.assertEqual(verify.independent_placements(self.base, doc), case["expect"])

    def test_drafts_parse_with_one_import(self):
        # The copy is a feature, not new geometry: still the single reviewed STEP import.
        for name in ("mounts-edit-all.json", "mounts-independent.json"):
            doc = verify.parse("mounts-and-guides", fixture(name))
            self.assertEqual(doc["features"][0], self.base["features"][0])
            self.assertEqual(sum(f["type"] == "import" for f in doc["features"]), 1)

    def test_messages_say_what_to_fix(self):
        doc = json.loads(fixture("mounts-independent.json"))
        patch(doc, [["set", ["features", {"id": 48}, "transform", 3, 1], -779.0]])
        with self.assertRaisesRegex(ValueError, "unmoved copy"):
            verify.independent_placements(self.base, doc)
        dropped = dict(self.base, occurrences=self.base["occurrences"][1:])
        with self.assertRaisesRegex(ValueError, "Keep the original placements"):
            verify.independent_placements(self.base, dropped)


if __name__ == "__main__":
    unittest.main()
