"""Tests for scripts/update_publications.py. Run: python -m unittest discover tests"""

import datetime as dt
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import update_publications as up  # noqa: E402


def rec(doi, title, date="2024-01-01", ctype="journal-article", **extra):
    base = {"doi": doi, "title": title, "authors": [], "venue": "V", "date": date,
            "crossref_type": ctype, "orcid_type": None, "preprint_of": []}
    base.update(extra)
    return base


class Classify(unittest.TestCase):
    def test_preprint_servers(self):
        self.assertEqual(up.classify("10.1101/2022.05.06.490968", "X", "posted-content", None), "preprint")
        self.assertEqual(up.classify("10.64898/2026.03.04.26347529", "X", None, None), "preprint")

    def test_meeting_abstracts(self):
        for doi in ["10.1158/1538-7445.am2026-ct017", "10.1158/1538-7445.am2024-1127",
                    "10.1182/blood-2025-3558", "10.1158/1557-3265.targetedtherap-b028",
                    "10.1200/jco.2024.42.16_suppl.2500"]:
            self.assertEqual(up.classify(doi, "Some title", "journal-article", None), "abstract", doi)

    def test_abstract_by_title(self):
        self.assertEqual(up.classify("10.1/x", "Abstract 123: Findings", "journal-article", None), "abstract")

    def test_journal_articles(self):
        for doi in ["10.1016/j.cell.2021.04.038", "10.1158/1078-0432.ccr-24-0060",
                    "10.1158/2159-8290.cd-22-0882", "10.1038/s41588-026-02550-w"]:
            self.assertEqual(up.classify(doi, "A study", "journal-article", "preprint"), "journal", doi)


class Supplements(unittest.TestCase):
    def test_supplement_detection(self):
        self.assertTrue(up.is_supplement({"type": "posted-content", "subtype": "other", "title": ["Data from X"]}))
        self.assertTrue(up.is_supplement({"type": "journal-article", "title": ["Supplementary Figure S1 from X"]}))
        self.assertTrue(up.is_supplement({"type": "journal-article", "title": ["X"],
                                          "relation": {"is-supplement-to": [{"id": "10.1/a"}]}}))
        self.assertFalse(up.is_supplement({"type": "posted-content", "subtype": "preprint", "title": ["X"]}))
        self.assertFalse(up.is_supplement({"type": "journal-article", "title": ["Data-driven design"]}))


class Finalize(unittest.TestCase):
    def test_preprint_dropped_when_published_same_title(self):
        out = up.finalize([
            rec("10.1101/1", "Systematic Elucidation of Treg Regulators", ctype="posted-content"),
            rec("10.1016/2", "Systematic elucidation of Treg regulators"),
        ], {})
        self.assertEqual([r["doi"] for r in out], ["10.1016/2"])

    def test_preprint_dropped_when_linked(self):
        out = up.finalize([
            rec("10.1101/1", "Old title", ctype="posted-content", preprint_of=["10.1016/2"]),
            rec("10.1016/2", "New title"),
        ], {})
        self.assertEqual([r["doi"] for r in out], ["10.1016/2"])

    def test_unrelated_preprint_kept(self):
        out = up.finalize([rec("10.1101/1", "Something new", ctype="posted-content")], {})
        self.assertEqual(out[0]["type"], "preprint")

    def test_overrides_and_corrections(self):
        out = up.finalize([
            rec("10.1/a", "Hidden paper"),
            rec("10.1/b", "Correction: earlier paper"),
            rec("10.1/c", "Retyped paper"),
        ], {"10.1/a": {"hide": True}, "10.1/c": {"type": "abstract"}})
        self.assertEqual([(r["doi"], r["type"]) for r in out], [("10.1/c", "abstract")])

    def test_sorted_newest_first_with_year_and_url(self):
        out = up.finalize([rec("10.1/a", "A", "2020-05-01"), rec("10.1/b", "B", "2023-02-01")], {})
        self.assertEqual([r["doi"] for r in out], ["10.1/b", "10.1/a"])
        self.assertEqual(out[0]["year"], 2023)
        self.assertEqual(out[0]["url"], "https://doi.org/10.1/b")


class Helpers(unittest.TestCase):
    def test_normalize_doi(self):
        self.assertEqual(up.normalize_doi("https://doi.org/10.1016/J.CELL.2021.04.038"), "10.1016/j.cell.2021.04.038")
        self.assertEqual(up.normalize_doi("doi:10.1/ABC "), "10.1/abc")

    def test_clean_text(self):
        self.assertEqual(up.clean_text("IL-1<i>β</i>  and &amp; PD-1"), "IL-1β and & PD-1")

    def test_dates(self):
        self.assertEqual(up.date_from_parts([[2026, 3]]), "2026-03-01")
        self.assertEqual(up.date_from_crossref({"published-online": {"date-parts": [[2024, 9, 13]]},
                                                "published-print": {"date-parts": [[2024, 11, 15]]}}),
                         "2024-09-13")


class News(unittest.TestCase):
    def setUp(self):
        self.today = dt.date(2026, 11, 1)
        self.pub = {"doi": "10.1/new", "type": "journal", "date": "2026-10-01",
                    "title": "A [bracketed] finding", "venue": "Cell", "url": "https://doi.org/10.1/new"}

    def test_new_recent_journal_article_gets_news(self):
        old = [{"doi": "10.1/old"}]
        self.assertEqual(up.new_paper_news(old, [self.pub], self.today), [self.pub])

    def test_first_run_posts_nothing(self):
        self.assertEqual(up.new_paper_news([], [self.pub], self.today), [])

    def test_old_or_non_journal_papers_skipped(self):
        old = [{"doi": "10.1/old"}]
        stale = dict(self.pub, date="2025-01-01")
        preprint = dict(self.pub, type="preprint")
        self.assertEqual(up.new_paper_news(old, [stale, preprint], self.today), [])

    def test_news_file_contents(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = up.write_news_item(self.pub, Path(tmp))
            text = path.read_text()
            self.assertTrue(path.name.startswith("2026-10-01-paper-a-bracketed-finding"))
            self.assertIn("render_with_liquid: false", text)
            self.assertIn("New paper in *Cell*: [A \\[bracketed\\] finding](https://doi.org/10.1/new)", text)
            # Writing again does not create a duplicate.
            self.assertEqual(up.write_news_item(self.pub, Path(tmp)), path)
            self.assertEqual(len(list(Path(tmp).iterdir())), 1)


if __name__ == "__main__":
    unittest.main()
