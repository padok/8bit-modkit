#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Golden builds of the Ultimate 2 Wireless, for modkit-core's parity test: the SHA-256 of each region (image and the
rest of its last sector) that sibwase's patcher makes from its own dist patch on stock 1.10. Hashes only.

    python3 tools/make_u2w_golden.py <patcher checkout> <8BitDo's u2w 1.10 .dat> crates/core/tests/u2w_golden.json
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import u2w_ref as ref  # noqa: E402

if len(sys.argv) != 4:
    sys.exit(__doc__)
dat, stock = ref.stock_image(sys.argv[2])
gold = {
    "stock_image_sha256": ref.sha(stock),
    "builds": [{"tweak": b["tweak"], "choices": b["choices"], "region_sha256": ref.sha(b["region"])} for b in ref.builds(sys.argv[1], stock)],
}
Path(sys.argv[3]).write_text(json.dumps(gold, indent=1) + "\n", newline="\n")
print(f"wrote {sys.argv[3]}: {len(gold['builds'])} builds")
