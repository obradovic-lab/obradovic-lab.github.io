"""Tests for scripts/update_figures.py. Run: python -m unittest discover tests"""

import datetime as dt
import io
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import update_figures as uf  # noqa: E402

ARTICLE = b"""<?xml version="1.0"?>
<article xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:ali="http://www.niso.org/schemas/ali/1.0/">
  <front><article-meta>
    <permissions><license xlink:href="https://creativecommons.org/licenses/by-nc-nd/4.0/"><license-p>Open access.</license-p></license></permissions>
    %s
  </article-meta></front>
  <body>
    <fig id="f1"><label>Fig. 1.</label><caption><title>Overview</title></caption><graphic xlink:href="paper_Fig1_HTML"/></fig>
    <fig id="f2"><label>Fig. 2</label><graphic xlink:href="paper_Fig2_HTML"/></fig>
  </body>
</article>"""
GRAPHICAL = b'<abstract abstract-type="graphical"><p><fig><graphic xlink:href="fx1.jpg"/></fig></p></abstract>'


class Licenses(unittest.TestCase):
    def test_reusable_labels(self):
        self.assertEqual(uf.license_from_label("cc by"), ("CC BY", "by"))
        self.assertEqual(uf.license_from_label("CC BY-NC-ND"), ("CC BY-NC-ND", "by-nc-nd"))
        self.assertEqual(uf.license_from_label("cc0")[0], "CC0")

    def test_everything_else_is_refused(self):
        for label in (None, "", "all rights reserved", "publisher specific", "author manuscript"):
            self.assertIsNone(uf.license_from_label(label), label)

    def test_exact_license_read_from_article(self):
        root = uf.parse_article(ARTICLE % b"")
        self.assertEqual(uf.license_from_xml(root), ("CC BY-NC-ND 4.0", "https://creativecommons.org/licenses/by-nc-nd/4.0/"))


class ChooseFigure(unittest.TestCase):
    def test_first_figure_and_label(self):
        figure = uf.choose_figure(uf.parse_article(ARTICLE % b""))
        self.assertEqual(figure, {"href": "paper_Fig1_HTML", "label": "Figure 1"})

    def test_graphical_abstract_preferred(self):
        figure = uf.choose_figure(uf.parse_article(ARTICLE % GRAPHICAL))
        self.assertEqual(figure, {"href": "fx1.jpg", "label": "Graphical abstract"})

    def test_article_without_figures(self):
        self.assertIsNone(uf.choose_figure(uf.parse_article(b"<article><body><p>Text only.</p></body></article>")))

    def test_undefined_entities_do_not_break_parsing(self):
        self.assertIsNotNone(uf.parse_article(b"<article><body><p>5&nbsp;&mu;m &amp; more</p></body></article>"))


class Archive(unittest.TestCase):
    NAMES = ["paper_MOESM1_ESM.pdf", "paper_Fig1_HTML.gif", "paper_Fig1_HTML.jpg", "paper_Fig2_HTML.jpg", "nihms1f1.tif"]

    def test_prefers_jpeg_over_thumbnail_gif(self):
        self.assertEqual(uf.find_in_archive(self.NAMES, "paper_Fig1_HTML"), "paper_Fig1_HTML.jpg")
        self.assertEqual(uf.find_in_archive(self.NAMES, "paper_Fig1_HTML.jpg"), "paper_Fig1_HTML.jpg")

    def test_falls_back_to_other_formats_and_ignores_non_images(self):
        self.assertEqual(uf.find_in_archive(self.NAMES, "nihms1f1"), "nihms1f1.tif")
        self.assertIsNone(uf.find_in_archive(self.NAMES, "paper_MOESM1_ESM"))
        self.assertIsNone(uf.find_in_archive(self.NAMES, "missing"))


class Images(unittest.TestCase):
    def test_saved_whole_never_cropped(self):
        from PIL import Image
        source = Image.new("RGBA", (3200, 1000), (10, 20, 30, 0))
        data = io.BytesIO(); source.save(data, "PNG")
        with tempfile.TemporaryDirectory() as tmp:
            info = uf.save_images(data.getvalue(), "a-paper", Path(tmp))
            self.assertEqual((info["width"], info["height"]), (1600, 500))                 # same 3.2:1 shape
            self.assertEqual((info["thumb_width"], info["thumb_height"]), (480, 150))
            self.assertEqual(info["image"], "/assets/images/papers/a-paper.jpg")
            full = Image.open(Path(tmp) / "a-paper.jpg")
            self.assertEqual(full.mode, "RGB")
            self.assertEqual(full.getpixel((5, 5)), (255, 255, 255))                       # transparency becomes white


class Bookkeeping(unittest.TestCase):
    def test_slug(self):
        self.assertEqual(uf.slug_for("10.1016/j.cell.2021.04.038"), "10-1016-j-cell-2021-04-038")

    def test_when_a_paper_is_looked_at_again(self):
        today = dt.date(2026, 11, 28)
        self.assertTrue(uf.needs_check(None, today, False))
        recent = {"status": "none", "reason": "x", "checked": "2026-11-20"}
        old = {"status": "none", "reason": "x", "checked": "2026-09-01"}
        self.assertFalse(uf.needs_check(recent, today, False))
        self.assertTrue(uf.needs_check(recent, today, True))
        self.assertTrue(uf.needs_check(old, today, False))
        self.assertTrue(uf.needs_check({"status": "ok", "image": "/assets/images/papers/not-there.jpg"}, today, False))


if __name__ == "__main__":
    unittest.main()
