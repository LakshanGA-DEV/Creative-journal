"""Shared Playwright setup: serves the repo, maps the CDN to the local copy of three.js, blocks other network."""
import functools, http.server, os, threading
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
NODE = ROOT / "node_modules" if (ROOT / "node_modules" / "three").exists() else Path("/home/claude/vendor/node_modules")
VENDOR = Path(os.environ.get("THREE_DIR", NODE / "three"))

FONTS = Path(os.environ.get("FONTSOURCE_DIR", NODE / "@fontsource"))
# The page loads Caveat, Kalam and Nunito from Google Fonts; tests serve the same fonts from @fontsource.
FONT_CSS = "".join(
    f"@font-face{{font-family:'{fam}';font-weight:{w};font-style:normal;src:url(https://fonts.local/{pkg}/files/{pkg}-latin-{w}-normal.woff2) format('woff2')}}"
    for fam, pkg, ws in [("Caveat", "caveat", [500, 700]), ("Kalam", "kalam", [400, 700]), ("Nunito", "nunito", [400, 600, 700, 800])] for w in ws)


def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    handler.log_message = lambda *a: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}"

def route(page):
    def handle(r):
        url = r.request.url
        if "cdn.jsdelivr.net/npm/three@" in url:
            rel = url.split("/npm/three@")[1].split("/", 1)[1]
            p = VENDOR / rel
            return r.fulfill(path=str(p), content_type="text/javascript") if p.exists() else r.fulfill(status=404)
        if "fonts.googleapis.com" in url:
            return r.fulfill(status=200, body=FONT_CSS, content_type="text/css")
        if url.startswith("https://fonts.local/"):
            return r.fulfill(path=str(FONTS / url.split("fonts.local/")[1]), content_type="font/woff2")
        if url.startswith("http://127.0.0.1"):
            return r.continue_()
        return r.abort()
    page.route("**/*", handle)

def launch(p, w=1440, h=900, mobile=False):
    chrome = os.environ.get("CHROME_PATH", "/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None)
    b = p.chromium.launch(executable_path=chrome, args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=1 if not mobile else 2, is_mobile=mobile, has_touch=mobile)
    return b, ctx
