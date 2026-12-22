"""Plan or prepare website-only delivery of an approved, verified screenshot batch.

Never publishes, uploads, pushes or commits. The caller must review the planned
diff; a separate delivery runner may publish the checked revision after approval.
"""
import argparse
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
import re
import subprocess
from datetime import datetime
from PIL import Image

PAIRS = {
    "iwatch": ("episode-progress", "movie-details", "movie-watchlist", "search", "shows"),
    "homestead": ("areas", "controls", "temperature-history", "thermostat-customization", "welcome"),
    # Badge is deliberately retained on the public website: it is a different
    # feature from the App Store festival-card screenshot.
    "renfo": ("festival-details", "festival-directory", "festival-map", "festival-sorting"),
}
EXPECTED = {
    app: tuple(f"{scene}-{theme}.webp" for scene in scenes for theme in ("dark", "light"))
    for app, scenes in PAIRS.items()
}
CHECKS = ("build", "check:build", "check:routing", "check:metadata", "check:visual")
SHA = re.compile(r"[a-f0-9]{64}\Z")


@dataclass(frozen=True)
class Replacement:
    source: Path
    target: Path
    sha256: str
    size: int
    before_sha256: str


@dataclass(frozen=True)
class DeliveryPlan:
    app: str
    batch_id: str
    repo: Path
    batch_dir: Path
    manifest: Path
    manifest_sha256: str
    replacements: tuple
    page: Path = None
    previous_page: bytes = None
    next_page: bytes = None


def sha(data):
    return hashlib.sha256(data).hexdigest()


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args], text=True).strip()


def safe_file(root, path):
    """Disallow traversal and symlinks, even when targets happen to stay inside."""
    rel = Path(path)
    if rel.is_absolute() or any(x in ("..", ".") for x in rel.parts) or not rel.parts:
        raise ValueError("Invalid artifact path")
    current = root
    for part in rel.parts:
        current = current / part
        if current.is_symlink():
            raise ValueError(f"Symlinks are not accepted: {path}")
    if not current.is_file():
        raise ValueError(f"File is missing: {path}")
    return current


def checked_bytes(item):
    data = item.source.read_bytes()
    if len(data) != item.size or sha(data) != item.sha256:
        raise ValueError(f"Artifact failed SHA-256 or size validation: {item.source.name}")
    return data


def validate_image(path):
    with Image.open(path) as im:
        if im.format != "WEBP" or im.size != (1206, 2622):
            raise ValueError(f"Expected native 1206×2622 WebP: {path.name}")
        im.verify()


def plan(batch_dir, manifest_path, repo, iwatch_episode_title=None):
    original_batch, original_repo, original_manifest = map(Path, (batch_dir, repo, manifest_path))
    if any(p.is_symlink() for p in (original_batch, original_repo, original_manifest)):
        raise ValueError("Batch, manifest and checkout must not be symlinks")
    batch, repo, manifest = (p.resolve(strict=True) for p in (original_batch, original_repo, original_manifest))
    if Path(git(repo, "rev-parse", "--show-toplevel")).resolve() != repo:
        raise ValueError("Use the root of an isolated Portfolio checkout")
    if batch == repo or repo in batch.parents or batch in repo.parents:
        raise ValueError("Use a private batch directory outside the checkout")
    if batch not in manifest.parents:
        raise ValueError("Manifest must be inside its private batch directory")
    safe_file(batch, manifest.relative_to(batch))
    raw = manifest.read_bytes()
    obj = json.loads(raw)
    if obj.get("schemaVersion") != 1 or obj.get("app") not in EXPECTED or not SHA.fullmatch(str(obj.get("batchId", ""))):
        raise ValueError("Unsupported batch manifest")
    created = datetime.fromisoformat(obj["createdAt"].replace("Z", "+00:00"))
    if created.tzinfo is None:
        raise ValueError("Batch timestamp must specify timezone")
    app = obj["app"]
    allowed = {
        f"Website/Portfolio replacements/{app}/screens/{filename}": f"public/{app}/screens/{filename}"
        for filename in EXPECTED[app]
    }
    files = obj.get("files")
    if not isinstance(files, list):
        raise ValueError("Manifest files must be an array")
    replacements = []
    seen = set()
    for entry in files:
        if entry.get("kind") != "website-replacement":
            continue
        source_rel = entry.get("path")
        if source_rel not in allowed or source_rel in seen:
            raise ValueError("Unexpected or duplicate website replacement path")
        seen.add(source_rel)
        target_rel = allowed[source_rel]
        if git(repo, "ls-files", "--", target_rel) != target_rel:
            raise ValueError(f"Website target isn't tracked: {target_rel}")
        source = safe_file(batch, source_rel)
        target = safe_file(repo, target_rel)
        checksum, size = entry.get("sha256"), entry.get("bytes")
        if not isinstance(checksum, str) or not SHA.fullmatch(checksum) or type(size) != int or size <= 0:
            raise ValueError("Invalid artifact fingerprint")
        replacement = Replacement(source, target, checksum, size, sha(target.read_bytes()))
        checked_bytes(replacement)
        validate_image(source)
        replacements.append(replacement)
    if seen != set(allowed):
        raise ValueError(f"Website replacement list incomplete: {sorted(set(allowed) - seen)}")
    page = previous = next_page = None
    if iwatch_episode_title is not None:
        if app != "iwatch" or iwatch_episode_title not in ("Severance", "Dark Matter"):
            raise ValueError("Unrecognized approved episode alt-text correction")
        page = safe_file(repo, "src/pages/iwatch/index.astro")
        previous = page.read_bytes()
        updated = f'alt="Episode progress for {iwatch_episode_title} in iWatch"'.encode()
        allowed_old = [f'alt="Episode progress for {title} in iWatch"'.encode() for title in ("Severance", "Dark Matter")]
        found = [old for old in allowed_old if previous.count(old) == 1]
        if len(found) != 1:
            raise ValueError("Episode alt text has changed; review it rather than guessing")
        next_page = previous.replace(found[0], updated, 1)
    return DeliveryPlan(app, obj["batchId"], repo, batch, manifest, sha(raw),
                        tuple(sorted(replacements, key=lambda x: x.target.name)), page, previous, next_page)


def run_check(repo, check):
    subprocess.run(["npm", "run", check], cwd=repo, check=True)


def apply(delivery, approved_manifest_sha256):
    if not isinstance(approved_manifest_sha256, str) or not SHA.fullmatch(approved_manifest_sha256):
        raise ValueError("An explicitly approved manifest SHA-256 is required")
    if approved_manifest_sha256 != delivery.manifest_sha256 or sha(delivery.manifest.read_bytes()) != approved_manifest_sha256:
        raise ValueError("Approval doesn't match the immutable manifest")
    if git(delivery.repo, "branch", "--show-current") in ("main", "master"):
        raise ValueError("Do not prepare delivery directly on main or master")
    if git(delivery.repo, "status", "--porcelain", "--untracked-files=all"):
        raise ValueError("Checkout must be clean")
    originals = {}
    staged = {}
    for entry in delivery.replacements:
        # Repeat checks before any write, including paths and original tracked content.
        safe_file(delivery.repo, entry.target.relative_to(delivery.repo))
        safe_file(delivery.batch_dir, entry.source.relative_to(delivery.batch_dir))
        old = entry.target.read_bytes()
        if sha(old) != entry.before_sha256:
            raise ValueError("Website target changed after planning")
        staged[entry.target] = checked_bytes(entry)
        originals[entry.target] = old
    if delivery.page is not None:
        safe_file(delivery.repo, delivery.page.relative_to(delivery.repo))
        if delivery.page.read_bytes() != delivery.previous_page:
            raise ValueError("Website alt text changed after planning")
        originals[delivery.page] = delivery.previous_page
        staged[delivery.page] = delivery.next_page
    written = []
    try:
        for target, data in staged.items():
            if data != originals[target]:
                written.append(target)
                target.write_bytes(data)
        for check in CHECKS:
            run_check(delivery.repo, check)
        if any(target.read_bytes() != data for target, data in staged.items()):
            raise ValueError("Prepared website file changed during verification")
        allowed = {str(target.relative_to(delivery.repo)) for target in written}
        actual = set(git(delivery.repo, "diff", "--name-only").splitlines())
        if actual != allowed or git(delivery.repo, "ls-files", "--others", "--exclude-standard"):
            raise ValueError("Checks or another process modified unexpected files")
    except BaseException:
        for target in reversed(written):
            target.write_bytes(originals[target])
        raise


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--batch-dir", type=Path, required=True)
    cli.add_argument("--manifest", type=Path, required=True)
    cli.add_argument("--repo", type=Path, required=True)
    cli.add_argument("--iwatch-episode-title", choices=("Severance", "Dark Matter"))
    cli.add_argument("--apply", action="store_true", help="Prepare checked files in a clean isolated checkout (never publish)")
    cli.add_argument("--approved-manifest-sha256", help="Manifest hash from explicit website approval")
    args = cli.parse_args()
    delivery = plan(args.batch_dir, args.manifest, args.repo, args.iwatch_episode_title)
    if args.apply:
        apply(delivery, args.approved_manifest_sha256)
    print(json.dumps({"app": delivery.app, "batchId": delivery.batch_id,
        "manifestSha256": delivery.manifest_sha256,
        "status": "prepared-not-published" if args.apply else "plan-only",
        "replacements": [{"target": str(x.target.relative_to(delivery.repo)), "sha256": x.sha256}
                         for x in delivery.replacements],
        "metadataChange": str(delivery.page.relative_to(delivery.repo))
            if delivery.page and delivery.previous_page != delivery.next_page else None}, indent=2))


if __name__ == "__main__":
    main()
