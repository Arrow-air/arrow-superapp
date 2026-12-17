"""Offline tests for verify.py ci: which sections a pull request must contain (no CLI, no network)."""
import json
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

    def test_rebaseline_pair_rebuilds_on_its_own(self):
        """Only the reviewed pair (16 Dec source -> 17 Dec source) replaces an import: it rebuilds without
        its base. Any other change to a section is compared with its base as always."""
        saved = verify.REBASELINE
        verify.REBASELINE = {"frame": (verify.sha(b'{"old":1}'), verify.sha(b'{"new":1}'))}
        try:
            base = self.commit({"frame": '{"old":1}', "mounts-and-guides": "{}"}, "base")
            head = self.commit({"frame": '{"new":1}'}, "17 Dec baseline")
            verify.ci(base, head)
            self.assertIsNone(self.bases["frame"])
            self.assertEqual(self.bases["mounts-and-guides"], b"{}")
            other = self.commit({"frame": '{"new":2}'}, "an edit on top")
            verify.ci(head, other)
            self.assertEqual(self.bases["frame"], b'{"new":1}')
            verify.ci(base, other)  # not the reviewed pair: compared with its base
            self.assertEqual(self.bases["frame"], b'{"old":1}')
        finally:
            verify.REBASELINE = saved

    def test_rebaseline_supersedes_edits_on_the_old_import(self):
        """Edits merged on the 16 Dec import first (pilot PR #84, say) don't block the move: the exact reviewed
        17 Dec source still rebuilds on its own. Anything else is compared with its base as always."""
        old, new = "a" * 64, "b" * 64

        def doc(digest, *edits):
            return json.dumps({"features": [{"type": "import", "step_blob": f"blobs/{digest}.step"}, *edits]})

        reviewed, edit = doc(new), {"id": 2, "type": "cut"}
        saved = verify.REBASELINE, verify.SECTIONS["frame"]
        verify.REBASELINE = {"frame": (verify.sha(doc(old).encode()), verify.sha(reviewed.encode()))}
        verify.SECTIONS["frame"] = {old: 1, new: 1}
        try:
            base = self.commit({"frame": doc(old, edit), "mounts-and-guides": "{}"}, "pilot edit merged")
            head = self.commit({"frame": reviewed}, "17 Dec baseline, rebased")
            verify.ci(base, head)
            self.assertIsNone(self.bases["frame"])
            self.assertEqual(self.bases["mounts-and-guides"], b"{}")
            edited = self.commit({"frame": doc(new, edit)}, "not the reviewed source")
            verify.ci(base, edited)
            self.assertEqual(self.bases["frame"], doc(old, edit).encode())
            moved = self.commit({"frame": doc(new, edit)}, "already on 17 Dec, edited")
            back = self.commit({"frame": reviewed}, "back to the reviewed source")
            verify.ci(moved, back)  # the import doesn't change: an ordinary edit
            self.assertEqual(self.bases["frame"], doc(new, edit).encode())
            odd = self.commit({"frame": '{"features": 1}'}, "not an accepted import")
            again = self.commit({"frame": reviewed}, "reviewed source over it")
            verify.ci(odd, again)
            self.assertEqual(self.bases["frame"], b'{"features": 1}')
        finally:
            verify.REBASELINE, verify.SECTIONS["frame"] = saved

    def test_required_sections_must_exist(self):
        base = self.commit({"frame": "{}"}, "base")
        head = self.commit({}, "head")
        with self.assertRaisesRegex(ValueError, "exactly one copy"):
            verify.ci(base, head)


if __name__ == "__main__":
    unittest.main()
