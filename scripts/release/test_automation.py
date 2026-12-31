import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import automation as release


class ReleaseTests(unittest.TestCase):
    @patch("automation.command", return_value='{"version":"0.1.12"}')
    def test_only_a_stable_increase_publishes_on_push(self, command):
        env = dict(GITHUB_EVENT_NAME="push", BEFORE="a" * 40)
        self.assertTrue(release.should_publish("0.1.13", env))
        self.assertFalse(release.should_publish("0.1.12", env))
        command.assert_called_with("git", "show", env["BEFORE"] + ":package.json")
        for version in ["0.1.9", "0.1.14-rc.1", "0.1.14\n", "v0.1.14", "0.1.013"]:
            with self.assertRaises(ValueError):
                release.should_publish(version, env)

    def test_dispatch_defaults_to_dry_run_and_rejects_other_branches(self):
        env = dict(GITHUB_EVENT_NAME="workflow_dispatch")
        self.assertFalse(release.should_publish("1.0.0", env))
        self.assertTrue(release.should_publish("1.0.0", dict(env, REQUEST_PUBLISH="true")))
        with patch.dict(os.environ, GITHUB_REPOSITORY=release.REPO, GITHUB_REF="refs/heads/dev"):
            with self.assertRaises(ValueError):
                release.main("publish")

    def test_require_exact_target_set_and_unchanged_files(self):
        original = Path.cwd()
        with tempfile.TemporaryDirectory() as temp:
            try:
                os.chdir(temp)
                root = Path("dist/release")
                root.mkdir(parents=True)
                files = ["wedjat-v1.0.0-darwin-arm64", "wedjat-v1.0.0-linux-x64", "manifest.json"]
                for name in files:
                    (root / name).write_bytes(b"test")
                digest = release.hashlib.sha256(b"test").hexdigest()
                (root / "SHA256SUMS").write_text("".join(f"{digest}  {p}\n" for p in files))
                self.assertEqual(len(release.release_files("1.0.0")), 4)
                (root / files[0]).write_bytes(b"changed")
                with self.assertRaises(ValueError):
                    release.release_files("1.0.0")
                (root / files[0]).unlink()
                with self.assertRaises(ValueError):
                    release.release_files("1.0.0")
            finally:
                os.chdir(original)

    @patch("automation.release_files", return_value={"example": "abc"})
    @patch("automation.command")
    def test_no_overwrites_or_stale_publication(self, command, _files):
        command.side_effect = ["0.2.0", "v0.2.0"]
        release.publish("0.2.0", "sha")
        for replies in [["0.3.0"], ["0.2.0", "v0.3.0"],
                        ["0.2.0", "v0.1.9", '[{"ref":"refs/tags/v0.2.0"}]']]:
            command.side_effect = replies
            with self.assertRaises(ValueError):
                release.publish("0.2.0", "sha")

    @patch("automation.release_files", return_value={"example": "abc"})
    @patch("automation.command")
    def test_only_publish_the_expected_verified_draft(self, command, _files):
        asset = dict(name="example", digest="sha256:abc", state="uploaded")
        draft = dict(isDraft=True, targetCommitish="sha", databaseId=42, assets=[asset])
        replies = ["0.2.0", "v0.1.12", "[]", "draft created"]
        for change in [dict(assets=[]), dict(assets=[dict(asset, digest="sha256:bad")]),
                       dict(isDraft=False), dict(targetCommitish="another")]:
            command.side_effect = replies + [json.dumps({**draft, **change})]
            with self.assertRaises(ValueError):
                release.publish("0.2.0", "sha")
        command.side_effect = replies + [json.dumps(draft), "published"]
        release.publish("0.2.0", "sha")
        self.assertIn(f"repos/{release.REPO}/releases/42", command.call_args.args)
        self.assertIn("draft=false", command.call_args.args)
