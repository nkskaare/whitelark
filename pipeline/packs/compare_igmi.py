"""Shows our Italian map (cache/igmi-topo.pmtiles) beside IGMI's own tiles, the two maps moving together.

Usage: uv run compare_igmi.py [--port 5310] [--tiles cache/igmi-topo.pmtiles]   then open http://localhost:5310
"""

import argparse
import mimetypes
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import requests
from pmtiles.reader import MmapSource, Reader

HERE = Path(__file__).parent
PAGES = {"/": "igmi.html", "/igmi-style.js": "igmi-style.js"}
LIB = HERE.parent.parent / "apps/app/node_modules/maplibre-gl/dist"
IGMI = "https://igmi.esercito.difesa.it/porta-magna/wmts/xyz/?iz={}&ix={}&iy={}&key=4243"


@lru_cache(2000)
def theirs(z: str, x: str, y: str) -> bytes:
    r = requests.get(IGMI.format(z, x, y), timeout=30, headers={"User-Agent": "whitelark/0.1 (+https://whitelark.app)"})
    r.raise_for_status()
    return r.content


class Handler(BaseHTTPRequestHandler):
    reader: Reader

    def do_GET(self) -> None:
        path = self.path.split("?")[0]
        parts = path.strip("/").split("/")
        try:
            if path in PAGES:
                f = HERE / "compare" / PAGES[path]
                return self.answer(f.read_bytes(), mimetypes.guess_type(f.name)[0] or "text/plain")
            if parts[0] == "lib" and len(parts) == 2 and (LIB / parts[1]).is_file():
                kind = "text/css" if parts[1].endswith(".css") else "text/javascript"
                return self.answer((LIB / parts[1]).read_bytes(), kind)
            if parts[0] in ("tiles", "igmi") and len(parts) == 4:
                z, x, y = (str(int(p)) for p in parts[1:])
                if parts[0] == "igmi":
                    return self.answer(theirs(z, x, y), "image/jpeg")
                if data := self.reader.get(int(z), int(x), int(y)):
                    return self.answer(data, "application/vnd.mapbox-vector-tile", {"Content-Encoding": "gzip"})
                return self.answer(b"", "application/vnd.mapbox-vector-tile")
        except (ValueError, requests.RequestException):
            pass
        self.send_error(404)

    def answer(self, body: bytes, kind: str, more: dict[str, str] | None = None) -> None:
        self.send_response(200)
        for k, v in {"Content-Type": kind, "Content-Length": str(len(body)), **(more or {})}.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_: object) -> None:
        pass


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=5310)
    ap.add_argument("--tiles", type=Path, default=HERE / "cache" / "igmi-topo.pmtiles")
    args = ap.parse_args()
    with args.tiles.open("rb") as fh:
        Handler.reader = Reader(MmapSource(fh))
        print(f"http://localhost:{args.port}", flush=True)
        ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
