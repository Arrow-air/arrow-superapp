"""Offline tests: gate.py's comparison on synthetic SolidCraft reports, and verify.py's pin and format policy.

    python3 -I app/scripts/cad/check/test_gate.py
"""
import copy
import hashlib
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


# The one waiver in gate.WAIVERS (d-c2ea6): Caribou's RJX seat, area, 0.68.0 → 0.69.1.
SEAT_OLD, SEAT_NEW = 20485.127219217622, 20485.101328304398
SEATS = sorted(gate.WAIVERS[0]["bodies"])
LANDING_GEAR = ("0.68.0", "0.69.1", "caribou", "pt1.5/cad/solidcraft/landing-gear.json")
SEVENTH_SEAT = SEATS[0].split(" (")[0] + (" (07_Landing_gear:1/ST-LG-011-RJX_Seat_40_20deg (x6)/"
                                         "ST-LG-011-RJX_Seat_40_20deg [LG_Seat_Corner_RF])")


def recount(run):
    run["report"]["body_count"] = len(run["report"]["bodies"])
    return run


def landing_gear(seat_area, **seat_changes):
    seats = [body(name, volume=30855.35131, area_mm2=seat_area, **seat_changes) for name in SEATS]
    return rebuild([body("ST-LG-001 Strut", volume=4000.0), *seats])


class WaiverTest(unittest.TestCase):
    def compare(self, old, new, pair=LANDING_GEAR):
        waived = []
        failures, _ = gate.compare(old, new, gate.waivers_for(*pair), waived)
        return failures, waived

    def test_the_accepted_seat_change_passes_and_is_listed(self):
        failures, waived = self.compare(landing_gear(SEAT_OLD), landing_gear(SEAT_NEW))
        self.assertEqual(failures, [])
        self.assertEqual(len(waived), 6)
        for line, name in zip(waived, SEATS):
            self.assertEqual(line, f'body "{name}": area_mm2 20,485.127219 → 20,485.101328, waived (d-c2ea6)')

    def test_without_the_waiver_the_change_fails(self):
        failures, _ = gate.compare(landing_gear(SEAT_OLD), landing_gear(SEAT_NEW))
        self.assertEqual(len(failures), 6)
        self.assertTrue(all("area_mm2 20,485.127219 → 20,485.101328" in f for f in failures))

    def test_only_that_pair_of_releases_and_that_design(self):
        old_version, new_version, project, path = LANDING_GEAR
        for pair in [("0.68.0", "0.69.2", project, path), ("0.69.1", "0.69.2", project, path),
                     ("0.67.1", "0.69.1", project, path), ("0.69.1", "0.68.0", project, path),
                     (old_version, new_version, "quiver", path), (old_version, new_version, "longshot", path),
                     (old_version, new_version, project, "pt1.5/cad/solidcraft/frame.json"),
                     (old_version, new_version, project, "pt1.5/cad/solidcraft/landing-gear-v2.json")]:
            self.assertEqual(gate.waivers_for(*pair), [], pair)
            failures, waived = self.compare(landing_gear(SEAT_OLD), landing_gear(SEAT_NEW), pair)
            self.assertEqual((len(failures), waived), (6, []), pair)

    def test_only_the_six_named_bodies(self):
        old, new = landing_gear(SEAT_OLD), landing_gear(SEAT_NEW)
        old["report"]["bodies"].append(body(SEVENTH_SEAT, area_mm2=SEAT_OLD))
        new["report"]["bodies"].append(body(SEVENTH_SEAT, area_mm2=SEAT_NEW))
        old["report"]["bodies"][0]["area_mm2"], new["report"]["bodies"][0]["area_mm2"] = SEAT_OLD, SEAT_NEW
        failures, waived = self.compare(old, new)
        self.assertEqual(len(waived), 6)
        self.assertEqual([f.split('": ')[0] for f in failures], ['body "ST-LG-001 Strut', f'body "{SEVENTH_SEAT}'])

    def test_only_the_area(self):
        for change in (dict(volume_mm3=30855.35131 * 1.0001), dict(mass_g=1.30), dict(faces=7),
                       dict(face_types={"plane": 5, "cylinder": 1}), dict(center_of_mass=[5.0, 5.0, 5.1]),
                       dict(bbox={"min": [0.0, 0.0, 0.0], "max": [10.0, 10.0, 10.1]})):
            new = landing_gear(SEAT_NEW)
            new["report"]["bodies"][3].update(change)
            failures, waived = self.compare(landing_gear(SEAT_OLD), new)
            self.assertEqual(len(failures), 1, change)
            self.assertNotIn("area_mm2", failures[0], change)
            self.assertEqual(len(waived), 6, change)

    def test_only_the_observed_values(self):
        for old_area, new_area in ((SEAT_OLD, 20485.09), (SEAT_OLD, 20485.11), (SEAT_OLD, SEAT_NEW + 0.003),
                                   (SEAT_OLD, SEAT_NEW - 0.003), (20485.2, SEAT_NEW), (SEAT_OLD + 0.003, SEAT_NEW),
                                   (SEAT_NEW, SEAT_OLD)):
            failures, waived = self.compare(landing_gear(old_area), landing_gear(new_area))
            self.assertEqual((len(failures), waived), (6, []), (old_area, new_area))

    def test_values_match_within_the_gate_tolerance(self):
        # Another machine's last digits (CI rebuilds on Linux): the gate's own tolerance, about 0.002 mm² here.
        failures, waived = self.compare(landing_gear(SEAT_OLD + 1e-9), landing_gear(SEAT_NEW - 0.0015))
        self.assertEqual((failures, len(waived)), ([], 6))

    def test_other_differences_in_the_design_still_fail(self):
        new = landing_gear(SEAT_NEW)
        new["report"]["bodies"][0]["volume_mm3"] *= 1.0001
        failures, waived = self.compare(landing_gear(SEAT_OLD), new)
        self.assertEqual(len(failures), 1)
        self.assertIn('body "ST-LG-001 Strut": volume_mm3', failures[0])
        self.assertEqual(len(waived), 6)

    def test_a_waived_difference_is_never_silent(self):
        with self.assertRaises(ValueError):
            gate.compare(landing_gear(SEAT_OLD), landing_gear(SEAT_NEW), gate.waivers_for(*LANDING_GEAR))
        # compare_body on its own, without a list to report into, keeps the change as a difference.
        a, b = landing_gear(SEAT_OLD)["report"]["bodies"][1], landing_gear(SEAT_NEW)["report"]["bodies"][1]
        self.assertEqual(len(gate.compare_body(a, b, gate.waivers_for(*LANDING_GEAR))), 1)

    def test_a_name_that_occurs_twice_is_not_waived(self):
        # A seventh copy under one of the six names: neither copy of that name is waived.
        old, new = landing_gear(SEAT_OLD), landing_gear(SEAT_NEW)
        old["report"]["bodies"].append(body(SEATS[0], volume=30855.35131, area_mm2=SEAT_OLD))
        new["report"]["bodies"].append(body(SEATS[0], volume=30855.35131, area_mm2=SEAT_NEW))
        failures, waived = self.compare(recount(old), recount(new))
        self.assertEqual(len(waived), 5)
        self.assertEqual([f.split('": ')[0] for f in failures], [f'body "{SEATS[0]} #1', f'body "{SEATS[0]} #2'])
        # Twice in the new release only: the pair isn't waived either, and the extra copy differs.
        new = landing_gear(SEAT_NEW)
        new["report"]["bodies"].append(body(SEATS[0], volume=30855.35131, area_mm2=SEAT_NEW))
        failures, waived = self.compare(landing_gear(SEAT_OLD), recount(new))
        self.assertEqual(len(waived), 5)
        self.assertEqual(failures, ["body count 7 → 8", f'body "{SEATS[0]} #1": area_mm2 20,485.127219 → 20,485.101328',
                                    f'body "{SEATS[0]} #2" only in the new release'])

    def test_odd_values_never_match(self):
        for odd in (float("nan"), float("inf"), None, "20485.101328", True):
            new = landing_gear(SEAT_NEW)
            new["report"]["bodies"][2]["area_mm2"] = odd
            failures, waived = self.compare(landing_gear(SEAT_OLD), new)
            self.assertEqual((len(failures), len(waived)), (1, 5), odd)
            self.assertIn(f'body "{SEATS[1]}": area_mm2', failures[0], odd)
        # No area at all in the new report: a plain difference, not a crash.
        new = landing_gear(SEAT_NEW)
        del new["report"]["bodies"][2]["area_mm2"]
        failures, waived = self.compare(landing_gear(SEAT_OLD), new)
        self.assertEqual((len(failures), len(waived)), (1, 5))

    def test_a_seat_in_only_one_release_fails(self):
        new = landing_gear(SEAT_NEW)
        del new["report"]["bodies"][4]
        failures, waived = self.compare(landing_gear(SEAT_OLD), recount(new))
        self.assertEqual(len(waived), 5)
        self.assertEqual(failures, ["body count 7 → 6", f'body "{SEATS[3]}" only in the old release'])

    def test_verdict_line_and_exit_status(self):
        same = dict(project="caribou", path="pt1.5/cad/solidcraft/frame.json", failures=[], notes=[], waived=[])
        accepted = dict(same, path="pt1.5/cad/solidcraft/landing-gear.json", waived=["a", "b", "c", "d", "e", "f"])
        broken = dict(same, path="pt1.5/cad/solidcraft/power.json", failures=["body count 1 → 2"])
        self.assertEqual(gate.verdict([same, same]), ("PASS: all 2 designs rebuilt identically", 0))
        self.assertEqual(gate.verdict([same, accepted]),
                         ("PASS: all 2 designs match, 6 accepted differences waived (see Waived)", 0))
        self.assertEqual(gate.verdict([accepted, broken]), ("FAIL: 1 of 2 designs rebuilt differently", 1))

    def test_summary_lists_what_was_waived(self):
        line = f'body "{SEATS[0]}": area_mm2 20,485.127219 → 20,485.101328, waived (d-c2ea6)'
        results = [dict(project="caribou", path="pt1.5/cad/solidcraft/landing-gear.json", bodies=[43, 43],
                        volume=[14805939.850701, 14805939.850428], failures=[], notes=[], waived=[line]),
                   dict(project="caribou", path="pt1.5/cad/solidcraft/frame.json", bodies=[63, 63],
                        volume=[20293680.430732, 20293680.430732], failures=[], notes=[], waived=[])]
        text = gate.summary(results, "0.68.0", "0.69.1")
        self.assertIn("| caribou `pt1.5/cad/solidcraft/landing-gear.json` | 43 | 14,805,939.850701 → 14,805,939.850428 "
                      "| identical apart from waived |", text)
        self.assertIn("| caribou `pt1.5/cad/solidcraft/frame.json` | 63 | 20,293,680.430732 → 20,293,680.430732 | identical |", text)
        self.assertIn("All 2 designs rebuilt identically apart from the waived differences below.", text)
        self.assertIn(f"Waived (accepted for this pair of releases):\n- caribou `pt1.5/cad/solidcraft/landing-gear.json`: {line}\n", text)

    def test_the_waiver_table(self):
        self.assertEqual(len(gate.WAIVERS), 1)
        for waiver in gate.WAIVERS:
            old_value, new_value = waiver["values"]
            self.assertIn(waiver["measure"], gate.MEASURES)
            self.assertIn(waiver["project"], gate.PROJECTS)
            self.assertRegex(waiver["decision"], r"^d-[0-9a-f]{5}$")
            self.assertFalse(gate.close(old_value, new_value, gate.RELATIVE, gate.ABSOLUTE))
            self.assertNotEqual(waiver["old"], waiver["new"])
        self.assertEqual(len(SEATS), 6)
        self.assertEqual(len({name.split(" (")[0] for name in SEATS}), 1)


class Dec27WaiverTest(unittest.TestCase):
    release = ("0.68.0", "0.75.0", "caribou")
    decision = "d-d0b42"
    next_patch = "0.75.1"
    counts = {"avionics": 9, "frame": 5, "landing-gear": 6, "power": 30, "propulsion": 12}

    @staticmethod
    def path(section):
        return f"pt1.5/cad/solidcraft/{section}.json"

    def reports(self, section):
        waiver, = gate.waivers_for(*self.release, self.path(section))
        bodies = [[], []]
        for name, fields in waiver["deltas"].items():
            for i in (0, 1):
                bodies[i].append(body(name, **{k: copy.deepcopy(v[i]) for k, v in fields.items()}))
        return rebuild(bodies[0]), rebuild(bodies[1])

    def compare(self, section, old, new):
        waived = []
        failures, _ = gate.compare(old, new, gate.waivers_for(*self.release, self.path(section)), waived)
        return failures, waived

    def test_full_pregate_manifest_and_reporting(self):
        # Snapshot from the original old/new CLI reports, including the ten Power rows
        # omitted from the Markdown. Only area endpoints are rendered to six places.
        observed = {}
        self.assertEqual(set(gate.caribou_deltas.SECTIONS), {self.path(s) for s in self.counts})
        for section, count in self.counts.items():
            path = self.path(section)
            waiver, = gate.waivers_for(*self.release, path)
            observed[path] = waiver["deltas"]
            self.assertEqual(len(observed[path]), count)
            self.assertEqual(sum(len(names) for _, names in gate.caribou_deltas.SECTIONS[path]), count)
            old, new = self.reports(section)
            self.assertTrue(gate.compare(old, new)[0])
            failures, waived = self.compare(section, old, new)
            self.assertEqual(failures, [])
            self.assertEqual(len(waived), count)
            for name, line in zip(observed[path], waived):
                self.assertIn(f'body "{name}": ', line)
                self.assertIn(f"waived ({self.decision})", line)
                for key in observed[path][name]:
                    self.assertIn(f"{key} ", line)
        self.assertEqual(hashlib.sha256(json.dumps(observed, sort_keys=True).encode()).hexdigest(),
                         "8bcf9f939e5eafcb4788cbf555667a8f047878656220ec2f96993fa17fe0f593")

    def test_only_this_release_pair_project_and_path(self):
        old_version, new_version, project = self.release
        for section in self.counts:
            path = self.path(section)
            for scope in [(old_version, "0.74.0", project), (old_version, self.next_patch, project),
                          ("0.67.1", new_version, project), (new_version, old_version, project),
                          (old_version, new_version, "quiver"), (old_version, new_version, "longshot"),
                          (old_version, "0.78.0", project)]:
                self.assertEqual(gate.waivers_for(*scope, path), [])
            self.assertEqual(gate.waivers_for(*self.release, path + ".bak"), [])
            old, new = self.reports(section)
            self.assertTrue(self.compare(section, new, old)[0])
            self.assertTrue(self.compare("sensors", old, new)[0])

    def test_both_endpoints_of_every_field_on_every_body(self):
        for section in self.counts:
            waivers = gate.waivers_for(*self.release, self.path(section))
            old, new = self.reports(section)
            for a, b in zip(old["report"]["bodies"], new["report"]["bodies"]):
                self.assertTrue(gate.compare_body(a, b, waivers))  # cannot waive silently
                for field in waivers[0]["deltas"][a["name"]]:
                    for side in (0, 1):
                        with self.subTest(name=a["name"], field=field, side=side):
                            pair = copy.deepcopy([a, b])
                            row = pair[side]
                            if field == "face_types":
                                # Same number of faces, different histogram.
                                row[field]["plane"] -= 1
                                row[field]["cylinder"] += 1
                            else:
                                row[field] += 0.000001 if field == "area_mm2" else 1
                            waived = []
                            self.assertTrue(gate.compare_body(*pair, waivers, waived))
                            self.assertEqual(waived, [])

    def test_wrong_body_same_totals_duplicate_missing_or_partial_delta(self):
        for case in ("swap", "rename", "duplicate", "missing", "partial", "extra", "unchanged"):
            old, new = self.reports("avionics")
            a, b = old["report"]["bodies"], new["report"]["bodies"]
            if case == "swap":
                for rows in (a, b):
                    rows[0]["name"], rows[1]["name"] = rows[1]["name"], rows[0]["name"]
            elif case == "rename":
                a[0]["name"] = b[0]["name"] = "part-23-10"
            elif case == "duplicate":
                a.append(a[0])
                b.append(b[0])
            elif case == "missing":
                a.pop()
                b.pop()
            elif case == "partial":
                b[0]["vertices"] = a[0]["vertices"]
            elif case == "extra":
                a.append(dict(a[0], name="another"))
                b.append(dict(b[0], name="another"))
            else:
                b[0] = a[0]
            self.assertTrue(self.compare("avionics", recount(old), recount(new))[0], case)

    def test_area_at_documented_precision_only(self):
        old, new = landing_gear(SEAT_OLD), landing_gear(20485.10132830439)
        self.assertEqual(self.compare("landing-gear", old, new)[0], [])
        for bad in [20485.101329, 20485.1013, True, None, "20485.101328", float("nan"), float("inf")]:
            self.assertTrue(self.compare("landing-gear", old, landing_gear(bad))[0], bad)

    def test_all_other_checks_still_apply(self):
        for section in ("landing-gear", "power"):
            for change in [dict(closed=False), dict(volume_mm3=999), dict(mass_g=2),
                           dict(center_of_mass=[1, 2, 3]), dict(bbox={"max": [10, 10, 11]}),
                           dict(area_mm2=601), dict(faces=7)]:
                old, new = self.reports(section)
                new["report"]["bodies"][0].update(change)
                self.assertTrue(self.compare(section, old, new)[0], change)
            old, new = self.reports(section)
            new["report"]["timeline"][0]["rolled_back"] = True
            self.assertTrue(self.compare(section, old, new)[0])

    def test_missing_whole_section(self):
        results = [dict(project="caribou", path=self.path(s)) for s in self.counts]
        gate.check_sections(results, *self.release[:2])
        results[-1]["project"] = "quiver"
        with self.assertRaisesRegex(ValueError, "propulsion"):
            gate.check_sections(results, *self.release[:2])
        gate.check_sections(results, self.release[0], self.next_patch)


class Dec28WaiverTest(Dec27WaiverTest):
    # Replay the full mutation suite and the frozen manifest digest against the
    # new pair. Only the scope and decision change, not the expected endpoints.
    release = ("0.68.0", "0.76.0", "caribou")
    decision = "d-a7e97"
    next_patch = "0.76.1"

    def test_no_chained_upgrade_or_inferred_decision(self):
        for section in self.counts:
            path = self.path(section)
            self.assertEqual(gate.waivers_for("0.75.0", "0.76.0", "caribou", path), [])
            self.assertEqual(gate.waivers_for("0.68.0", "0.76", "caribou", path), [])


class Dec29WaiverTest(Dec27WaiverTest):
    release = ("0.68.0", "0.77.0", "caribou")
    decision = "d-97de4"
    next_patch = "0.77.1"

    def test_only_from_the_approved_pin(self):
        for section in self.counts:
            path = self.path(section)
            for old in ("0.68.1", "0.75.0", "0.76.0"):
                self.assertEqual(gate.waivers_for(old, "0.77.0", "caribou", path), [])
            self.assertEqual(gate.waivers_for("0.68.0", "0.77", "caribou", path), [])


class Dec31WaiverTest(unittest.TestCase):
    decision = "d-40737"
    other_target = "0.79.1"
    pair = ("0.78.0", "0.79.0", "caribou")
    cable = "PW-CABLE-003-Silicone_8AWG_Black [Cable_R_X15_minus_8AWG] (6)"
    batteries = ["reexpressed"] + [f"reexpressed (03_Power:1/PW-BAT-000-Battery:{i})" for i in range(2, 7)]

    @staticmethod
    def path(section):
        return f"pt1.5/cad/solidcraft/{section}.json"

    def reports(self, section):
        if section == "harness":
            return [rebuild([body(self.cable, bbox={"min": [475.4754988180649, 6.25, z], "max": [480, 10, 10]})])
                    for z in (-45.371084501106814, -45.3710742805278)]
        if section == "power":
            return [rebuild([body(name, area_mm2=a) for name in self.batteries]) for a in (937011.432518, 937009.447191)]
        return [rebuild([body("Nanoradar_NRA-15", area_mm2=a)]) for a in (30876.894289, 30876.889157)]

    def compare(self, section, old, new):
        waived = []
        failures, _ = gate.compare(old, new, gate.waivers_for(*self.pair, self.path(section)), waived)
        return failures, waived

    def test_eight_reported_changes_only(self):
        for section, count in [("harness", 1), ("power", 6), ("sensors", 1)]:
            old, new = self.reports(section)
            self.assertEqual(len(gate.compare(old, new)[0]), count)
            failures, waived = self.compare(section, old, new)
            self.assertEqual(failures, [])
            self.assertEqual(len(waived), count)
            for line in waived:
                self.assertIn(f"waived ({self.decision})", line)
                self.assertIn("bbox.min.z -45.371084501106814 → -45.3710742805278" if section == "harness"
                              else "area_mm2", line)
            self.assertTrue(self.compare(section, new, old)[0])
            self.assertTrue(self.compare(section, old, old)[0])
            for scope in [("0.77.0", self.pair[1], "caribou"), ("0.78.0", self.other_target, "caribou"),
                          ("0.78.0", self.pair[1], "quiver")]:
                self.assertFalse(gate.waivers_for(*scope, self.path(section)))
            self.assertFalse(gate.waivers_for(*self.pair, self.path(section) + ".bak"))

    def test_no_coordinate_or_endpoint_leeway(self):
        for side in (0, 1):
            for corner in ("min", "max"):
                for axis in range(3):
                    reports = self.reports("harness")
                    reports[side]["report"]["bodies"][0]["bbox"][corner][axis] += (
                        1e-12 if corner == "min" and axis == 2 else 0.001)
                    self.assertTrue(self.compare("harness", *reports)[0], (side, corner, axis))
            for section in ("power", "sensors"):
                for i in range(6 if section == "power" else 1):
                    reports = self.reports(section)
                    reports[side]["report"]["bodies"][i]["area_mm2"] += 0.000001
                    self.assertTrue(self.compare(section, *reports)[0], (side, section, i))

    def test_no_partial_duplicate_or_other_changes(self):
        for section in ("harness", "power", "sensors"):
            for case in ("missing", "duplicate", "renamed", "extra field"):
                old, new = self.reports(section)
                for report in (old, new):
                    bodies = report["report"]["bodies"]
                    if case == "missing":
                        bodies.pop()
                    elif case == "duplicate":
                        bodies.append(bodies[0])
                    elif case == "renamed":
                        bodies[0]["name"] += " (copy)"
                    elif report is new:
                        bodies[0]["edges"] += 1
                self.assertTrue(self.compare(section, recount(old), recount(new))[0], (section, case))
        sections = [dict(project="caribou", path=self.path(s)) for s in ("power", "harness", "sensors")]
        gate.check_sections(sections, *self.pair[:2])
        for i in range(3):
            with self.assertRaises(ValueError):
                gate.check_sections(sections[:i] + sections[i+1:], *self.pair[:2])


class Jan1WaiverTest(Dec31WaiverTest):
    pair = ("0.78.0", "0.80.0", "caribou")
    decision = "d-e4f5a"
    other_target = "0.80.1"

    def test_no_intermediate_or_future_pair(self):
        for section in ("harness", "power", "sensors"):
            for versions in [("0.79.0", "0.80.0"), ("0.78.0", "0.81.0"), ("0.80.0", "0.78.0")]:
                self.assertFalse(gate.waivers_for(*versions, "caribou", self.path(section)))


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
