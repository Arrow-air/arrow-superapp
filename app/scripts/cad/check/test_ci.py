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
        """The 16 Dec baseline is gone: each published section accepts exactly its 17 Dec object."""
        self.assertEqual({name: len(objects) for name, objects in verify.SECTIONS.items()},
                         dict.fromkeys(verify.SECTIONS, 1))
        self.assertEqual(len(verify.RELEASES), 1)
        (_, (_, held)), = verify.RELEASES.items()
        self.assertEqual(held, {name: next(iter(records)) for name, records in verify.DETAILS.items()})

    def test_required_sections_must_exist(self):
        base = self.commit({"frame": "{}"}, "base")
        head = self.commit({}, "head")
        with self.assertRaisesRegex(ValueError, "exactly one copy"):
            verify.ci(base, head)


if __name__ == "__main__":
    unittest.main()
