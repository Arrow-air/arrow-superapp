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
        """The 16 Dec baseline is gone: each published section accepts exactly its 17 Dec object. The
        17 Dec release holds every record; the 18 Dec one the same records but Longshot's."""
        self.assertEqual({name: len(objects) for name, objects in verify.SECTIONS.items()},
                         dict.fromkeys(verify.SECTIONS, 1))
        every = {name: next(iter(records)) for name, records in verify.DETAILS.items()}
        self.assertEqual([(digest[:8], size, held) for digest, (size, held) in verify.RELEASES.items()], [
            ("7ff1754f", 90562187, every),
            ("59a61697", 83484715, {k: v for k, v in every.items() if k != "longshot"})])

    def test_longshot_removal_is_the_reviewed_one(self):
        """Section 10 (Longshot) may be taken out (decision d-2f6ca): exactly the source on Caribou
        main since #86, which is also the reviewed source a PR may bring it back with."""
        (record, (_, source, _)), = verify.DETAILS["longshot"].items()
        self.assertEqual(verify.REMOVALS, {"longshot": source})
        self.assertEqual(source, "280437140f95a37f5bc128f15836276515b1bf435e3bfabd2c8cedf4a82b08b9")
        self.assertNotIn("longshot", list(verify.RELEASES.values())[-1][1])
        self.assertIn(record, list(verify.RELEASES.values())[0][1].values())

    def removal(self, removals, details=None):
        saved = dict(verify.REMOVALS), verify.DETAILS["longshot"]
        verify.REMOVALS.clear()
        verify.REMOVALS.update(removals)
        if details:
            verify.DETAILS["longshot"] = details
        self.addCleanup(lambda: (verify.REMOVALS.clear(), verify.REMOVALS.update(saved[0]),
                                 verify.DETAILS.__setitem__("longshot", saved[1])))

    def test_removing_longshot_as_reviewed_passes(self):
        self.removal({"longshot": verify.sha(b'{"longshot":1}')})
        base = self.commit({"frame": "{}", "mounts-and-guides": "{}", "longshot": '{"longshot":1}'}, "base")
        head = self.commit({"longshot": None}, "take Longshot out")
        verify.ci(base, head)
        self.assertEqual(self.rebuilt, ["frame", "mounts-and-guides"])
        # Once it's gone, later PRs skip it.
        later = self.commit({"frame": "{} "}, "a later edit")
        self.rebuilt.clear()
        verify.ci(head, later)
        self.assertEqual(self.rebuilt, ["frame", "mounts-and-guides"])

    def test_removing_an_edited_longshot_fails(self):
        self.removal({"longshot": verify.sha(b'{"longshot":1}')})
        base = self.commit({"frame": "{}", "mounts-and-guides": "{}", "longshot": '{"longshot":2}'}, "edited")
        head = self.commit({"longshot": None}, "take it out")
        with self.assertRaisesRegex(ValueError, "removed"):
            verify.ci(base, head)

    def test_other_removals_still_fail(self):
        """The Longshot pin removes nothing else: each other section, native or not, still fails."""
        self.removal({"longshot": verify.sha(b"{}")})
        for name in [n for n in verify.SECTIONS if n not in ("frame", "mounts-and-guides", "longshot")]:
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

    def test_longshot_comes_back_only_as_its_reviewed_source(self):
        """A later PR brings section 10 back as its reviewed source (DETAILS, like GEAR_BASELINE),
        which rebuilds on its own; any other Longshot is refused."""
        self.removal({}, {"a" * 64: (1, verify.sha(b'{"longshot":1}'), "")})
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
