#!/usr/bin/env python3
"""Add a paper's figure by hand, for papers whose figure update_figures.py cannot fetch.

Run from the repository root:

    python scripts/add_figure.py 10.1126/science.adg5585 ~/Downloads/figure1.png
    python scripts/add_figure.py DOI IMAGE --label "Graphical abstract" --license "CC BY 4.0"
    python scripts/add_figure.py DOI --remove

IMAGE is the figure exactly as it appears in the paper (PNG, JPEG or TIFF, as large as
you have it). The script stores a web-sized copy and a thumbnail under
assets/images/papers/manual/ and records them in _data/figures_manual.yml, where an
entry takes priority over the automatic figure for the same paper.

If the paper already has an automatic figure with an open license and IMAGE is a
sharper copy of that same picture, the license is carried over.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import yaml

import update_figures as uf

MANUAL_FILE = uf.ROOT / "_data" / "figures_manual.yml"
MANUAL_DIR = uf.IMAGE_DIR / "manual"
HEADER = """# Figures added by hand, keyed by DOI. An entry here takes priority over the automatic
# figure for the same paper. Do not edit by hand: use scripts/add_figure.py, which also
# makes the web-sized image and the thumbnail.
#
#   python scripts/add_figure.py DOI path/to/figure.png [--label "Figure 1"] [--license "CC BY 4.0"]
#   python scripts/add_figure.py DOI --remove
"""


def load(path: Path = MANUAL_FILE) -> dict:
    return (yaml.safe_load(path.read_text(encoding="utf-8")) or {}) if path.exists() else {}


def dump(entries: dict, path: Path = MANUAL_FILE) -> None:
    body = yaml.safe_dump(dict(sorted(entries.items())), allow_unicode=True, sort_keys=True, width=1000) if entries else "{}\n"
    path.write_text(HEADER + body, encoding="utf-8")


def license_named(name: str) -> tuple[str, str]:
    """("CC BY-NC 4.0", its URL) for a license written like "CC BY-NC 4.0" or "cc by-nc"."""
    parts = name.strip().lower().replace("cc-", "cc ").split()
    if parts[:1] == ["cc0"] or parts[:2] == ["cc", "0"]:
        return "CC0 1.0", "https://creativecommons.org/publicdomain/zero/1.0/"
    if len(parts) < 2 or parts[0] != "cc":
        raise ValueError(f"not a Creative Commons license: {name!r}")
    version = parts[2] if len(parts) > 2 else "4.0"
    found = uf.license_from_url(f"https://creativecommons.org/licenses/{parts[1]}/{version}/")
    if not found:
        raise ValueError(f"not a Creative Commons license: {name!r}")
    return found


def carried_license(doi: str, data: bytes, figures: dict) -> tuple[str, str] | None:
    """The automatic figure's license, if `data` shows that same picture."""
    entry = figures.get(doi) or {}
    current = uf.ROOT / str(entry.get("image", "")).lstrip("/")
    if entry.get("status") == "ok" and entry.get("license") and current.is_file() and uf.same_picture(data, current.read_bytes()):
        return entry["license"], entry["license_url"]
    return None


def add(doi: str, data: bytes, label: str, license_name: str | None, copyright_line: str | None, credit: str | None,
        figures: dict, entries: dict, image_dir: Path = MANUAL_DIR) -> dict:
    saved = uf.save_images(data, uf.slug_for(doi), image_dir, "/assets/images/papers/manual")
    entry = {**saved, "label": label}
    licensed = license_named(license_name) if license_name else carried_license(doi, data, figures)
    if licensed:
        entry["license"], entry["license_url"] = licensed
    if copyright_line:
        entry["copyright"] = copyright_line
    if credit:
        entry["credit"] = credit
    entries[doi] = entry
    return entry


def remove(doi: str, entries: dict) -> bool:
    entry = entries.pop(doi, None)
    for key in ("image", "thumb"):
        if entry and entry.get(key):
            (uf.ROOT / entry[key].lstrip("/")).unlink(missing_ok=True)
    return entry is not None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("doi")
    parser.add_argument("image", nargs="?", type=Path)
    parser.add_argument("--label", default="Figure 1", help='what the picture is: "Figure 1" (default), "Graphical abstract", ...')
    parser.add_argument("--license", help='Creative Commons license of the paper, e.g. "CC BY-NC-ND 4.0", if it has one')
    parser.add_argument("--copyright", help='copyright line to show when there is no open license, e.g. "© 2023 The Authors"')
    parser.add_argument("--credit", help="replace the whole credit line with this text")
    parser.add_argument("--remove", action="store_true", help="remove the hand-added figure for this paper")
    args = parser.parse_args(argv)

    doi = args.doi.strip().lower().removeprefix("https://doi.org/")
    listed = {p["doi"].lower() for p in json.loads(uf.PUBLICATIONS_FILE.read_text(encoding="utf-8"))}
    if doi not in listed:
        parser.error(f"{doi} is not in _data/publications.json")
    entries = load()
    if args.remove:
        print("Removed." if remove(doi, entries) else "No hand-added figure for this paper.")
    else:
        if not args.image or not args.image.is_file():
            parser.error("give the image file to add")
        data = args.image.read_bytes()
        if not uf.image_size(data):
            parser.error(f"{args.image} is not an image this script can read")
        figures = json.loads(uf.FIGURES_FILE.read_text(encoding="utf-8")) if uf.FIGURES_FILE.exists() else {}
        entry = add(doi, data, args.label, args.license, args.copyright, args.credit, figures, entries)
        print(f"{doi}: {entry['label']}, {entry['width']}x{entry['height']}, {entry.get('license') or 'no open license'}")
    dump(entries)
    return 0


if __name__ == "__main__":
    sys.exit(main())
