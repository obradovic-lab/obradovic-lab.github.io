#!/usr/bin/env python3
"""Check that the published site serves every file in full.

    python scripts/check_live_site.py https://example.github.io/site/ site-manifest.txt

The manifest lists the files of the build that was just deployed, one "SIZE PATH" per
line (the workflow writes it). Each file is downloaded from the live site and its size
compared. Files that differ are tried again for a few minutes, because a new deployment
takes a moment to reach every server. Exits with status 1 and a list if any still differ.

This exists because a deployment can report success while some files are served empty.
"""

from __future__ import annotations

import argparse
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

USER_AGENT = "lab-website-deploy-check/1.0"


def read_manifest(text: str) -> dict[str, int]:
    """{"path": size} from "SIZE PATH" lines. Paths may contain spaces."""
    files = {}
    for line in text.splitlines():
        size, _, path = line.strip().partition(" ")
        if path and size.isdigit():
            files[path] = int(size)
    return files


def live_size(base: str, path: str, stamp: str) -> int | None:
    """Size of the file as served now, or None if it cannot be fetched."""
    url = f"{base.rstrip('/')}/{urllib.parse.quote(path)}?check={stamp}"       # the query string avoids cached copies
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Encoding": "identity"})
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return len(response.read())
    except (urllib.error.URLError, TimeoutError, ConnectionError):
        return None


def differing(files: dict[str, int], base: str, stamp: str, fetch=live_size) -> dict[str, int | None]:
    """Files whose live size is not the built size, with the size found (None: not served)."""
    found = {path: fetch(base, path, stamp) for path in files}
    return {path: size for path, size in found.items() if size != files[path]}


def check(files: dict[str, int], base: str, wait: float, pause: float = 15, fetch=live_size, sleep=time.sleep, clock=time.monotonic) -> dict[str, int | None]:
    deadline = clock() + wait
    wrong = differing(files, base, str(int(time.time())), fetch)
    while wrong and clock() < deadline:
        sleep(pause)
        again = differing({path: files[path] for path in wrong}, base, str(int(time.time())), fetch)
        wrong = again
    return wrong


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("base_url")
    parser.add_argument("manifest")
    parser.add_argument("--wait", type=float, default=180, help="seconds to keep retrying files that differ (default 180)")
    args = parser.parse_args(argv)

    with open(args.manifest, encoding="utf-8") as handle:
        files = read_manifest(handle.read())
    if not files:
        print("The manifest lists no files.", file=sys.stderr)
        return 1
    wrong = check(files, args.base_url, args.wait)
    if not wrong:
        print(f"All {len(files)} files are served in full.")
        return 0
    print(f"{len(wrong)} of {len(files)} files are not served as built:", file=sys.stderr)
    for path, size in sorted(wrong.items()):
        print(f"  {path}: built {files[path]} bytes, live {'not served' if size is None else f'{size} bytes'}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
