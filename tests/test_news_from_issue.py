"""Tests for scripts/news_from_issue.py. Run: python -m unittest discover tests"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import news_from_issue as nfi  # noqa: E402

FORM = """### Date

2026-11-20

### News

Luka presented our <b>work</b> at the   Columbia Data Science Day.

### Link (optional)

_No response_
"""


class NewsFromIssue(unittest.TestCase):
    def test_parse_and_build(self):
        fields = nfi.parse_form(FORM)
        self.assertEqual(fields["date"], "2026-11-20")
        self.assertEqual(fields["link (optional)"], "")
        name, text = nfi.build_news(fields, "12")
        self.assertEqual(name, "2026-11-20-luka-presented-our-work-at-the-columbia-data.md")
        self.assertIn("date: 2026-11-20\n", text)
        self.assertIn("source: issue-12\n", text)
        self.assertIn("render_with_liquid: false", text)
        self.assertTrue(text.endswith("Luka presented our work at the Columbia Data Science Day.\n"))

    def test_link_appended(self):
        fields = nfi.parse_form(FORM.replace("_No response_", "https://example.org/talk"))
        _, text = nfi.build_news(fields, "3")
        self.assertIn("[Read more](https://example.org/talk)", text)

    def test_bad_input_rejected(self):
        with self.assertRaisesRegex(ValueError, "YYYY-MM-DD"):
            nfi.build_news(nfi.parse_form(FORM.replace("2026-11-20", "Nov 20")), "1")
        with self.assertRaisesRegex(ValueError, "https://"):
            nfi.build_news(nfi.parse_form(FORM.replace("_No response_", "javascript:alert(1)")), "1")
        with self.assertRaisesRegex(ValueError, "empty"):
            nfi.build_news({"date": "2026-01-01", "news": ""}, "1")

    def test_windows_line_endings(self):
        fields = nfi.parse_form(FORM.replace("\n", "\r\n"))
        self.assertEqual(fields["date"], "2026-11-20")


if __name__ == "__main__":
    unittest.main()
