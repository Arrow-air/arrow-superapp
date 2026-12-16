"""Offline tests: gate.py's comparison on synthetic SolidCraft reports, and verify.py's pin and format policy.

    python3 -I app/scripts/cad/check/test_gate.py
"""
import copy
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gate  # noqa: E402
import verify  # noqa: E402


def body(name, volume=1000.0, **changes):
    measured = {
        "name": name, "closed": True, "faces": 6, "edges": 12, "vertices": 8,
        "face_types": {"plane": 6}, "volume_mm3": volume, "area_mm2": 600.0, "mass_g": 1.29,
        "center_of_mass": [5.0, 5.0, 5.0], "bbox": {"min": [0.0, 0.0, 0.0], "max": [10.0, 10.0, 10.0]},
    }
    measured.update(changes)
    return measured


def rebuild(bodies, timeline=None, exit_status=0):
    timeline = timeline or [{"id": 1, "name": "Import", "error": None, "rolled_back": False, "warning": None}]
    return {"exit": exit_status, "report": {
        "body_count": len(bodies), "bodies": bodies, "timeline": timeline,
        "total": {"volume_mm3": sum(b["volume_mm3"] for b in bodies)},
    }}


def frame():
    return rebuild([body("Tube"), body("Plate", volume=2500.0), body("Bracket", volume=50.0)])


class CompareTest(unittest.TestCase):
    def test_identical_passes(self):
        self.assertEqual(gate.compare(frame(), frame()), ([], []))

    def test_floating_point_noise_passes(self):
        noisy = frame()
        for measured in noisy["report"]["bodies"]:
            for key in ("volume_mm3", "area_mm2", "mass_g"):
                measured[key] *= 1 + 1e-12
            measured["center_of_mass"] = [x + 1e-12 for x in measured["center_of_mass"]]
            measured["bbox"]["max"] = [x - 1e-12 for x in measured["bbox"]["max"]]
        self.assertEqual(gate.compare(frame(), noisy), ([], []))

    def test_one_body_volume_change_fails(self):
        changed = frame()
        changed["report"]["bodies"][1]["volume_mm3"] *= 1.0001
        failures, _ = gate.compare(frame(), changed)
        self.assertEqual(len(failures), 1)
        self.assertRegex(failures[0], r'body "Plate": volume_mm3 2,500 → 2,500\.25')

    def test_body_count_change_fails(self):
        fewer = rebuild(frame()["report"]["bodies"][:2])
        failures, _ = gate.compare(frame(), fewer)
        self.assertIn("body count 3 → 2", failures)
        self.assertIn('body "Bracket" only in the old release', failures)

    def test_new_feature_error_fails(self):
        timeline = [{"id": 1, "name": "Import", "error": None, "rolled_back": False, "warning": None},
                    {"id": 2, "name": "Fillet", "error": None, "rolled_back": False, "warning": None}]
        broken = copy.deepcopy(timeline)
        broken[1].update(error="Edge not found", rolled_back=True)
        failures, _ = gate.compare(rebuild([body("Tube")], timeline), rebuild([body("Tube")], broken, exit_status=1))
        self.assertIn("exit status 0 → 1", failures)
        self.assertIn("feature 2 (Fillet): new error: Edge not found", failures)
        self.assertIn("feature 2 (Fillet): rolled back False → True", failures)

    def test_moved_center_of_mass_fails(self):
        moved = frame()
        moved["report"]["bodies"][0]["center_of_mass"] = [5.0, 5.0, 5.0001]
        failures, _ = gate.compare(frame(), moved)
        self.assertEqual(len(failures), 1)
        self.assertRegex(failures[0], r'body "Tube": center_of_mass')

    def test_bounding_box_and_topology_changes_fail(self):
        changed = frame()
        changed["report"]["bodies"][2]["bbox"]["min"] = [0.0, -0.001, 0.0]
        changed["report"]["bodies"][2]["faces"] = 7
        failures, _ = gate.compare(frame(), changed)
        self.assertRegex(failures[0], r'body "Bracket": faces 6 → 7; bbox min')

    def test_changed_warning_text_is_a_note(self):
        old, new = frame(), frame()
        old["report"]["timeline"][0]["warning"] = "STEP tolerance 1e-7"
        new["report"]["timeline"][0]["warning"] = "STEP tolerance 1e-07"
        failures, notes = gate.compare(old, new)
        self.assertEqual(failures, [])
        self.assertEqual(len(notes), 1)
        self.assertIn("feature 1 (Import): warning", notes[0])

    def test_duplicate_names_match_in_order(self):
        old = rebuild([body("Clip", volume=10.0), body("Clip", volume=20.0)])
        swapped = rebuild([body("Clip", volume=20.0), body("Clip", volume=10.0)])
        self.assertEqual(gate.compare(old, copy.deepcopy(old)), ([], []))
        failures, _ = gate.compare(old, swapped)
        self.assertEqual([f.split(":")[0] for f in failures], ['body "Clip #1"', 'body "Clip #2"'])

    def test_missing_reports_and_timeouts_never_pass(self):
        crashed = {"exit": -11, "report": None}
        self.assertEqual(gate.compare(frame(), crashed)[0], ["exit status 0 → -11", "only the old release wrote a report"])
        self.assertEqual(gate.compare(crashed, crashed)[0], ["neither release wrote a report"])
        self.assertEqual(gate.compare(frame(), {"exit": "timeout", "report": None})[0], ["the new release timed out"])

    def test_summary_table(self):
        results = [
            dict(project="caribou", path="pt1.5/cad/solidcraft/frame.json", bodies=[63, 63],
                 volume=[20108840.413, 20108840.413], failures=[], notes=[]),
            dict(project="quiver", path="cad/solidcraft/plate.json", bodies=[1, 2], volume=[10.0, 12.5],
                 failures=["body count 1 → 2"], notes=[]),
        ]
        text = gate.summary(results, "0.65.0", "0.66.0")
        self.assertIn("### SolidCraft upgrade gate: 0.65.0 → 0.66.0", text)
        self.assertIn("| caribou `pt1.5/cad/solidcraft/frame.json` | 63 | 20,108,840.413 → 20,108,840.413 | identical |", text)
        self.assertIn("| quiver `cad/solidcraft/plate.json` | 1 → 2 | 10 → 12.5 | **different** |", text)
        self.assertIn("- quiver `cad/solidcraft/plate.json`: body count 1 → 2", text)

    def test_blob_references_come_only_from_import_features(self):
        step, records = "a" * 64, "b" * 64
        design = {"features": [
            {"type": "import", "step_blob": f"blobs/{step}.step", "records_blob": f"blobs/{records}.records"},
            {"type": "import", "step_blob": f"blobs/{step}.step"},
            {"type": "fillet", "step_blob": f"blobs/{'c' * 64}.step"},
            {"type": "import", "step_blob": "blobs/../../etc/passwd.step"},
        ]}
        self.assertEqual(gate.blob_refs(design), [(step, "step"), (records, "records")])


class FormatPolicyTest(unittest.TestCase):
    def test_accepts_the_pinned_format_and_every_older_one(self):
        for number in range(1, verify.FORMAT + 1):
            self.assertEqual(verify.check_format(f"solidcraft/{number}", "frame.json"), number)

    def test_rejects_a_newer_format_naming_both_releases(self):
        newer = verify.FORMAT + 1
        with self.assertRaises(ValueError) as caught:
            verify.check_format(f"solidcraft/{newer}", "frame.json")
        self.assertEqual(str(caught.exception),
                         f"frame.json was saved by a newer SolidCraft (format {newer}). Arrow runs SolidCraft "
                         f"{verify.VERSION} (format {verify.FORMAT}) and updates daily. Try again after the next "
                         "update, or make the change in the browser editor.")

    def test_rejects_anything_else(self):
        for value in ("solidcraft/0", "solidcraft/092", "solidcraft/", "solidcraft/1.5", "SolidCraft/1",
                      " solidcraft/1", "solidcraft/1\n", "freecad/1", None, 92, ["solidcraft/1"]):
            with self.assertRaisesRegex(ValueError, "^Unsupported design format\\.$", msg=repr(value)):
                verify.check_format(value, "frame.json")


class PinTest(unittest.TestCase):
    def test_repository_pin(self):
        pin = verify.load_pin()
        self.assertEqual((verify.VERSION, verify.FORMAT), (pin["version"], pin["format"]))
        self.assertEqual(set(verify.ARCHIVES), {"x86_64", "aarch64"})
        self.assertEqual(verify.ARCHIVES["x86_64"], pin["cli"]["linux-x86_64"])

    def test_invalid_pins_are_refused(self):
        good = verify.load_pin()
        for change in ({"version": "0.66.0-rc.1"}, {"version": "0.66"}, {"format": 0}, {"format": "93"},
                       {"cli": {**good["cli"], "linux-x86_64": "ABC"}}, {"cli": {"linux-x86_64": "a" * 64}}):
            with tempfile.TemporaryDirectory() as folder:
                path = Path(folder) / "solidcraft.json"
                path.write_text(json.dumps({**good, **change}))
                with self.assertRaises(ValueError, msg=repr(change)):
                    verify.load_pin(path)


if __name__ == "__main__":
    unittest.main()
