#!/usr/bin/env python3
"""Local-only verification tool for the BattleLab V3 portable mounted pack.

Verifies:
  1. Tampered cached source rejection (negative integrity test).
  2. Clean double-build bit-for-bit reproducibility (SHA-256 equality).
  3. Exact SHA-256 match against checked-in assets/packs/mounted-v3/ outputs.

Part of the MIT-licensed BattleLab conversion toolchain.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import tempfile
from pathlib import Path

import build

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
PACK_DIR = REPO_ROOT / "assets/packs/mounted-v3"


def check_tampered_source_rejected(cache_dir: Path, sources_path: Path) -> None:
    """Copy one cached source into a temp cache, flip one byte, and require verification to fail."""
    manifest = json.loads(sources_path.read_text(encoding="utf-8"))
    sample_rel = next(k for k in sorted(manifest["sha256"]) if k.endswith(".dae"))
    with tempfile.TemporaryDirectory() as tmp:
        bad_cache = Path(tmp) / "cache"
        for rel in manifest["sha256"]:
            src = cache_dir / rel
            if not src.exists():
                raise FileNotFoundError(f"Populate cache first ({src} missing)")
            dst = bad_cache / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
        target = bad_cache / sample_rel
        raw = bytearray(target.read_bytes())
        raw[-1] ^= 0xFF
        target.write_bytes(bytes(raw))
        try:
            build.verify_and_fetch_sources(bad_cache, sources_path, offline=True)
        except ValueError as err:
            if "SHA-256 mismatch" not in str(err):
                raise RuntimeError(f"Unexpected error message on tampered input: {err}") from err
            print(f"[PASS] Tampered source rejected cleanly: {err}")
            return
    raise RuntimeError("Expected SHA-256 mismatch failure for tampered cached source, but verification succeeded!")


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify mounted-v3 clean rebuild reproducibility and source integrity.")
    parser.add_argument("cache", type=Path, help="External directory holding verified upstream 0 A.D. sources.")
    parser.add_argument("--pack-dir", type=Path, default=PACK_DIR, help="Checked-in pack directory.")
    args = parser.parse_args()

    sources_path = args.pack_dir / "sources.json"
    check_tampered_source_rejected(args.cache, sources_path)

    with tempfile.TemporaryDirectory() as d1, tempfile.TemporaryDirectory() as d2:
        out1, out2 = Path(d1), Path(d2)
        print("=== Clean rebuild #1 ===")
        build.build_pack(args.cache, out1, sources_path, offline=True)
        print("=== Clean rebuild #2 ===")
        build.build_pack(args.cache, out2, sources_path, offline=True)

        checked_files = ("outrider.glb", "warden.glb", "manifest.json")
        for fname in checked_files:
            h1 = build.sha256_file(out1 / fname)
            h2 = build.sha256_file(out2 / fname)
            if h1 != h2:
                raise RuntimeError(f"Rebuild non-determinism for {fname}: {h1} != {h2}")
            checked = args.pack_dir / fname
            if not checked.exists():
                raise FileNotFoundError(f"Missing checked-in output: {checked}")
            hc = build.sha256_file(checked)
            if hc != h1:
                raise RuntimeError(f"Checked-in {fname} ({hc}) differs from clean rebuild ({h1})")
            print(f"[PASS] Exact SHA-256 match (build1 == build2 == checked-in) {fname}: {hc}")

    total_bytes = sum(p.stat().st_size for p in args.pack_dir.rglob("*") if p.is_file())
    print(f"[PASS] Total distribution footprint under {args.pack_dir}: {total_bytes:,} bytes ({total_bytes / 1024:.1f} KiB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
