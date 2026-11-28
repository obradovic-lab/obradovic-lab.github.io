#!/usr/bin/env python3
"""Fetch one figure per paper, where the paper's license allows it.

Run from the repository root, after update_publications.py:

    python scripts/update_figures.py            # papers not looked at yet
    python scripts/update_figures.py --recheck  # look again at papers that had no usable figure
    python scripts/update_figures.py --refresh  # fetch every figure again

For every journal article and preprint in _data/publications.json the script establishes
a Creative Commons license in one of two ways, and uses nothing else:

  1. Europe PMC holds an open-access copy of the paper and names its license.
  2. The publisher's own record at Crossref gives a Creative Commons license for the
     published version, already in force. If the same record also says "all rights
     reserved", the paper is skipped until a person confirms the license (see
     publications.open_license_confirmed in _config.yml).

It takes the graphical abstract if the paper has one, otherwise Figure 1. Europe PMC only
keeps web-sized copies, so where the publisher serves the original (Springer Nature,
Elsevier) the script fetches that instead, after checking that it is the same picture. The
figure is saved under assets/images/papers/ (full size and thumbnail) and its label,
license and source are recorded in _data/figures.json. Images are resized but never
cropped or altered, which keeps "no derivatives" licenses satisfied.

Papers without an open license are handled according to publications.figures_without_open_license
in _config.yml. If it is off, they are recorded as having no figure and shown text-only.
If it is on (the lab has decided to show a figure from each of its own papers), the script
also takes the figure from the publishers whose image servers it can reach (Elsevier,
Springer Nature, JCI) and credits it to the article without a license.

Where the script cannot reach a figure, add one to _data/figures_manual.yml instead; this
script leaves that file alone.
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
CONFIG_FILE = ROOT / "_config.yml"
PUBLICATIONS_FILE = ROOT / "_data" / "publications.json"
FIGURES_FILE = ROOT / "_data" / "figures.json"
IMAGE_DIR = ROOT / "assets" / "images" / "papers"

API = "https://www.ebi.ac.uk/europepmc/webservices/rest"
CROSSREF = "https://api.crossref.org/works/"
SPRINGER_IMAGES = "https://media.springernature.com/full/springer-static/image/"
ELSEVIER_IMAGES = "https://ars.els-cdn.com/content/image/"
JCI_IMAGES = {"jci": "https://dm5migu4zj3pb.cloudfront.net/manuscripts/", "jci.insight.": "https://df6sxcketz7bb.cloudfront.net/manuscripts/"}
# Cell Press journals, where the file Elsevier calls "fx1" is the (square) graphical abstract.
CELL_PRESS = {
    "cell", "cancer cell", "cell stem cell", "cell reports", "cell reports medicine", "cell metabolism", "cell systems",
    "cell genomics", "cell host & microbe", "cell chemical biology", "molecular cell", "developmental cell", "immunity",
    "neuron", "med", "structure", "current biology", "iscience", "patterns", "cell reports methods",
}
USER_AGENT = "lab-website-figure-sync/1.0 (+https://pages.github.com)"
MAX_ARCHIVE_BYTES = 250 * 1024 * 1024      # skip papers whose file archive is larger than this
MAX_IMAGE_BYTES = 60 * 1024 * 1024
RECHECK_AFTER_DAYS = 14                    # papers with no figure are looked at again after this long
FULL_MAX = 2400                            # longest side of the stored figure, in pixels
THUMB_WIDTH = 480

XLINK = "{http://www.w3.org/1999/xlink}href"
IMAGE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".gif", ".tif", ".tiff")
SAME_PICTURE_CORRELATION = 0.8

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


def license_from_url(url: str | None) -> tuple[str, str] | None:
    """("CC BY-NC-ND 4.0", canonical URL) for a Creative Commons license URL, otherwise None."""
    match = re.search(r"creativecommons\.org/licenses/(by(?:-nc)?(?:-nd|-sa)?)/(\d\.\d)", (url or "").lower())
    if match:
        return f"CC {match.group(1).upper()} {match.group(2)}", f"https://creativecommons.org/licenses/{match.group(1)}/{match.group(2)}/"
    if "creativecommons.org/publicdomain/zero" in (url or "").lower():
        return "CC0 1.0", "https://creativecommons.org/publicdomain/zero/1.0/"
    return None


def license_from_xml(root: ET.Element) -> tuple[str, str] | None:
    """The exact license name and URL stated in the article, e.g. ("CC BY-NC-ND 4.0", "https://...")."""
    urls = [el.get(XLINK) or "" for el in root.iter() if el.tag.endswith("license")]
    urls += [(el.text or "").strip() for el in root.iter() if el.tag.endswith("license_ref")]
    urls += [el.get(XLINK) or "" for el in root.iter() if el.tag.endswith("ext-link")]
    return next((found for found in map(license_from_url, urls) if found), None)


def license_from_crossref(work: dict, today: dt.date) -> tuple[str, str] | None:
    """The Creative Commons license Crossref gives for the published version, if it is in force today."""
    for item in work.get("license") or []:
        if item.get("content-version") != "vor":
            continue                       # text-mining and accepted-manuscript licenses do not cover the published figures
        found = license_from_url(item.get("URL"))
        if not found:
            continue
        try:
            start = dt.date(*((item.get("start") or {}).get("date-parts") or [[]])[0])
        except (TypeError, ValueError):
            continue
        if start <= today:
            return found
    return None


def rights_reserved(work: dict) -> bool:
    """True if the publisher's copyright line says "all rights reserved", which contradicts an open license."""
    return any(item.get("name") == "copyright" and "all rights reserved" in (item.get("value") or "").lower()
               for item in work.get("assertion") or [])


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


# --------------------------------------------------------------------------- publisher originals

def springer_stem(doi: str, number: int = 1) -> str | None:
    """File name Springer Nature gives a paper's figure, e.g. 41598_2024_51889_Fig1_HTML, worked out from the DOI."""
    match = re.fullmatch(r"10\.\d{4,5}/s(\d{5})-(\d{3})-(\d{1,5})-[0-9a-z]", doi.lower())
    if not match:
        return None
    year = int(match.group(2))
    year += 2000 if year < 900 else 1000              # the DOI carries the last three digits of the year
    return f"{match.group(1)}_{year}_{int(match.group(3))}_Fig{number}_HTML"


def elsevier_pii(work: dict) -> str | None:
    """Elsevier's article identifier, which its image addresses are built from."""
    return next((i for i in work.get("alternative-id") or [] if re.fullmatch(r"S[0-9]{15}[0-9X]", i)), None)


def original_candidates(doi: str, work: dict, href: str | None) -> list[tuple[str, str | None]]:
    """Where the publisher serves the full-size figure: (address, label) pairs to try in order.

    `href` is the file name the open-access copy uses for the chosen figure. If it is the
    publisher's own name, the same file is asked for and the label is left to the caller
    (None). Otherwise Figure 1 is asked for.
    """
    stem = re.sub(r"\.[A-Za-z]{3,4}$", "", Path(href).name) if href else ""
    found = []
    springer = stem if re.fullmatch(r"\d{5}_\d{4}_\d+_Fig\w+_HTML", stem) else None
    figure_one = springer_stem(doi)
    for name, label in ((springer, None), (figure_one, "Figure 1")):
        if name and not (label and springer):
            base = f"{SPRINGER_IMAGES}art%3A{urllib.parse.quote(doi, safe='')}/MediaObjects/{name}"
            found += [(base + ".png", label), (base + ".jpg", label)]
    pii = elsevier_pii(work)
    if pii:
        same = stem.lower() if re.fullmatch(r"(gr|fx|ga)\d+", stem.lower()) else None
        names = [(same, None)] if same else [("gr1", "Figure 1")]        # Elsevier calls Figure 1 "gr1"
        if not same and any(title.lower() in CELL_PRESS for title in work.get("container-title") or []):
            names.insert(0, ("fx1", "Graphical abstract"))
        for name, label in names:
            found += [(f"{ELSEVIER_IMAGES}1-s2.0-{pii}-{name}_lrg.jpg", label), (f"{ELSEVIER_IMAGES}1-s2.0-{pii}-{name}.jpg", label)]
    jci = re.fullmatch(r"10\.1172/(jci\.insight\.|jci)(\d+)", doi.lower())
    if jci:
        journal, number = jci.group(1), int(jci.group(2))
        base = f"{JCI_IMAGES[journal]}{number // 1000 * 1000}/{number}/large/{'JCI' if journal == 'jci' else journal}{number}"
        found += [(base + ".ga.jpg", "Graphical abstract"), (base + ".f1.jpg", "Figure 1")]
    return found


def fetch_original(doi: str, work: dict, href: str | None) -> dict | None:
    """The publisher's full-size copy of the figure, or None if it serves none we can read."""
    for url, label in original_candidates(doi, work, href):
        try:
            data = fetch(url, accept="image/*", limit=MAX_IMAGE_BYTES, retries=2)
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            continue                       # blocked or unreachable: carry on with what we have
        size = image_size(data) if data else None
        if not size:
            continue
        if url.startswith(ELSEVIER_IMAGES) and label == "Graphical abstract" and size[0] != size[1]:
            continue                       # Cell Press graphical abstracts are square; this "fx1" is some other picture
        return {"data": data, "label": label}
    return None


# --------------------------------------------------------------------------- images

def open_image(data: bytes):
    from PIL import Image

    image = Image.open(io.BytesIO(data))
    image.load()
    if image.mode in ("RGBA", "LA", "P"):
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, (255, 255, 255))
        background.paste(rgba, mask=rgba.split()[-1])
        return background
    return image.convert("RGB")


def image_size(data: bytes) -> tuple[int, int] | None:
    try:
        return open_image(data).size
    except Exception:                      # not an image, or one Pillow cannot read
        return None


def same_picture(first: bytes, second: bytes) -> bool:
    """True if two files show the same figure at different sizes.

    They must have the same shape, and their brightness patterns must match once both are
    shrunk to a small grid. On real papers, copies of one figure correlate above 0.95 and
    different figures of the same paper below 0.35.
    """
    from PIL import Image

    a, b = open_image(first), open_image(second)
    if abs(a.width / a.height - b.width / b.height) > 0.03 * (a.width / a.height):
        return False
    x, y = (image.convert("L").resize((32, 32), Image.BOX).tobytes() for image in (a, b))
    mean_x, mean_y = sum(x) / len(x), sum(y) / len(y)
    spread = (sum((p - mean_x) ** 2 for p in x) * sum((q - mean_y) ** 2 for q in y)) ** 0.5
    if spread == 0:
        return x == y                      # flat images: the same only if identical
    return sum((p - mean_x) * (q - mean_y) for p, q in zip(x, y)) / spread >= SAME_PICTURE_CORRELATION


def save_images(data: bytes, slug: str, image_dir: Path = IMAGE_DIR, url_base: str = "/assets/images/papers") -> dict:
    from PIL import Image

    image = open_image(data)
    image_dir.mkdir(parents=True, exist_ok=True)
    full = image.copy()
    full.thumbnail((FULL_MAX, FULL_MAX), Image.LANCZOS)                 # resize only: never crop, never enlarge
    full.save(image_dir / f"{slug}.jpg", "JPEG", quality=86, subsampling=0, optimize=True, progressive=True)
    thumb = image.copy()
    thumb.thumbnail((THUMB_WIDTH, THUMB_WIDTH * 4), Image.LANCZOS)
    thumb.save(image_dir / f"{slug}-thumb.jpg", "JPEG", quality=84, subsampling=0, optimize=True, progressive=True)
    return {
        "image": f"{url_base}/{slug}.jpg", "thumb": f"{url_base}/{slug}-thumb.jpg",
        "width": full.width, "height": full.height, "thumb_width": thumb.width, "thumb_height": thumb.height,
    }


# --------------------------------------------------------------------------- per paper

def none(reason: str, today: dt.date) -> dict:
    return {"status": "none", "reason": reason, "checked": today.isoformat()}


def from_europe_pmc(doi: str) -> tuple[dict | None, str]:
    """The figure in Europe PMC's open-access copy, as (figure, ""), or (None, why there is none)."""
    query = urllib.parse.quote(f'DOI:"{doi}"')
    raw = fetch(f"{API}/search?query={query}&resultType=core&format=json", accept="application/json")
    results = (json.loads(raw)["resultList"]["result"] if raw else [])
    record = next((r for r in results if (r.get("doi") or "").lower() == doi.lower()), None)
    if record is None:
        return None, "not in Europe PMC"
    pmcid = record.get("pmcid")
    if not pmcid or record.get("isOpenAccess") != "Y":
        return None, "no open-access copy"
    label = license_from_label(record.get("license"))
    if label is None:
        return None, f"license does not allow reuse ({record.get('license') or 'none stated'})"

    xml = fetch(f"{API}/{pmcid}/fullTextXML", accept="application/xml")
    root = parse_article(xml) if xml else None
    if root is None:
        return None, "full text unavailable"
    figure = choose_figure(root)
    if figure is None:
        return None, "article has no figures"

    archive = fetch(f"{API}/{pmcid}/supplementaryFiles?includeInlineImage=true", limit=MAX_ARCHIVE_BYTES)
    if not archive:
        return None, "figure files unavailable or too large"
    try:
        with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
            member = find_in_archive(bundle.namelist(), figure["href"])
            if member is None:
                return None, "figure file not found"
            data = bundle.read(member)
    except (zipfile.BadZipFile, OSError) as err:
        return None, f"could not read figure ({err.__class__.__name__})"
    if not image_size(data):
        return None, "could not read figure"

    stated = license_from_xml(root)
    fallback = f"https://creativecommons.org/licenses/{label[1]}/4.0/" if label[1] else "https://creativecommons.org/publicdomain/zero/1.0/"
    return {
        "data": data, "href": figure["href"], "label": figure["label"],
        "license": stated if stated else (label[0], fallback), "source": f"https://europepmc.org/article/PMC/{pmcid}",
    }, ""


def crossref_work(doi: str) -> dict:
    raw = fetch(CROSSREF + urllib.parse.quote(doi), accept="application/json")
    return json.loads(raw).get("message", {}) if raw else {}


def copyright_line(work: dict) -> str | None:
    """The copyright holder as the publisher's record states it, e.g. "© 2021 Elsevier Inc."."""
    for item in work.get("assertion") or []:
        if item.get("name") == "copyright" and item.get("value"):
            first = re.split(r"\.\s+(?=Published|All rights)", item["value"].strip())[0].rstrip(".")
            first = re.sub(r"^Copyright\s+(?=©)", "", first)
            return first + "." if re.search(r"\b(Inc|Ltd|B\.V)$", first) else first
    return None


def figure_for(doi: str, today: dt.date, confirmed: frozenset[str] = frozenset(), all_papers: bool = False) -> dict:
    """The figure for one paper. `all_papers` also covers papers without an open license (see the top of this file)."""
    found, reason = from_europe_pmc(doi)
    work = crossref_work(doi)
    published = license_from_crossref(work, today)          # license on the publisher's own copy
    if published and rights_reserved(work) and doi.lower() not in confirmed:
        reason = f"license unclear: Crossref lists {published[0]}, but the copyright line says all rights reserved"
        published = None

    chosen = found
    if found or published:
        original = fetch_original(doi, work, found["href"] if found else None)
        if original and found and same_picture(found["data"], original["data"]):
            # The same figure, straight from the publisher: keep whichever copy is larger.
            if max(image_size(original["data"])) > max(image_size(found["data"])):
                chosen = {**found, "data": original["data"]}
        elif original and published:
            # The publisher's copy is openly licensed in its own right.
            chosen = {"data": original["data"], "label": original["label"] or (found or {}).get("label") or "Figure 1",
                      "license": published, "source": f"https://doi.org/{doi}"}
        elif published and not found:
            reason = f"open license ({published[0]}), but the publisher serves no figure file this script can fetch"
    elif reason == "no open-access copy":
        reason = "no open license"
    if chosen is None and all_papers and not published:
        # No open license: shown on the lab's own decision, credited to the article.
        original = fetch_original(doi, work, None)
        if original:
            chosen = {"data": original["data"], "label": original["label"] or "Figure 1", "license": (None, None),
                      "source": f"https://doi.org/{doi}", "copyright": copyright_line(work)}
        else:
            reason += "; no figure file this script can fetch"
    if chosen is None:
        return none(reason, today)

    saved = save_images(chosen["data"], slug_for(doi))
    entry = {
        "status": "ok", **saved, "label": chosen["label"], "license": chosen["license"][0], "license_url": chosen["license"][1],
        "source": chosen["source"], "checked": today.isoformat(),
    }
    if chosen.get("copyright"):
        entry["copyright"] = chosen["copyright"]
    return entry


def needs_check(entry: dict | None, today: dt.date, recheck: bool, refresh: bool = False) -> bool:
    if entry is None or refresh:
        return True
    if entry.get("status") == "ok":
        return not (ROOT / entry["image"].lstrip("/")).exists()
    if recheck:
        return True
    try:
        return (today - dt.date.fromisoformat(entry.get("checked", ""))).days >= RECHECK_AFTER_DAYS
    except ValueError:
        return True


def settings() -> dict:
    """The publications block of _config.yml."""
    import yaml

    config = yaml.safe_load(CONFIG_FILE.read_text(encoding="utf-8")) or {}
    return config.get("publications") or {}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--recheck", action="store_true", help="look again at papers recorded as having no figure")
    parser.add_argument("--refresh", action="store_true", help="fetch every figure again, including those already saved")
    args = parser.parse_args(argv)

    today = dt.date.today()
    publications = json.loads(PUBLICATIONS_FILE.read_text(encoding="utf-8"))
    figures = json.loads(FIGURES_FILE.read_text(encoding="utf-8")) if FIGURES_FILE.exists() else {}
    wanted = [p["doi"] for p in publications if p["type"] in ("journal", "preprint")]
    config = settings()
    confirmed = frozenset(str(d).lower() for d in config.get("open_license_confirmed") or [])
    all_papers = bool(config.get("figures_without_open_license"))

    for doi in wanted:
        if not needs_check(figures.get(doi), today, args.recheck, args.refresh):
            continue
        try:
            figures[doi] = figure_for(doi, today, confirmed, all_papers)
        except Exception as err:   # one paper's network trouble should not stop the rest
            log(f"  ! {doi}: {err}")
            continue
        entry = figures[doi]
        log(f"  {doi}: " + (f"{entry['label']}, {entry['license'] or 'no open license'}, {entry['width']}x{entry['height']}" if entry["status"] == "ok" else entry["reason"]))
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
