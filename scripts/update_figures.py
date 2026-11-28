#!/usr/bin/env python3
"""Fetch one figure per paper, where the paper's license allows it.

Run from the repository root, after update_publications.py:

    python scripts/update_figures.py            # papers not looked at yet
    python scripts/update_figures.py --recheck  # look again at papers that had no usable figure

For every journal article and preprint in _data/publications.json this script asks
Europe PMC whether an open-access copy exists and under which license. Only Creative
Commons licenses that permit redistribution are used. For those papers it takes the
graphical abstract if there is one, otherwise Figure 1, saves it under
assets/images/papers/ (full size and thumbnail) and records the label, license and
source in _data/figures.json. The image is resized but never cropped or altered,
which keeps "no derivatives" licenses satisfied.

Papers without an open license are recorded as having no figure and are shown
text-only. To show a figure for one of those (with the publisher's permission), add it
to _data/figures_manual.yml instead; this script leaves that file alone.
"""

from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLICATIONS_FILE = ROOT / "_data" / "publications.json"
FIGURES_FILE = ROOT / "_data" / "figures.json"
IMAGE_DIR = ROOT / "assets" / "images" / "papers"

API = "https://www.ebi.ac.uk/europepmc/webservices/rest"
USER_AGENT = "lab-website-figure-sync/1.0 (+https://pages.github.com)"
MAX_ARCHIVE_BYTES = 250 * 1024 * 1024      # skip papers whose file archive is larger than this
RECHECK_AFTER_DAYS = 30                    # papers with no figure are looked at again after this long
FULL_MAX = 1600                            # longest side of the stored figure, in pixels
THUMB_WIDTH = 480

XLINK = "{http://www.w3.org/1999/xlink}href"
IMAGE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".gif", ".tif", ".tiff")

# Europe PMC's license labels that allow showing a figure on a non-commercial lab website.
LICENSES = {
    "cc by": ("CC BY", "by"),
    "cc by-sa": ("CC BY-SA", "by-sa"),
    "cc by-nd": ("CC BY-ND", "by-nd"),
    "cc by-nc": ("CC BY-NC", "by-nc"),
    "cc by-nc-sa": ("CC BY-NC-SA", "by-nc-sa"),
    "cc by-nc-nd": ("CC BY-NC-ND", "by-nc-nd"),
    "cc0": ("CC0", None),
}


def log(msg: str) -> None:
    print(msg, file=sys.stderr)


def fetch(url: str, accept: str = "*/*", limit: int | None = None, retries: int = 3) -> bytes | None:
    """GET a URL. Returns None on 404 or when the body is larger than `limit`."""
    req = urllib.request.Request(url, headers={"Accept": accept, "User-Agent": USER_AGENT})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                length = resp.headers.get("Content-Length")
                if limit and length and int(length) > limit:
                    return None
                chunks, size = [], 0
                while True:
                    chunk = resp.read(1 << 20)
                    if not chunk:
                        break
                    size += len(chunk)
                    if limit and size > limit:
                        return None
                    chunks.append(chunk)
                return b"".join(chunks)
        except urllib.error.HTTPError as err:
            if err.code == 404:
                return None
            if attempt == retries - 1:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if attempt == retries - 1:
                raise
        time.sleep(2 ** attempt)
    return None


def slug_for(doi: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", doi.lower()).strip("-")


# --------------------------------------------------------------------------- license

def license_from_label(label: str | None) -> tuple[str, str | None] | None:
    """Map Europe PMC's license label to (name, canonical Creative Commons path), or None if unusable."""
    return LICENSES.get((label or "").strip().lower())


def license_from_xml(root: ET.Element) -> tuple[str, str] | None:
    """The exact license name and URL stated in the article, e.g. ("CC BY-NC-ND 4.0", "https://...")."""
    urls = [el.get(XLINK) or "" for el in root.iter() if el.tag.endswith("license")]
    urls += [(el.text or "").strip() for el in root.iter() if el.tag.endswith("license_ref")]
    urls += [el.get(XLINK) or "" for el in root.iter() if el.tag.endswith("ext-link")]
    for url in urls:
        match = re.search(r"creativecommons\.org/licenses/([a-z-]+)/(\d\.\d)", url)
        if match:
            return f"CC {match.group(1).upper()} {match.group(2)}", f"https://creativecommons.org/licenses/{match.group(1)}/{match.group(2)}/"
        if "creativecommons.org/publicdomain/zero" in url:
            return "CC0 1.0", "https://creativecommons.org/publicdomain/zero/1.0/"
    return None


# --------------------------------------------------------------------------- article XML

def local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def text_of(el: ET.Element | None) -> str:
    return re.sub(r"\s+", " ", "".join(el.itertext())).strip() if el is not None else ""


def parse_article(xml: bytes) -> ET.Element | None:
    try:
        return ET.fromstring(xml)
    except ET.ParseError:
        # Some records carry HTML entities that are undefined without the DTD.
        cleaned = re.sub(rb"&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)[A-Za-z0-9]+;", b" ", xml)
        try:
            return ET.fromstring(cleaned)
        except ET.ParseError:
            return None


def first_graphic(el: ET.Element) -> str | None:
    for node in el.iter():
        if local(node.tag) == "graphic" and node.get(XLINK):
            return node.get(XLINK)
    return None


def choose_figure(root: ET.Element) -> dict | None:
    """The graphical abstract if the article has one, otherwise its first figure."""
    for node in root.iter():
        if local(node.tag) == "abstract" and node.get("abstract-type") in ("graphical", "graphical-abstract"):
            href = first_graphic(node)
            if href:
                return {"href": href, "label": "Graphical abstract"}
    for node in root.iter():
        if local(node.tag) != "fig":
            continue
        href = first_graphic(node)
        if not href:
            continue
        label = text_of(next((c for c in node if local(c.tag) == "label"), None)).rstrip(".:")
        label = re.sub(r"^fig(ure)?\.?\s*", "Figure ", label, flags=re.I).strip() or "Figure 1"
        return {"href": href, "label": label}
    return None


def find_in_archive(names: list[str], href: str) -> str | None:
    """Pick the archive member for a graphic reference, preferring web formats over TIFF and thumbnails."""
    wanted = Path(href).name.lower()
    stem = wanted.rsplit(".", 1)[0] if wanted.endswith(IMAGE_EXTENSIONS) else wanted
    candidates = []
    for name in names:
        base = Path(name).name.lower()
        if not base.endswith(IMAGE_EXTENSIONS):
            continue
        if base == wanted or base.rsplit(".", 1)[0] == stem:
            candidates.append((IMAGE_EXTENSIONS.index("." + base.rsplit(".", 1)[1]), name))
    return min(candidates)[1] if candidates else None


# --------------------------------------------------------------------------- images

def save_images(data: bytes, slug: str, image_dir: Path = IMAGE_DIR) -> dict:
    from PIL import Image

    image = Image.open(io.BytesIO(data))
    image.load()
    if image.mode in ("RGBA", "LA", "P"):
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, (255, 255, 255))
        background.paste(rgba, mask=rgba.split()[-1])
        image = background
    else:
        image = image.convert("RGB")
    image_dir.mkdir(parents=True, exist_ok=True)
    full = image.copy()
    full.thumbnail((FULL_MAX, FULL_MAX), Image.LANCZOS)                 # resize only: never crop
    full.save(image_dir / f"{slug}.jpg", "JPEG", quality=84, optimize=True, progressive=True)
    thumb = image.copy()
    thumb.thumbnail((THUMB_WIDTH, THUMB_WIDTH * 4), Image.LANCZOS)
    thumb.save(image_dir / f"{slug}-thumb.jpg", "JPEG", quality=80, optimize=True, progressive=True)
    return {
        "image": f"/assets/images/papers/{slug}.jpg", "thumb": f"/assets/images/papers/{slug}-thumb.jpg",
        "width": full.width, "height": full.height, "thumb_width": thumb.width, "thumb_height": thumb.height,
    }


# --------------------------------------------------------------------------- per paper

def none(reason: str, today: dt.date) -> dict:
    return {"status": "none", "reason": reason, "checked": today.isoformat()}


def figure_for(doi: str, today: dt.date) -> dict:
    query = urllib.parse.quote(f'DOI:"{doi}"')
    raw = fetch(f"{API}/search?query={query}&resultType=core&format=json", accept="application/json")
    results = (json.loads(raw)["resultList"]["result"] if raw else [])
    record = next((r for r in results if (r.get("doi") or "").lower() == doi.lower()), None)
    if record is None:
        return none("not in Europe PMC", today)
    pmcid = record.get("pmcid")
    if not pmcid or record.get("isOpenAccess") != "Y":
        return none("no open-access copy", today)
    label = license_from_label(record.get("license"))
    if label is None:
        return none(f"license does not allow reuse ({record.get('license') or 'none stated'})", today)

    xml = fetch(f"{API}/{pmcid}/fullTextXML", accept="application/xml")
    root = parse_article(xml) if xml else None
    if root is None:
        return none("full text unavailable", today)
    figure = choose_figure(root)
    if figure is None:
        return none("article has no figures", today)

    archive = fetch(f"{API}/{pmcid}/supplementaryFiles?includeInlineImage=true", limit=MAX_ARCHIVE_BYTES)
    if not archive:
        return none("figure files unavailable or too large", today)
    try:
        with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
            member = find_in_archive(bundle.namelist(), figure["href"])
            if member is None:
                return none("figure file not found", today)
            saved = save_images(bundle.read(member), slug_for(doi))
    except (zipfile.BadZipFile, OSError) as err:
        return none(f"could not read figure ({err.__class__.__name__})", today)

    stated = license_from_xml(root)
    name, url = stated if stated else (label[0], f"https://creativecommons.org/licenses/{label[1]}/4.0/" if label[1] else "https://creativecommons.org/publicdomain/zero/1.0/")
    return {
        "status": "ok", **saved, "label": figure["label"], "license": name, "license_url": url,
        "source": f"https://europepmc.org/article/PMC/{pmcid}", "checked": today.isoformat(),
    }


def needs_check(entry: dict | None, today: dt.date, recheck: bool) -> bool:
    if entry is None:
        return True
    if entry.get("status") == "ok":
        return not (ROOT / entry["image"].lstrip("/")).exists()
    if recheck:
        return True
    try:
        return (today - dt.date.fromisoformat(entry.get("checked", ""))).days >= RECHECK_AFTER_DAYS
    except ValueError:
        return True


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--recheck", action="store_true", help="look again at papers recorded as having no figure")
    args = parser.parse_args(argv)

    today = dt.date.today()
    publications = json.loads(PUBLICATIONS_FILE.read_text(encoding="utf-8"))
    figures = json.loads(FIGURES_FILE.read_text(encoding="utf-8")) if FIGURES_FILE.exists() else {}
    wanted = [p["doi"] for p in publications if p["type"] in ("journal", "preprint")]

    for doi in wanted:
        if not needs_check(figures.get(doi), today, args.recheck):
            continue
        try:
            figures[doi] = figure_for(doi, today)
        except Exception as err:   # one paper's network trouble should not stop the rest
            log(f"  ! {doi}: {err}")
            continue
        entry = figures[doi]
        log(f"  {doi}: " + (f"{entry['label']}, {entry['license']}" if entry["status"] == "ok" else entry["reason"]))
        time.sleep(0.3)

    # Forget papers that are no longer listed, and their images.
    for doi in [d for d in figures if d not in wanted]:
        entry = figures.pop(doi)
        for key in ("image", "thumb"):
            if entry.get(key):
                (ROOT / entry[key].lstrip("/")).unlink(missing_ok=True)

    text = json.dumps(dict(sorted(figures.items())), ensure_ascii=False, indent=1) + "\n"
    if not FIGURES_FILE.exists() or FIGURES_FILE.read_text(encoding="utf-8") != text:
        FIGURES_FILE.write_text(text, encoding="utf-8")
    shown = sum(1 for d in wanted if figures.get(d, {}).get("status") == "ok")
    log(f"{shown} of {len(wanted)} papers have a figure")
    return 0


if __name__ == "__main__":
    sys.exit(main())
