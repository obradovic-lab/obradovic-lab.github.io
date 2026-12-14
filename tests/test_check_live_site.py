"""Tests for scripts/check_live_site.py. Run: python -m unittest discover tests"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import check_live_site as cls  # noqa: E402

FILES = {"index.html": 8046, "assets/js/experience.js": 86371, "assets/images/a b.jpg": 10}


class Manifest(unittest.TestCase):
    def test_sizes_and_paths(self):
        text = "8046 index.html\n86371 assets/js/experience.js\n10 assets/images/a b.jpg\n\nnot a line\n"
        self.assertEqual(cls.read_manifest(text), FILES)


class Checking(unittest.TestCase):
    def run_check(self, answers, wait=60):
        """`answers` maps a path to the sizes the live site returns on successive tries."""
        calls = {path: 0 for path in FILES}
        now = [0.0]

        def fetch(base, path, stamp):
            sizes = answers.get(path, [FILES[path]])
            size = sizes[min(calls[path], len(sizes) - 1)]
            calls[path] += 1
            return size

        def sleep(seconds):
            now[0] += seconds

        wrong = cls.check(FILES, "https://example.org/site/", wait, pause=15, fetch=fetch, sleep=sleep, clock=lambda: now[0])
        return wrong, calls

    def test_everything_served_in_full(self):
        wrong, calls = self.run_check({})
        self.assertEqual(wrong, {})
        self.assertEqual(set(calls.values()), {1})                       # one request per file, no waiting

    def test_empty_files_are_reported(self):
        wrong, _ = self.run_check({"index.html": [0], "assets/js/experience.js": [None]})
        self.assertEqual(wrong, {"index.html": 0, "assets/js/experience.js": None})

    def test_a_file_that_arrives_late_passes_and_only_it_is_retried(self):
        wrong, calls = self.run_check({"index.html": [0, 0, 8046]})
        self.assertEqual(wrong, {})
        self.assertEqual(calls, {"index.html": 3, "assets/js/experience.js": 1, "assets/images/a b.jpg": 1})

    def test_gives_up_after_the_wait(self):
        wrong, calls = self.run_check({"index.html": [0]}, wait=45)
        self.assertEqual(wrong, {"index.html": 0})
        self.assertEqual(calls["index.html"], 4)                         # at 0, 15, 30 and 45 seconds

    def test_address_is_quoted_and_not_cached(self):
        seen = []

        class Response:
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self): return b"0123456789"

        def opener(request, timeout):
            seen.append(request.full_url)
            return Response()

        original = cls.urllib.request.urlopen
        cls.urllib.request.urlopen = opener
        try:
            self.assertEqual(cls.live_size("https://example.org/site/", "assets/images/a b.jpg", "123"), 10)
        finally:
            cls.urllib.request.urlopen = original
        self.assertEqual(seen, ["https://example.org/site/assets/images/a%20b.jpg?check=123"])


if __name__ == "__main__":
    unittest.main()
