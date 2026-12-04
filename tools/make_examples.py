"""Write the original teaching boards that ship with Same Taps.

Run with Python 3.10+: python3 tools/make_examples.py
The boards, their vocabulary and their small pictures are written for this
project and are released under the project's MIT license. They are not copies
or adaptations of any publisher's communication board. The output directory
defaults to dist/examples.
"""

import argparse
import base64
import io
import json
from pathlib import Path
from zipfile import ZIP_STORED, ZipFile, ZipInfo

EXAMPLES = Path(__file__).resolve().parents[1] / "dist" / "examples"

# --- Original pictures ---------------------------------------------------------------
# Each picture is a 64 x 64 vector drawing on a tinted tile.
TILES = ["#f6d9d3", "#d8e8f7", "#dcefd6", "#f8ecc6", "#e6dcf3", "#f7e0c4", "#d3eeea", "#ece7de"]
INKS = ["#b3402f", "#2a62a1", "#3b7a2e", "#8a6a00", "#6a46a8", "#a35a10", "#1f7a70", "#5b564c"]
SHAPES = {
    "board": '<rect x="12" y="14" width="40" height="28" rx="3" fill="#fff" stroke="{ink}" stroke-width="3"/>'
             '<path d="M19 24h26M19 31h16" stroke="{ink}" stroke-width="3" stroke-linecap="round"/>'
             '<path d="M24 50h16M32 42v8" stroke="{ink}" stroke-width="3" stroke-linecap="round"/>',
    "school": '<path d="M10 28 32 12l22 16z" fill="{ink}"/><rect x="14" y="28" width="36" height="24" fill="#fff" stroke="{ink}" stroke-width="3"/>'
              '<rect x="28" y="38" width="8" height="14" fill="{ink}"/>',
    "cabinet": '<rect x="16" y="10" width="32" height="44" rx="3" fill="#fff" stroke="{ink}" stroke-width="3"/>'
               '<path d="M32 10v44" stroke="{ink}" stroke-width="3"/><circle cx="28" cy="32" r="2.5" fill="{ink}"/><circle cx="36" cy="32" r="2.5" fill="{ink}"/>',
    "ring": '<circle cx="32" cy="32" r="18" fill="none" stroke="{ink}" stroke-width="10"/>'
            '<path d="M19 19l8 8M45 19l-8 8M19 45l8-8M45 45l-8-8" stroke="#fff" stroke-width="6"/>',
    "pin": '<path d="M32 54C20 40 16 33 16 26a16 16 0 0 1 32 0c0 7-4 14-16 28z" fill="{ink}"/><circle cx="32" cy="26" r="6" fill="#fff"/>',
    "pointer": '<path d="M20 10l26 24-12 2 7 14-6 3-7-14-8 8z" fill="#fff" stroke="{ink}" stroke-width="3" stroke-linejoin="round"/>',
    "smile": '<circle cx="32" cy="32" r="20" fill="#fff" stroke="{ink}" stroke-width="3"/><circle cx="25" cy="27" r="2.5" fill="{ink}"/>'
             '<circle cx="39" cy="27" r="2.5" fill="{ink}"/><path d="M23 38q9 9 18 0" fill="none" stroke="{ink}" stroke-width="3" stroke-linecap="round"/>',
    "bubble": '<path d="M12 14h40a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H30l-10 10v-10h-8a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z" fill="#fff" stroke="{ink}" stroke-width="3" stroke-linejoin="round"/>',
    "circle": '<circle cx="32" cy="32" r="16" fill="{ink}"/>',
    "square": '<rect x="16" y="16" width="32" height="32" rx="5" fill="{ink}"/>',
    "triangle": '<path d="M32 14l20 34H12z" fill="{ink}"/>',
    "diamond": '<path d="M32 12l20 20-20 20-20-20z" fill="{ink}"/>',
}
ABSTRACT = ["circle", "square", "triangle", "diamond"]


def picture(shape, tone):
    body = SHAPES[shape].format(ink=INKS[tone % len(INKS)])
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">'
           f'<rect width="64" height="64" rx="10" fill="{TILES[tone % len(TILES)]}"/>{body}</svg>')
    return svg.encode()


def data_url(svg):
    return "data:image/svg+xml;base64," + base64.b64encode(svg).decode("ascii")


def compact(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


NOTICE = ("Original teaching board written for Same Taps. MIT license, same as the application. "
          "It is not a copy of any publisher's communication board.")

# --- Spanish: AsTeRICS Grid backups -----------------------------------------------------
# name, x, y, spoken message (None = speak the label), picture, link target
HOME = [
    ("YO", 0, 0, None, None, None), ("QUERER", 1, 0, None, None, None), ("TÚ", 2, 0, None, None, None),
    ("ESTO", 3, 0, None, None, None), ("SÍ", 4, 0, None, None, None), ("NO", 5, 0, None, None, None),
    ("GRACIAS", 6, 0, "MUCHAS GRACIAS", "smile", None), ("COLEGIO", 9, 0, None, "school", "g-colegio"),
    ("COMER", 0, 1, None, None, None), ("BEBER", 1, 1, None, None, None), ("JUGAR", 2, 1, None, None, None),
    ("IR", 3, 1, None, None, None), ("MÁS", 4, 1, None, None, None), ("OTRO", 5, 1, None, None, None),
    ("CASA", 8, 1, None, None, None), ("BIEN", 0, 2, None, None, None), ("MAL", 1, 2, None, None, None),
    ("CANSADO", 2, 2, "ESTOY CANSADO", None, None), ("CONTENTO", 3, 2, "ESTOY CONTENTO", "smile", None),
    ("ABRIR", 0, 3, None, None, None), ("CERRAR", 1, 3, None, None, None), ("DÓNDE", 2, 3, None, None, None),
    ("PALABRAS", 9, 4, None, "bubble", "g-palabras"),
]
COLEGIO = [
    ("LIBRO", 0, 0, None, None, None), ("LÁPIZ", 1, 0, None, None, None), ("MESA", 2, 0, None, None, None),
    ("SILLA", 3, 0, None, None, None), ("PROFE", 4, 0, None, None, None), ("MOCHILA", 0, 1, None, None, None),
    ("RECREO", 1, 1, "VAMOS AL RECREO", None, None), ("PIZARRA", 6, 1, "{pizarra}", "board", None),
    ("CLASE", 0, 2, None, None, None), ("TAREA", 1, 2, None, None, None),
]
PALABRAS = [
    ("QUIERO", 0, 0, None, None, None), ("NECESITO", 1, 0, "NECESITO ESO", None, None),
    ("PARAR", 0, 1, None, None, None), ("ESPERA", 1, 1, None, None, None),
    ("AYUDA", 2, 2, "NECESITO AYUDA", "ring", None), ("AHORA", 3, 2, None, None, None),
]
SPANISH_PAGES = [("g-home", "Inicio", 5, 10, HOME), ("g-colegio", "Colegio", 4, 8, COLEGIO),
                 ("g-palabras", "Palabras", 4, 6, PALABRAS)]
SPANISH_PAIR = {"before": "ARMARIO DE BAÑO", "corrected": "PIZARRA"}


def version(major):
    return json.dumps({"major": major, "minor": 0, "patch": 0})


def spanish_board(pizarra):
    grids = []
    for page_id, title, rows, columns, cells in SPANISH_PAGES:
        elements = []
        for index, (label, x, y, message, art, link) in enumerate(cells):
            element_id = f"{page_id}-cell-{index + 1}"
            if link:
                actions = [{"id": element_id + "-go", "modelName": "GridActionNavigate", "modelVersion": version(6),
                            "toGridId": link, "navType": "navigateToGrid"}]
            elif message is not None:
                actions = [{"id": element_id + "-say", "modelName": "GridActionSpeakCustom", "modelVersion": version(4),
                            "speakText": {"es": message.format(pizarra=pizarra)}}]
            else:
                actions = [{"id": element_id + "-say", "modelName": "GridActionSpeak", "modelVersion": version(3)}]
            element = {"id": element_id, "modelName": "GridElement", "modelVersion": version(3), "width": 1, "height": 1,
                       "x": x, "y": y, "label": {"es": label}, "wordForms": [], "actions": actions,
                       "type": "ELEMENT_TYPE_NORMAL", "additionalProps": {}}
            tone = index % len(TILES)
            shape = art or ABSTRACT[index % len(ABSTRACT)]
            if art or not link:
                element["image"] = {"data": data_url(picture(shape, tone)), "author": "Same Taps original"}
            elements.append(element)
        grids.append({"id": page_id, "modelName": "GridData", "modelVersion": version(6), "label": {"es": title},
                      "rowCount": rows, "minColumnCount": columns, "gridElements": elements,
                      "additionalFiles": [], "webRadios": []})
    return {"grids": grids, "dictionaries": [],
            "metadata": {"id": "same-taps-es", "modelName": "MetaData", "modelVersion": version(6),
                         "localeConfig": {"modelName": "LocaleConfig", "modelVersion": version(4), "contentLang": "es"},
                         "homeGridId": "g-home", "lastOpenedGridId": "g-home", "locked": False, "fullscreen": False},
            "ext_same_taps_source": {"title": "Same Taps Spanish teaching board", "notice": NOTICE}}


# --- English: Open Board archives -------------------------------------------------------
# Rows and columns are 1-based in this table: page -> (row, col, label, message, picture, link)
AUTHOR = {
    "top": ("Top page", [
        (1, 1, "I", None, None, None), (1, 2, "you", None, None, None), (1, 3, "Chatting", None, "bubble", "chat"),
        (1, 4, "want", None, None, None), (1, 5, "go", None, None, None), (2, 1, "yes", None, None, None),
        (2, 2, "no", None, None, None), (2, 3, "more", None, None, None), (2, 4, "Small Words", None, "pointer", "small"),
        (2, 5, "stop", None, None, None)]),
    "chat": ("Chatting", [
        (1, 1, "hello", None, None, None), (1, 2, "goodbye", None, None, None), (1, 3, "thank you", None, "smile", None),
        (2, 1, "sorry", None, None, None), (2, 4, "please", None, "smile", None)]),
    "small": ("Small Words", [
        (1, 1, "in", None, None, None), (1, 2, "on", None, None, None), (2, 1, "up", None, None, None),
        (2, 2, "here", None, "pin", None), (2, 3, "there", None, None, None)]),
}
DIGITAL = {
    "top": AUTHOR["top"],
    "chat": AUTHOR["chat"],
    "small": ("Small Words", [
        (1, 1, "in", None, None, None), (1, 2, "Place Words", None, "pin", "place"), (2, 1, "up", None, None, None),
        (2, 2, "this", None, "pointer", None), (2, 3, "that", None, None, None)]),
    "place": ("Place Words", [
        (1, 1, "in", None, None, None), (1, 2, "on", None, None, None), (2, 1, "up", None, None, None),
        (2, 2, "here", None, "pin", None), (2, 3, "there", None, None, None)]),
}


def open_board(page_id, title, cells, printed):
    buttons, images, order = [], [], [[None] * 5 for _ in range(4)]
    for index, (row, col, label, message, art, link) in enumerate(cells):
        button = {"id": f"{page_id}-b{index + 1}", "label": label}
        if message is not None:
            button["vocalization"] = message
        if link:
            button["load_board"] = {"id": link, "path": f"boards/{link}.obf"}
        shape = art or ABSTRACT[index % len(ABSTRACT)]
        if art or not link:
            button["image_id"] = f"{page_id}-i{index + 1}"
            images.append({"id": button["image_id"], "content_type": "image/svg+xml",
                           "data": data_url(picture(shape, index % len(TILES)))})
        buttons.append(button)
        order[row - 1][col - 1] = button["id"]
    doc = {"format": "open-board-0.1", "id": page_id, "name": title, "locale": "en",
           "license": {"type": "MIT", "author_name": "Same Taps", "copyright_notice": NOTICE},
           "grid": {"rows": 4, "columns": 5, "order": order}, "buttons": buttons, "images": images, "sounds": []}
    if printed:
        doc["ext_same_taps_source"] = {"printed": True, "edition": "Same Taps printed-board teaching layout"}
    return doc


def pack(pages, printed):
    boards = {key: open_board(key, title, cells, printed) for key, (title, cells) in pages.items()}
    manifest = {"format": "open-board-0.1", "root": "boards/top.obf",
                "paths": {"boards": {key: f"boards/{key}.obf" for key in boards}, "images": {}, "sounds": {}}}
    files = {"manifest.json": manifest, **{f"boards/{key}.obf": value for key, value in boards.items()}}
    out = io.BytesIO()
    with ZipFile(out, "w", ZIP_STORED) as archive:
        for name, value in files.items():
            entry = ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, compact(value))
    return out.getvalue()


def attribution():
    return {
        "title": "Same Taps example boards",
        "coordinates": "Rows and columns are one-based and start at the top left of the main vocabulary grid.",
        "license": "MIT, the same license as the application.",
        "notice": NOTICE,
        "provenance": "The vocabulary, layouts, messages and pictures were written for this project. No publisher's board, "
                      "pictogram set or document was copied. Words that look similar to published boards are ordinary vocabulary.",
        "spanish": {
            "locale": "es", "format": "AsTeRICS Grid backup (.grd.json)",
            "files": {"corrected": "escuela-actual.grd.json", "before": "escuela-anterior.grd.json"},
            "routes": [
                {"target": "PIZARRA", "cells": [[1, 10], [2, 7]], "before": SPANISH_PAIR["before"], "corrected": SPANISH_PAIR["corrected"]},
                {"target": "AYUDA", "cells": [[5, 10], [3, 3]], "before": "NECESITO AYUDA", "corrected": "NECESITO AYUDA",
                 "navigation": "The PALABRAS button opens its destination silently."}],
        },
        "english": {
            "locale": "en", "format": "Open Board archive (.obz)",
            "files": {"author": "printed-layout.obz", "digital": "digital-layout.obz"},
            "routes": [
                {"target": "here", "cells": [[2, 4], [2, 2]], "author": "here", "digital": "this",
                 "digital_route_to_target": [[2, 4], [1, 2], [2, 2]]},
                {"target": "please", "cells": [[1, 3], [2, 4]], "author": "please", "digital": "please"}],
        },
    }


def generate(output):
    output.mkdir(parents=True, exist_ok=True)
    (output / "escuela-anterior.grd.json").write_bytes(compact(spanish_board(SPANISH_PAIR["before"])))
    (output / "escuela-actual.grd.json").write_bytes(compact(spanish_board(SPANISH_PAIR["corrected"])))
    (output / "printed-layout.obz").write_bytes(pack(AUTHOR, True))
    (output / "digital-layout.obz").write_bytes(pack(DIGITAL, False))
    (output / "attribution.json").write_text(json.dumps(attribution(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=EXAMPLES)
    generate(parser.parse_args().output_dir)
