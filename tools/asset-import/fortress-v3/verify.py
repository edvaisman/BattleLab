#!/usr/bin/env python3
"""Local-only verification for BattleLab V3 portable fortress kit.

Rebuilds twice into clean temp directories and verifies bit-for-bit SHA-256
equality across build1, build2, and checked-in assets/packs/fortress-v3/.

License: MIT.
"""

from __future__ import annotations

import argparse
import sys
import tempfile
from pathlib import Path

import build

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
PACK_DIR = REPO_ROOT / "assets/packs/fortress-v3"


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify clean double-build determinism for fortress-v3.")
    parser.add_argument("--pack-dir", type=Path, default=PACK_DIR)
    args = parser.parse_args()

    with tempfile.TemporaryDirectory() as d1, tempfile.TemporaryDirectory() as d2:
        out1, out2 = Path(d1), Path(d2)
        build.build_kit(out1)
        build.build_kit(out2)
        for fname in ("fortress_kit.glb", "manifest.json", "LICENSE.txt"):
            h1 = build.sha256_bytes((out1 / fname).read_bytes())
            h2 = build.sha256_bytes((out2 / fname).read_bytes())
            if h1 != h2:
                raise RuntimeError(f"Rebuild mismatch for {fname}: {h1} != {h2}")
            hc = build.sha256_bytes((args.pack_dir / fname).read_bytes())
            if hc != h1:
                raise RuntimeError(f"Checked-in {fname} ({hc}) differs from clean rebuild ({h1})")
            print(f"[PASS] Exact SHA-256 match (build1 == build2 == checked-in) {fname}: {hc}")

    tot = sum(p.stat().st_size for p in args.pack_dir.rglob("*") if p.is_file())
    print(f"[PASS] Total distribution footprint under {args.pack_dir}: {tot:,} bytes ({tot / 1024:.2f} KiB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
