"""Assemble the static app and its public examples into one portable HTML file."""

import argparse
import base64
import hashlib
import json
from pathlib import Path
import re

DIST = Path(__file__).resolve().parent.parent / "dist"


def data_url(source, mime):
    return "data:" + mime + ";base64," + base64.b64encode(source).decode("ascii")


def pinned_replace(source, old, new):
    if old not in source:
        raise ValueError(f"Missing expected static reference: {old}")
    return source.replace(old, new)


def assemble():
    html = (DIST / "index.html").read_text()
    css = (DIST / "app.css").read_text()
    app = (DIST / "app.mjs").read_text()
    boards = (DIST / "boards.mjs").read_text()
    icons = (DIST / "icons.svg").read_text()
    html = pinned_replace(html, "./mark.svg", data_url((DIST / "mark.svg").read_bytes(), "image/svg+xml"))
    html = pinned_replace(html, "./icons.svg#", "#")
    app = pinned_replace(app, "./icons.svg#", "#")
    app = pinned_replace(app, 'from "./boards.mjs"', 'from "same-taps/boards"')
    boards = pinned_replace(boards, 'from "./vendor/fflate.mjs"', 'from "same-taps/fflate"')
    imports = {"imports": {
        "same-taps/boards": data_url(boards.encode(), "text/javascript"),
        "same-taps/fflate": data_url((DIST / "vendor/fflate.mjs").read_bytes(), "text/javascript"),
    }}
    assets = {}
    for source in [*sorted((DIST / "examples").iterdir()), DIST / "verification.json"]:
        if source.is_file():
            mime = "application/zip" if source.suffix == ".obz" else "application/json"
            assets["./" + source.relative_to(DIST).as_posix()] = data_url(source.read_bytes(), mime)
    nonce = base64.b64encode(hashlib.sha256(app.encode()).digest()).decode()
    csp = ("default-src 'none'; script-src 'nonce-" + nonce + "' data:; style-src 'unsafe-inline'; "
           "img-src data:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
    html = re.sub(r'(<meta http-equiv="Content-Security-Policy" content=")[^"]+', lambda m: m[1] + csp, html)
    html = pinned_replace(html, '<link rel="stylesheet" href="./app.css">', "<style>" + css + "</style>")
    scripts = ('<script nonce="' + nonce + '" type="importmap">' + json.dumps(imports) + '</script>\n'
               '<script nonce="' + nonce + '" type="application/json" id="offline-assets">' +
               json.dumps(assets, separators=(",", ":")) + '</script>\n'
               '<script nonce="' + nonce + '" type="module">' +
               app.replace("</script", "<\\/script") + "</script>")
    html = pinned_replace(html, '<script type="module" src="./app.mjs"></script>', scripts)
    sprite = icons.replace("<svg ", '<svg style="display:none" aria-hidden="true" ', 1)
    html = pinned_replace(html, "<body>", "<body>\n" + sprite)
    # Distribute the original license texts alongside the fonts and libraries, including offline.
    notices = [(f.name, f.read_text()) for parent in ("fonts", "vendor")
               for f in sorted((DIST / parent).glob("*.txt"))]
    encoded = json.dumps(dict(notices), ensure_ascii=False).replace("</", "<\\/")
    return pinned_replace(html, "</body>", '<script nonce="' + nonce +
                          '" type="application/json" id="third-party-notices">' + encoded + "</script>\n</body>")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    dest = parser.parse_args().output
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(assemble(), encoding="utf-8")
