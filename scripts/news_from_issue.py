#!/usr/bin/env python3
"""Turn a "News item" GitHub issue (from .github/ISSUE_TEMPLATE/news.yml) into a file in _news/.

The workflow passes the issue through environment variables:
    ISSUE_BODY    the issue text written by the form
    ISSUE_NUMBER  the issue number (recorded in the news file)

Prints the path of the new file. Exits with an error message if the form was
filled in incorrectly; the workflow then posts that message on the issue.
"""

from __future__ import annotations

import datetime as dt
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NEWS_DIR = ROOT / "_news"

sys.path.insert(0, str(Path(__file__).resolve().parent))
from update_publications import slugify  # noqa: E402

NO_RESPONSE = "_No response_"


def parse_form(body: str) -> dict[str, str]:
    """Issue forms render as '### Label' headings, each followed by the answer."""
    fields: dict[str, str] = {}
    for block in re.split(r"^###\s+", body.replace("\r\n", "\n"), flags=re.M)[1:]:
        label, _, value = block.partition("\n")
        value = value.strip()
        fields[label.strip().lower()] = "" if value == NO_RESPONSE else value
    return fields


def build_news(fields: dict[str, str], issue_number: str) -> tuple[str, str]:
    """Return (filename, file contents). Raises ValueError with a readable message."""
    raw_date = fields.get("date", "")
    try:
        date = dt.date.fromisoformat(raw_date)
    except ValueError:
        raise ValueError(f"The date \"{raw_date}\" is not in the form YYYY-MM-DD, for example 2026-11-20.")

    text = " ".join(fields.get("news", "").split())
    if not text:
        raise ValueError("The news text is empty.")
    if len(text) > 600:
        raise ValueError("The news text is longer than 600 characters. Please keep it to one or two sentences.")
    # Plain text and Markdown links only: drop any HTML tags.
    text = re.sub(r"<[^>]*>", "", text)

    link = fields.get("link (optional)", "").strip()
    if link:
        if not re.match(r"^https?://\S+$", link):
            raise ValueError(f"The link \"{link}\" should start with https:// and contain no spaces.")
        text = f"{text} [Read more]({link})"

    filename = f"{date.isoformat()}-{slugify(text, 50)}.md"
    contents = (
        "---\n"
        f"date: {date.isoformat()}\n"
        f"source: issue-{issue_number}\n"
        "render_with_liquid: false\n"
        "---\n"
        f"{text}\n"
    )
    return filename, contents


def main() -> int:
    fields = parse_form(os.environ.get("ISSUE_BODY", ""))
    try:
        filename, contents = build_news(fields, os.environ.get("ISSUE_NUMBER", "?"))
    except ValueError as err:
        print(str(err), file=sys.stderr)
        return 1
    NEWS_DIR.mkdir(exist_ok=True)
    path = NEWS_DIR / filename
    path.write_text(contents, encoding="utf-8")
    print(path.relative_to(ROOT))
    return 0


if __name__ == "__main__":
    sys.exit(main())
