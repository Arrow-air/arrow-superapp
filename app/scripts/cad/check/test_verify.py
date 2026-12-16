"""Offline checks with CAD_STORE and CARIBOU_ROOT set."""
from pathlib import Path
import json
import os
import unittest
import verify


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

    def test_reject_before_cli(self):
        raw = self.source("frame")
        self.assertRaises(ValueError, verify.parse, "mounts-and-guides", raw)
        self.assertRaises(ValueError, verify.parse, "frame", b'{"a":1,"a":2}')
        for key, value in [("occurrences", []), ("links", ["unapproved"]), ("units", "in")]:
            changed = json.dumps({**json.loads(raw), key: value}).encode()
            self.assertRaises(ValueError, verify.rebuild, Path("/absent"), "frame", changed, raw)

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
