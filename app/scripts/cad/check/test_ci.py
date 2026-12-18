"""Offline tests for verify.py ci: which sections a pull request must contain (no CLI, no network)."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I leaves the script's folder out
import verify  # noqa: E402

FOLDER = "pt1.5/cad/solidcraft/"


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args], text=True).strip()


class CiSectionsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = Path(self.tmp.name)
        git(self.repo, "init", "--quiet")
        git(self.repo, "config", "user.email", "ci@example.com")
        git(self.repo, "config", "user.name", "ci")
        git(self.repo, "config", "commit.gpgsign", "false")
        self.rebuilt = []
        self.saved = (verify.install, verify.rebuild, os.getcwd())
        verify.install = lambda root: None
        self.bases = {}

        def rebuild(root, name, raw, before=None, *, release_check):
            self.assertTrue(release_check)
            self.rebuilt.append(name)
            self.bases[name] = before
            return {"section": name}

        verify.rebuild = rebuild
        os.chdir(self.repo)

    def tearDown(self):
        verify.install, verify.rebuild, cwd = self.saved
        os.chdir(cwd)
        self.tmp.cleanup()

    def commit(self, files, message):
        for name, text in files.items():
            path = self.repo / FOLDER / (name + ".json")
            if text is None:
                path.unlink()
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(text)
        git(self.repo, "add", "-A")
        git(self.repo, "commit", "--quiet", "--allow-empty", "-m", message)
        return git(self.repo, "rev-parse", "HEAD")

    def test_unpublished_landing_gear_is_skipped(self):
        base = self.commit({"frame": "{}", "mounts-and-guides": "{}"}, "base")
        head = self.commit({}, "workflow-only change")
        verify.ci(base, head)
        self.assertEqual(self.rebuilt, ["frame", "mounts-and-guides"])

    def test_removing_a_published_section_fails(self):
        base = self.commit({"frame": "{}", "mounts-and-guides": "{}", "landing-gear": "{}"}, "base")
        head = self.commit({"landing-gear": None}, "drop the gear")
        with self.assertRaisesRegex(ValueError, "removed"):
            verify.ci(base, head)

    def test_unreviewed_native_section_is_not_a_baseline(self):
        base = self.commit({"frame": "{}", "mounts-and-guides": "{}"}, "base")
        head = self.commit({"power": "{}"}, "unapproved native import")
        with self.assertRaisesRegex(ValueError, "Unreviewed section"):
            verify.ci(base, head)

    def test_removing_a_native_section_fails(self):
        base = self.commit({"frame": "{}", "mounts-and-guides": "{}", "sensors": "{}"}, "base")
        head = self.commit({"sensors": None}, "drop sensors")
        with self.assertRaisesRegex(ValueError, "removed"):
            verify.ci(base, head)

    def test_landing_gear_arrives_only_as_its_reviewed_source(self):
        """Over a base without the landing gear, a PR may add it only as the reviewed source
        (GEAR_BASELINE), which rebuilds on its own. Any other gear is refused."""
        saved = verify.GEAR_BASELINE
        verify.GEAR_BASELINE = verify.sha(b'{"gear":1}')
        try:
            base = self.commit({"frame": "{}", "mounts-and-guides": "{}"}, "base")
            head = self.commit({"landing-gear": '{"gear":1}'}, "the reviewed gear")
            verify.ci(base, head)
            self.assertEqual(self.rebuilt, ["frame", "mounts-and-guides", "landing-gear"])
            self.assertIsNone(self.bases["landing-gear"])
            other = self.commit({"landing-gear": '{"gear":2}'}, "another gear")
            with self.assertRaisesRegex(ValueError, "Unreviewed section"):
                verify.ci(base, other)
        finally:
            verify.GEAR_BASELINE = saved

    def test_one_accepted_object_per_section(self):
        """The 16 Dec baseline and the 17 Dec release are gone: each published section accepts exactly its
        object in the 18 Dec release, which holds every native record."""
        self.assertEqual({name: len(objects) for name, objects in verify.SECTIONS.items()},
                         dict.fromkeys(verify.SECTIONS, 1))
        every = {name: next(iter(records)) for name, records in verify.DETAILS.items()}
        self.assertEqual([(digest[:8], size, held) for digest, (size, held) in verify.RELEASES.items()],
                         [("59a61697", 83484715, every)])
        self.assertEqual(list(verify.SECTIONS), ["frame", "mounts-and-guides", "landing-gear", "propulsion", "power",
                                                 "avionics", "sensors", "harness", "fasteners"])

    def test_the_17_dec_release_and_longshot_are_refused(self):
        """The 17 Dec release (ten sections, with section 10, Longshot) was dropped after Caribou #88: its
        archive isn't listed, its Longshot record and source are accepted nowhere, nothing is left to remove,
        and a PR that brings longshot.json back, edits or deletes it fails before anything rebuilds."""
        record = "640e92867d07f97334a30c252ec946ed383e3d64fd2d58ae2e2a6ec2b139ba85"
        source = "280437140f95a37f5bc128f15836276515b1bf435e3bfabd2c8cedf4a82b08b9"
        self.assertNotIn("7ff1754f8b2b0ff3c3cb8053e908b7ba4cf0998a199d453a1357c1287bc69c1d", verify.RELEASES)
        self.assertNotIn("longshot", verify.SECTIONS)
        self.assertNotIn(record, verify.COUNTS)
        self.assertFalse(any(record in objects for objects in verify.SECTIONS.values()))
        self.assertFalse(any(record in held.values() for _, held in verify.RELEASES.values()))
        self.assertNotIn(source, {v[1] for records in verify.DETAILS.values() for v in records.values()})
        self.assertEqual(verify.REMOVALS, {})
        base = self.commit({"frame": "{}", "mounts-and-guides": "{}"}, "base")
        back = self.commit({"longshot": '{"longshot":1}'}, "Longshot again")
        with self.assertRaisesRegex(ValueError, "Only approved sections"):
            verify.ci(base, back)
        edited = self.commit({"longshot": '{"longshot":2}'}, "an edit to it")
        with self.assertRaisesRegex(ValueError, "Only approved sections"):
            verify.ci(back, edited)
        gone = self.commit({"longshot": None}, "take it out")
        with self.assertRaisesRegex(ValueError, "Only approved sections"):
            verify.ci(edited, gone)
        self.assertEqual(self.rebuilt, [])

    def removal(self, removals):
        """REMOVALS for one test: none are listed now, so these use Sensors as a stand-in."""
        saved = dict(verify.REMOVALS)
        verify.REMOVALS.clear()
        verify.REMOVALS.update(removals)
        self.addCleanup(lambda: (verify.REMOVALS.clear(), verify.REMOVALS.update(saved)))

    def test_a_reviewed_removal_passes(self):
        """A section in REMOVALS may be taken out from exactly its listed source (as Longshot was in
        Caribou #88, decision d-2f6ca); once it's gone, later PRs skip it."""
        self.removal({"sensors": verify.sha(b'{"sensors":1}')})
        base = self.commit({"frame": "{}", "mounts-and-guides": "{}", "sensors": '{"sensors":1}'}, "base")
        head = self.commit({"sensors": None}, "take Sensors out")
        verify.ci(base, head)
        self.assertEqual(self.rebuilt, ["frame", "mounts-and-guides"])
        later = self.commit({"frame": "{} "}, "a later edit")
        self.rebuilt.clear()
        verify.ci(head, later)
        self.assertEqual(self.rebuilt, ["frame", "mounts-and-guides"])

    def test_removing_an_edited_section_fails(self):
        self.removal({"sensors": verify.sha(b'{"sensors":1}')})
        base = self.commit({"frame": "{}", "mounts-and-guides": "{}", "sensors": '{"sensors":2}'}, "edited")
        head = self.commit({"sensors": None}, "take it out")
        with self.assertRaisesRegex(ValueError, "removed"):
            verify.ci(base, head)

    def test_other_removals_still_fail(self):
        """A listed removal removes nothing else: each other section, native or not, still fails."""
        self.removal({"sensors": verify.sha(b"{}")})
        for name in [n for n in verify.SECTIONS if n not in ("frame", "mounts-and-guides", "sensors")]:
            with self.subTest(name):
                base = self.commit({"frame": "{}", "mounts-and-guides": "{}", name: "{}"}, "base " + name)
                head = self.commit({name: None}, "drop " + name)
                with self.assertRaisesRegex(ValueError, "removed"):
                    verify.ci(base, head)
                self.commit({name: "{}"}, "restore " + name)
                self.commit({name: None}, "clean " + name)
        for name in ("frame", "mounts-and-guides"):
            base = self.commit({"frame": "{}", "mounts-and-guides": "{}"}, "base")
            head = self.commit({name: None}, "drop " + name)
            with self.assertRaisesRegex(ValueError, "exactly one copy"):
                verify.ci(base, head)
            self.commit({name: "{}"}, "restore")

    def test_longshot_comes_back_only_with_its_release_listed(self):
        """Longshot comes back once the 17 Dec release is listed again: its record in DETAILS (and so in
        SECTIONS) makes exactly its reviewed source a baseline, rebuilt on its own; any other is refused."""
        verify.DETAILS["longshot"] = {"a" * 64: (1, verify.sha(b'{"longshot":1}'), "")}
        verify.SECTIONS["longshot"] = {"a" * 64: 1}
        self.addCleanup(lambda: (verify.DETAILS.pop("longshot"), verify.SECTIONS.pop("longshot")))
        base = self.commit({"frame": "{}", "mounts-and-guides": "{}"}, "base")
        head = self.commit({"longshot": '{"longshot":1}'}, "bring Longshot back")
        verify.ci(base, head)
        self.assertEqual(self.rebuilt, ["frame", "mounts-and-guides", "longshot"])
        self.assertIsNone(self.bases["longshot"])
        other = self.commit({"longshot": '{"longshot":2}'}, "another Longshot")
        with self.assertRaisesRegex(ValueError, "Unreviewed section"):
            verify.ci(base, other)

    def test_required_sections_must_exist(self):
        base = self.commit({"frame": "{}"}, "base")
        head = self.commit({}, "head")
        with self.assertRaisesRegex(ValueError, "exactly one copy"):
            verify.ci(base, head)


if __name__ == "__main__":
    unittest.main()
