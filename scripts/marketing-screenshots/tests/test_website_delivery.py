import hashlib
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from website_delivery import EXPECTED, plan, apply, CHECKS
from PIL import Image


class WebsiteDeliveryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(self.temp.name)
        self.repo = self.base / "repo"
        self.repo.mkdir()
        self.batch = self.base / "batch"
        self.batch.mkdir()
        subprocess.run(["git", "init", "-q", str(self.repo)], check=True)
        subprocess.run(["git", "-C", str(self.repo), "config", "user.name", "Tests"], check=True)
        subprocess.run(["git", "-C", str(self.repo), "config", "user.email", "test@example.com"], check=True)
        self.app = "iwatch"
        self.files = []
        for name in EXPECTED[self.app]:
            target = self.repo / "public" / self.app / "screens" / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(b"old")
            path = f"Website/Portfolio replacements/{self.app}/screens/{name}"
            source = self.batch / path
            source.parent.mkdir(parents=True, exist_ok=True)
            Image.new("RGB", (1206, 2622), (0, 0, 100)).save(source, "WEBP")
            self.files.append({"path": path, "sha256": digest(source), "bytes": source.stat().st_size, "kind": "website-replacement"})
        self.page = self.repo / "src/pages/iwatch/index.astro"
        self.page.parent.mkdir(parents=True)
        self.page.write_text('<Device alt="Episode progress for Dark Matter in iWatch" />\n')
        subprocess.run(["git", "-C", str(self.repo), "add", "."], check=True)
        subprocess.run(["git", "-C", str(self.repo), "commit", "-qm", "fixture"], check=True)
        subprocess.run(["git", "-C", str(self.repo), "switch", "-qc", "marketing-delivery-test"], check=True)
        self.manifest = self.batch / "manifest.json"
        self.data = {"schemaVersion": 1, "app": self.app, "batchId": "a"*64, "createdAt": "2026-12-22T06:00:00Z", "files": self.files}
        self.write()

    def tearDown(self):
        self.temp.cleanup()

    def write(self):
        self.manifest.write_text(json.dumps(self.data))

    def make_plan(self, **kw):
        return plan(self.batch, self.manifest, self.repo, **kw)

    def test_plan_nonmutating_apply_verified_checks_and_minimal_alt(self):
        p = self.make_plan(iwatch_episode_title="Severance")
        self.assertEqual(len(p.replacements), 10)
        self.assertIn("Dark Matter", self.page.read_text())
        with patch("website_delivery.run_check") as checks:
            apply(p, digest(self.manifest))
            self.assertEqual(checks.call_count, len(CHECKS))
        self.assertIn("Severance", self.page.read_text())
        self.assertEqual(digest(p.replacements[0].target), p.replacements[0].sha256)

    def test_wrong_approval_and_failed_checks_leave_checkout_unchanged(self):
        p = self.make_plan()
        with self.assertRaises(ValueError):
            apply(p, "0"*64)
        with patch("website_delivery.run_check", side_effect=RuntimeError("failure")):
            with self.assertRaises(RuntimeError):
                apply(p, digest(self.manifest))
        for replacement in p.replacements:
            self.assertEqual(replacement.target.read_bytes(), b"old")

    def test_main_rejected(self):
        p = self.make_plan()
        subprocess.run(["git", "-C", str(self.repo), "switch", "-qc", "main"], check=True)
        with self.assertRaisesRegex(ValueError, "main"):
            apply(p, digest(self.manifest))

    def test_tamper_after_planning(self):
        p = self.make_plan()
        p.replacements[0].source.write_bytes(b"tamper")
        with self.assertRaises(ValueError):
            apply(p, digest(self.manifest))

    def test_manifest_missing_duplicate_unauthorized_path(self):
        files = self.files[:]
        for new in [files[:-1], files + files[:1], files + [dict(files[0], path="../bad.webp")]]:
            self.data["files"] = new
            self.write()
            with self.assertRaises(ValueError):
                self.make_plan()

    def test_dirty_checkout_and_symlink_rejected(self):
        p = self.make_plan()
        self.page.write_text("dirty")
        with self.assertRaises(ValueError):
            apply(p, digest(self.manifest))
        p.replacements[0].source.unlink()
        p.replacements[0].source.symlink_to(p.replacements[1].source)
        with self.assertRaises(ValueError):
            self.make_plan()


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
