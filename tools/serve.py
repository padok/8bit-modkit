#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Serves web/ (or the folder given second, e.g. _site) on 127.0.0.1 for local testing, without caching, so a rebuilt web/pkg is always the one loaded.
WebHID works here because localhost counts as a secure origin."""
import functools
import http.server
import sys
from pathlib import Path


class NoCache(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".wasm": "application/wasm", ".js": "text/javascript"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8787
web = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else Path(__file__).resolve().parent.parent / "web"
http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(NoCache, directory=str(web))).serve_forever()
