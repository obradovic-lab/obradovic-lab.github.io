#!/usr/bin/env python3
"""Rebuild _data/publications.json from ORCID and Crossref.

Run from the repository root:

    python scripts/update_publications.py            # normal nightly run
    python scripts/update_publications.py --refresh  # re-fetch every paper's metadata

What it does:
  1. Reads the ORCID iDs and settings under `publications:` in _config.yml.
  2. Downloads the public list of works for each ORCID iD.
  3. Fetches full metadata (authors, journal, date) for each DOI from Crossref.
     Papers already in publications.json are reused unless --refresh is given.
  4. Classifies each paper as a journal article, preprint or conference abstract,
     removes duplicates, and applies _data/publication_overrides.yml.
  5. Writes _data/publications.json (sorted newest first).
  6. For each new journal article published in the last NEWS_WINDOW_DAYS days,
     writes a news item into _news/.

If ORCID cannot be reached the script exits with an error and changes nothing,
so the live site keeps its current list.
"""

from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
CONFIG_FILE = ROOT / "_config.yml"
OUTPUT_FILE = ROOT / "_data" / "publications.json"
OVERRIDES_FILE = ROOT / "_data" / "publication_overrides.yml"
NEWS_DIR = ROOT / "_news"

USER_AGENT = "lab-website-publication-sync/1.0 (+https://pages.github.com)"
NEWS_WINDOW_DAYS = 180

# DOI prefixes that belong to preprint servers.
PREPRINT_PREFIXES = {
    "10.1101",   # bioRxiv / medRxiv (Cold Spring Harbor)
    "10.64898",  # openRxiv (bioRxiv / medRxiv since 2025)
    "10.21203",  # Research Square
    "10.48550",  # arXiv
    "10.2139",   # SSRN
    "10.20944",  # Preprints.org
    "10.31219",  # OSF Preprints
}

# DOI patterns used by meeting abstracts that are published in journal supplements.
ABSTRACT_DOI_PATTERNS = [
    re.compile(r"\.am\d{4}-", re.I),            # AACR Annual Meeting: 10.1158/1538-7445.AM2025-1234
    re.compile(r"\.sabcs\d{2}-", re.I),         # San Antonio Breast Cancer Symposium
    re.compile(r"_suppl", re.I),                # ASCO: 10.1200/JCO.2024.42.16_suppl.2500
    re.compile(r"/blood-\d{4}-\d+$", re.I),     # ASH: 10.1182/blood-2025-3558
    re.compile(r"sitc\d{4}", re.I),             # SITC: 10.1136/jitc-2023-SITC2023.0123
    re.compile(r"^10\.1158/.+-[a-z]{1,3}\d{2,4}$", re.I),  # AACR special conferences: ...TARGETEDTHERAP-B028
]

CROSSREF_SKIP_TYPES = {"peer-review", "component", "dataset", "grant", "standard"}


# --------------------------------------------------------------------------- helpers

def log(msg: str) -> None:
    print(msg, file=sys.stderr)


def fetch_json(url: str, accept: str = "application/json", retries: int = 3) -> dict | None:
    """GET a JSON document. Returns None on 404; raises after repeated failures."""
    req = urllib.request.Request(url, headers={"Accept": accept, "User-Agent": USER_AGENT})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            if err.code == 404:
                return None
            if attempt == retries - 1:
                raise
        except (urllib.error.URLError, TimeoutError):
            if attempt == retries - 1:
                raise
        time.sleep(2 ** attempt)
    return None


def normalize_doi(doi: str) -> str:
    doi = doi.strip()
    doi = re.sub(r"^(https?://(dx\.)?doi\.org/|doi:)", "", doi, flags=re.I)
    return doi.lower()


def clean_text(text: str) -> str:
    """Strip markup (Crossref titles may contain <i>, <sub>, ...) and tidy whitespace."""
    text = re.sub(r"<[^>]+>", "", text or "")
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def title_key(title: str) -> str:
    text = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "", text.lower())


def date_from_parts(parts: list | None) -> str | None:
    if not parts or not parts[0] or parts[0][0] is None:
        return None
    p = list(parts[0]) + [1, 1]
    year, month, day = int(p[0]), int(p[1] or 1), int(p[2] or 1)
    return f"{year:04d}-{month:02d}-{day:02d}"


def date_from_orcid(summary: dict) -> str | None:
    pub = summary.get("publication-date") or {}
    year = (pub.get("year") or {}).get("value")
    if not year:
        return None
    month = (pub.get("month") or {}).get("value") or "01"
    day = (pub.get("day") or {}).get("value") or "01"
    return f"{int(year):04d}-{int(month):02d}-{int(day):02d}"


# --------------------------------------------------------------------------- ORCID

def orcid_works(orcid: str) -> list[dict]:
    """Return one entry per ORCID work group: {doi, title, venue, date, orcid_type}."""
    data = fetch_json(f"https://pub.orcid.org/v3.0/{orcid}/works")
    if data is None:
        raise RuntimeError(f"ORCID record {orcid} not found")
    works = []
    for group in data.get("group", []):
        summary = group["work-summary"][0]
        ids = group.get("external-ids", {}).get("external-id", [])
        dois = [i["external-id-value"] for i in ids if i.get("external-id-type") == "doi"]
        works.append({
            "doi": normalize_doi(dois[0]) if dois else None,
            "title": clean_text(((summary.get("title") or {}).get("title") or {}).get("value", "")),
            "venue": clean_text((summary.get("journal-title") or {}).get("value", "")),
            "date": date_from_orcid(summary),
            "orcid_type": summary.get("type"),
        })
    return works


# --------------------------------------------------------------------------- Crossref

def crossref_record(doi: str) -> dict | None:
    data = fetch_json(f"https://api.crossref.org/works/{urllib.parse.quote(doi)}")
    return data.get("message") if data else None


def authors_from_crossref(msg: dict) -> list[dict]:
    authors = []
    for a in msg.get("author", []):
        if a.get("family"):
            authors.append({"given": clean_text(a.get("given", "")), "family": clean_text(a["family"])})
        elif a.get("name"):
            authors.append({"name": clean_text(a["name"])})
    return authors


def venue_from_crossref(msg: dict) -> str:
    for key in ("container-title", "short-container-title"):
        if msg.get(key):
            return clean_text(msg[key][0])
    if msg.get("institution"):
        return clean_text(msg["institution"][0].get("name", ""))
    if msg.get("group-title"):
        return clean_text(msg["group-title"])
    return clean_text(msg.get("publisher", ""))


def date_from_crossref(msg: dict) -> str | None:
    # The earliest public date: online first, then print, then issued.
    candidates = [
        date_from_parts((msg.get(k) or {}).get("date-parts"))
        for k in ("published-online", "posted", "published-print", "published", "issued")
    ]
    candidates = [c for c in candidates if c]
    return min(candidates) if candidates else None


# --------------------------------------------------------------------------- classification

def classify(doi: str, title: str, crossref_type: str | None, orcid_type: str | None) -> str:
    """Return 'journal', 'preprint' or 'abstract'."""
    prefix = doi.split("/", 1)[0]
    if crossref_type == "posted-content" or prefix in PREPRINT_PREFIXES:
        return "preprint"
    if any(p.search(doi) for p in ABSTRACT_DOI_PATTERNS):
        return "abstract"
    if re.match(r"^\s*(abstract|poster|oral presentation)\b", title, re.I):
        return "abstract"
    if crossref_type == "proceedings-article" or orcid_type in {"conference-abstract", "conference-poster"}:
        return "abstract"
    return "journal"


def is_supplement(msg: dict) -> bool:
    """Supplementary files, datasets and figures that publishers register as separate DOIs."""
    if msg.get("type") in CROSSREF_SKIP_TYPES:
        return True
    if msg.get("type") == "posted-content" and msg.get("subtype") not in (None, "preprint"):
        return True
    if (msg.get("relation") or {}).get("is-supplement-to"):
        return True
    title = clean_text((msg.get("title") or [""])[0])
    return bool(re.match(r"^\s*(supplementa(l|ry)\b|data from\b|table s\d|figure s\d)", title, re.I))


def is_correction(title: str) -> bool:
    return bool(re.match(r"^\s*(correction|erratum|corrigendum|retraction)\b", title, re.I))


# --------------------------------------------------------------------------- build

def build_record(work: dict, cached: dict | None, refresh: bool) -> dict | None:
    doi = work["doi"]
    if cached and not refresh:
        return dict(cached)
    try:
        msg = crossref_record(doi)
    except Exception as err:  # network trouble for one paper should not sink the run
        log(f"  ! Crossref failed for {doi}: {err}")
        msg = None
        if cached:
            return dict(cached)

    if msg is not None:
        if is_supplement(msg):
            return None
        title = clean_text((msg.get("title") or [work["title"]])[0])
        relations = msg.get("relation") or {}
        record = {
            "doi": doi,
            "title": title,
            "authors": authors_from_crossref(msg),
            "venue": venue_from_crossref(msg) or work["venue"],
            "date": date_from_crossref(msg) or work["date"],
            "crossref_type": msg.get("type"),
            "preprint_of": sorted({normalize_doi(r["id"]) for r in relations.get("is-preprint-of", [])
                                   if r.get("id-type", "doi") == "doi"}),
        }
    else:
        log(f"  ! No Crossref record for {doi}; using ORCID summary")
        record = {
            "doi": doi,
            "title": work["title"],
            "authors": [],
            "venue": work["venue"],
            "date": work["date"],
            "crossref_type": None,
            "preprint_of": [],
        }
    record["orcid_type"] = work["orcid_type"]
    return record


def finalize(records: list[dict], overrides: dict) -> list[dict]:
    out = []
    for rec in records:
        rec = dict(rec)
        if is_correction(rec["title"]):
            continue
        rec["type"] = classify(rec["doi"], rec["title"], rec.get("crossref_type"), rec.get("orcid_type"))
        override = overrides.get(rec["doi"]) or {}
        if override.get("hide"):
            continue
        for key in ("type", "title", "venue", "date"):
            if override.get(key):
                rec[key] = str(override[key])
        rec["url"] = f"https://doi.org/{rec['doi']}"
        rec["year"] = int(rec["date"][:4]) if rec.get("date") else None
        out.append(rec)

    # A preprint that was later published is dropped in favor of the paper: either Crossref
    # links the two ("is-preprint-of"), or the paper kept the preprint's exact title.
    published_titles = {title_key(r["title"]) for r in out if r["type"] != "preprint"}
    published_dois = {r["doi"] for r in out if r["type"] != "preprint"}
    out = [r for r in out if not (r["type"] == "preprint" and (
        title_key(r["title"]) in published_titles or set(r.get("preprint_of") or []) & published_dois))]

    # Same title twice within one type (e.g. two DOIs for one abstract): keep the earliest.
    seen, deduped = set(), []
    for r in sorted(out, key=lambda r: (r.get("date") or "9999")):
        key = (r["type"], title_key(r["title"]))
        if key in seen:
            continue
        seen.add(key)
        deduped.append(r)

    deduped.sort(key=lambda r: (r.get("date") or "0000", r["title"]), reverse=True)
    return deduped


# --------------------------------------------------------------------------- news

def slugify(text: str, limit: int = 60) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    text = re.sub(r"[^a-z0-9]+", "-", text).strip("-")
    if len(text) > limit:
        cut = text[:limit + 1]
        text = cut[:cut.rfind("-")] if "-" in cut else text[:limit]
    return text.strip("-") or "item"


def write_news_item(pub: dict, news_dir: Path = NEWS_DIR) -> Path:
    news_dir.mkdir(exist_ok=True)
    path = news_dir / f"{pub['date']}-paper-{slugify(pub['title'])}.md"
    if path.exists():
        return path
    title = pub["title"].replace("[", "\\[").replace("]", "\\]")
    body = f"New paper in *{pub['venue']}*: [{title}]({pub['url']})"
    path.write_text(
        "---\n"
        f"date: {pub['date']}\n"
        f"doi: \"{pub['doi']}\"\n"
        "source: publications\n"
        "render_with_liquid: false\n"
        "---\n"
        f"{body}\n",
        encoding="utf-8",
    )
    return path


def new_paper_news(old: list[dict], new: list[dict], today: dt.date, since: dt.date | None = None) -> list[dict]:
    """Journal articles that are new since the last run (or since `since`) and recent."""
    old_dois = {p["doi"] for p in old}
    cutoff = today - dt.timedelta(days=NEWS_WINDOW_DAYS)
    picked = []
    for p in new:
        if p["type"] != "journal" or not p.get("date"):
            continue
        published = dt.date.fromisoformat(p["date"])
        if since is not None:
            if published >= since:
                picked.append(p)
        elif old and p["doi"] not in old_dois and published >= cutoff:
            picked.append(p)
    return picked


# --------------------------------------------------------------------------- main

def load_config() -> dict:
    config = yaml.safe_load(CONFIG_FILE.read_text(encoding="utf-8")) or {}
    pubs = config.get("publications") or {}
    if not pubs.get("orcid"):
        raise SystemExit("No ORCID iDs under publications.orcid in _config.yml")
    return pubs


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--refresh", action="store_true", help="re-fetch metadata for every paper")
    parser.add_argument("--news-since", type=dt.date.fromisoformat,
                        help="write news items for all journal articles published on or after this date")
    args = parser.parse_args(argv)

    settings = load_config()
    orcids = settings["orcid"] if isinstance(settings["orcid"], list) else [settings["orcid"]]
    extra_dois = [normalize_doi(d) for d in settings.get("extra_dois") or []]

    old = json.loads(OUTPUT_FILE.read_text(encoding="utf-8")) if OUTPUT_FILE.exists() else []
    cache = {p["doi"]: p for p in old}
    overrides = {normalize_doi(k): v for k, v in
                 (yaml.safe_load(OVERRIDES_FILE.read_text(encoding="utf-8")) or {}).items()} \
        if OVERRIDES_FILE.exists() else {}

    works: dict[str, dict] = {}
    skipped_without_doi = 0
    for orcid in orcids:
        log(f"Fetching ORCID works for {orcid}")
        for work in orcid_works(orcid):
            if not work["doi"]:
                skipped_without_doi += 1
                continue
            works.setdefault(work["doi"], work)
    for doi in extra_dois:
        works.setdefault(doi, {"doi": doi, "title": "", "venue": "", "date": None, "orcid_type": None})
    log(f"{len(works)} works with a DOI ({skipped_without_doi} without a DOI skipped)")

    records = []
    for i, work in enumerate(works.values(), 1):
        if work["doi"] not in cache or args.refresh:
            log(f"  [{i}/{len(works)}] Crossref {work['doi']}")
            time.sleep(0.2)
        rec = build_record(work, cache.get(work["doi"]), args.refresh)
        if rec:
            records.append(rec)

    # Overrides are applied before saving, because the site reads this file directly.
    # After editing an override's title, venue or date, run once with --refresh.
    stored = finalize(records, overrides)

    new_text = json.dumps(stored, ensure_ascii=False, indent=1) + "\n"
    old_text = OUTPUT_FILE.read_text(encoding="utf-8") if OUTPUT_FILE.exists() else ""
    if new_text != old_text:
        OUTPUT_FILE.write_text(new_text, encoding="utf-8")
        log(f"Wrote {len(stored)} publications to {OUTPUT_FILE.relative_to(ROOT)}")
    else:
        log("Publications unchanged")

    for pub in new_paper_news(old, stored, dt.date.today(), args.news_since):
        path = write_news_item(pub)
        log(f"News item: {path.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
