#!/usr/bin/env python3
"""Rebuild AI lesson context from the catalog and a successful Pages release."""

import argparse
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("ai_context_build", ROOT / "build-ai-context.py")
builder = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(builder)
BUILDER_HASH = hashlib.sha256((ROOT / "build-ai-context.py").read_bytes()).hexdigest()

REPO = "Albert-Huo/HTML-"
DEPLOYMENTS = f"https://api.github.com/repos/{REPO}/deployments"
MAX_ARCHIVE = 64 * 1024 * 1024
MAX_LESSON = 4 * 1024 * 1024
MAX_CATALOG = 8 * 1024 * 1024


def fetch(url, limit):
    request = Request(url, headers={"User-Agent": "Science-Lab-context-sync/1"})
    with urlopen(request, timeout=30) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError("Published source exceeds the download limit")
    return data


def published_revision():
    """Select the latest successful main-branch GitHub Pages deployment."""
    deployments = json.loads(fetch(f"{DEPLOYMENTS}?environment=github-pages&ref=main&per_page=5", 256_000))
    for entry in deployments:
        deployment_id, revision = entry.get("id"), entry.get("sha", "")
        if (entry.get("environment") != "github-pages" or entry.get("ref") != "main"
                or not isinstance(deployment_id, int) or not re.fullmatch(r"[0-9a-f]{40}", revision)):
            continue
        statuses = json.loads(fetch(f"{DEPLOYMENTS}/{deployment_id}/statuses?per_page=1", 128_000))
        if statuses and statuses[0].get("state") == "success":
            return revision
    raise ValueError("No successful Pages deployment found on main")


def copy_sources(data, revision, manifest, destination):
    paths = {row["path"] for row in manifest}
    prefix = f"HTML--{revision}/"
    with tarfile.open(fileobj=io.BytesIO(data), mode="r|gz") as archive:
        for member in archive:
            if not member.name.startswith(prefix):
                continue
            relative = member.name[len(prefix):]
            if relative not in paths:
                continue
            target = (destination / relative).resolve()
            if (not target.is_relative_to(destination) or not member.isfile()
                    or member.size > MAX_LESSON or target.exists()):
                raise ValueError(f"Invalid published source: {relative}")
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(member) as source, target.open("xb") as output:
                shutil.copyfileobj(source, output)


def refresh(manifest_path, output, validate):
    manifest = manifest_path.read_bytes()
    manifest_hash = hashlib.sha256(manifest).hexdigest()
    revision = published_revision()
    if output.is_file():
        try:
            previous = json.loads(output.read_bytes())
        except ValueError as error:
            print(f"Rebuilding unreadable AI context ({type(error).__name__})", file=sys.stderr)
        else:
            if (isinstance(previous, dict) and previous.get("sourceRevision") == revision
                    and previous.get("manifestHash") == manifest_hash
                    and previous.get("builderHash") == BUILDER_HASH):
                print(f"AI context already current for {revision}")
                return False

    archive_url = f"https://codeload.github.com/{REPO}/tar.gz/{revision}"
    archive = fetch(archive_url, MAX_ARCHIVE)
    with tempfile.TemporaryDirectory(prefix="science-lab-ai-context-") as directory:
        stage = Path(directory).resolve()
        build_manifest = stage / "manifest.json"
        build_manifest.write_bytes(manifest)
        source_root = stage / "content"
        source_root.mkdir()
        copy_sources(archive, revision, json.loads(manifest), source_root)
        catalog, reports = builder.build(build_manifest, source_root)
        catalog.update(sourceRevision=revision, manifestHash=manifest_hash, builderHash=BUILDER_HASH)
        rendered = builder.render(catalog)
        candidate = stage / "ai-context.json"
        candidate.write_text(rendered, encoding="utf-8")
        if candidate.stat().st_size > MAX_CATALOG:
            raise ValueError("Generated AI catalog exceeds the API size limit")
        validate(candidate)
        if manifest_path.read_bytes() != manifest or published_revision() != revision:
            raise ValueError("Catalog or published Pages revision changed during sync; retry")
        builder.write_atomic(output, rendered)

    empty = [row["path"] for row in reports if not row["textChars"]]
    print(json.dumps({"revision": revision, "experiments": len(reports), "empty": empty},
                     ensure_ascii=False))
    return True


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--manifest", required=True, type=Path)
    cli.add_argument("--output", required=True, type=Path)
    cli.add_argument("--policy", type=Path, default=ROOT.parent / "server/api/ai-policy.js")
    cli.add_argument("--node", default="node")
    args = cli.parse_args()

    def validate(candidate):
        subprocess.run([
            args.node, "-e",
            "require(process.argv[1]).createAiPolicy(require(process.argv[2]), 'validation')",
            str(args.policy.resolve()), str(candidate),
        ], check=True, timeout=20)

    try:
        refresh(args.manifest, args.output, validate)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, tarfile.TarError,
            subprocess.SubprocessError) as error:
        print(f"AI context sync failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
