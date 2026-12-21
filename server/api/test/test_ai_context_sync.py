"""Exercise publication sync with local Pages API and archive fixtures."""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch

SYNC = Path(__file__).resolve().parents[3] / "tools/sync-ai-context.py"
SPEC = importlib.util.spec_from_file_location("ai_context_sync", SYNC)
sync = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sync)


class ContextSyncTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.manifest = self.root / "manifest.json"
        self.output = self.root / "state/ai-context.json"
        self.revision = "a" * 40

    def write_manifest(self, *paths):
        self.manifest.write_text(json.dumps([
            {"path": path, "title": path, "subject": "物理", "level": "高中"} for path in paths
        ]), encoding="utf-8")

    def archive(self, files):
        raw = io.BytesIO()
        with tarfile.open(fileobj=raw, mode="w:gz") as archive:
            for path, text in files.items():
                item = tarfile.TarInfo(f"HTML--{self.revision}/{path}")
                data = text.encode()
                item.size = len(data)
                archive.addfile(item, io.BytesIO(data))
        return raw.getvalue()

    def refresh(self, files, validate=lambda _: None):
        with patch.object(sync, "published_revision", return_value=self.revision), \
             patch.object(sync, "fetch", return_value=self.archive(files)) as download:
            result = sync.refresh(self.manifest, self.output, validate)
        return result, download.call_count

    def test_publish_new_update_rename_and_skip_identical_snapshot(self):
        original = "physics-high/电阻.html"
        renamed = "physics-high/导体电阻.html"
        new = "physics-high/运动.html"
        before = "<section class='explanation'><p>实验原理：旧版实验的说明文字。</p></section>"
        after = "<section class='explanation'><p>实验原理：新版实验的说明文字。</p></section>"
        self.write_manifest(original)
        self.assertEqual(self.refresh({original: before}), (True, 1))
        self.assertEqual(self.refresh({original: before}), (False, 0))
        self.revision = "b" * 40
        self.assertEqual(self.refresh({original: after}), (True, 1))
        catalog = json.loads(self.output.read_bytes())
        self.assertEqual(catalog["experiments"][0]["sourceHash"], hashlib.sha256(after.encode()).hexdigest())
        self.assertIn("新版实验", json.dumps(catalog, ensure_ascii=False))
        self.write_manifest(renamed, new)
        self.assertEqual(self.refresh({renamed: after, new: before}), (True, 1))
        catalog = json.loads(self.output.read_bytes())
        self.assertEqual([row["path"] for row in catalog["experiments"]], [renamed, new])
        self.assertEqual(catalog["sourceRevision"], self.revision)
        self.assertEqual(catalog["manifestHash"], hashlib.sha256(self.manifest.read_bytes()).hexdigest())
        self.assertEqual(catalog["builderHash"], sync.BUILDER_HASH)

    def test_updated_builder_rebuilds_identical_source_and_manifest(self):
        path = "physics-high/实验.html"
        self.write_manifest(path)
        files = {path: "<p>实验原理：真实的实验资料文字。</p>"}
        self.assertEqual(self.refresh(files), (True, 1))
        with patch.object(sync, "BUILDER_HASH", "b" * 64):
            self.assertEqual(self.refresh(files), (True, 1))
            self.assertEqual(json.loads(self.output.read_bytes())["builderHash"], "b" * 64)
            self.assertEqual(self.refresh(files), (False, 0))

    def test_failed_build_or_validation_preserves_active_bundle(self):
        path = "physics-high/实验.html"
        self.write_manifest(path)
        self.refresh({path: "<p>实验资料</p>"})
        previous = self.output.read_bytes()
        self.revision = "b" * 40
        with self.assertRaisesRegex(ValueError, "Missing or outside"):
            self.refresh({})
        self.assertEqual(self.output.read_bytes(), previous)

        def reject(_):
            raise ValueError("invalid_ai_catalog")

        with self.assertRaisesRegex(ValueError, "invalid_ai_catalog"):
            self.refresh({path: "<p>实验资料</p>"}, reject)
        self.assertEqual(self.output.read_bytes(), previous)

    def test_only_newest_successful_main_pages_deployment_is_used(self):
        first = "b" * 40
        rows = [
            {"id": 10, "ref": "main", "sha": first, "environment": "github-pages"},
            {"id": 9, "ref": "main", "sha": self.revision, "environment": "github-pages"},
        ]
        responses = [rows, [{"state": "in_progress"}], [{"state": "success"}]]
        with patch.object(sync, "fetch", side_effect=[json.dumps(row).encode() for row in responses]):
            self.assertEqual(sync.published_revision(), self.revision)
        with patch.object(sync, "fetch", side_effect=[json.dumps(row).encode() for row in (rows, [], [])]):
            with self.assertRaisesRegex(ValueError, "successful Pages deployment"):
                sync.published_revision()


if __name__ == "__main__":
    unittest.main()
