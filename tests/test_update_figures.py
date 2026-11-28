"""Tests for scripts/update_figures.py. Run: python -m unittest discover tests"""

import datetime as dt
import io
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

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

    def test_license_urls(self):
        self.assertEqual(uf.license_from_url("http://creativecommons.org/licenses/by-nc/4.0/"),
                         ("CC BY-NC 4.0", "https://creativecommons.org/licenses/by-nc/4.0/"))
        self.assertEqual(uf.license_from_url("https://creativecommons.org/publicdomain/zero/1.0/")[0], "CC0 1.0")
        for url in (None, "", "https://www.elsevier.com/open-access/userlicense/1.0/", "https://www.springernature.com/gp/researchers/text-and-data-mining"):
            self.assertIsNone(uf.license_from_url(url), url)


def crossref(*licenses, copyright_line=None, pii=None):
    """A Crossref record with (version, url, start date) licenses."""
    work = {"license": [{"content-version": v, "URL": u, "start": {"date-parts": [list(d)]}} for v, u, d in licenses]}
    if copyright_line:
        work["assertion"] = [{"name": "copyright", "value": copyright_line}]
    if pii:
        work["alternative-id"] = [pii]
    return work


CC = "http://creativecommons.org/licenses/by-nc-nd/4.0/"
TODAY = dt.date(2026, 11, 28)


class CrossrefLicense(unittest.TestCase):
    def test_license_on_the_published_version(self):
        work = crossref(("tdm", "https://www.elsevier.com/tdm/userlicense/1.0/", (2023, 11, 1)), ("vor", CC, (2023, 11, 8)))
        self.assertEqual(uf.license_from_crossref(work, TODAY), ("CC BY-NC-ND 4.0", "https://creativecommons.org/licenses/by-nc-nd/4.0/"))

    def test_other_versions_and_other_licenses_do_not_count(self):
        self.assertIsNone(uf.license_from_crossref(crossref(("tdm", CC, (2020, 1, 1))), TODAY))
        self.assertIsNone(uf.license_from_crossref(crossref(("am", CC, (2020, 1, 1))), TODAY))
        self.assertIsNone(uf.license_from_crossref(crossref(("vor", "http://www.elsevier.com/open-access/userlicense/1.0/", (2020, 1, 1))), TODAY))
        self.assertIsNone(uf.license_from_crossref({}, TODAY))

    def test_license_that_starts_later_does_not_count_yet(self):
        work = crossref(("vor", CC, (2027, 6, 1)))
        self.assertIsNone(uf.license_from_crossref(work, TODAY))
        self.assertIsNotNone(uf.license_from_crossref(work, dt.date(2027, 6, 1)))

    def test_all_rights_reserved_is_noticed(self):
        self.assertTrue(uf.rights_reserved(crossref(copyright_line="Copyright © 2020 A Society. Published by Elsevier Inc. All rights reserved.")))
        self.assertFalse(uf.rights_reserved(crossref(copyright_line="© 2023 The Authors. Published by Elsevier Inc.")))
        self.assertFalse(uf.rights_reserved({}))


class PublisherOriginals(unittest.TestCase):
    def test_springer_file_name_from_doi(self):
        self.assertEqual(uf.springer_stem("10.1038/s41598-024-51889-9"), "41598_2024_51889_Fig1_HTML")
        self.assertEqual(uf.springer_stem("10.1038/s41588-026-02550-w"), "41588_2026_2550_Fig1_HTML")
        self.assertEqual(uf.springer_stem("10.1186/s40425-019-0758-y"), "40425_2019_758_Fig1_HTML")
        self.assertEqual(uf.springer_stem("10.1007/s00125-999-0001-2"), "00125_1999_1_Fig1_HTML")
        for doi in ("10.1016/j.cell.2021.04.038", "10.1038/nature12345", "10.1073/pnas.2322203121"):
            self.assertIsNone(uf.springer_stem(doi), doi)

    def test_elsevier_identifier(self):
        self.assertEqual(uf.elsevier_pii({"alternative-id": ["S235239642400063X"]}), "S235239642400063X")
        self.assertIsNone(uf.elsevier_pii({"alternative-id": ["10.1136/jitc-2020-001649"]}))
        self.assertIsNone(uf.elsevier_pii({}))

    def test_same_file_is_asked_for_when_the_open_copy_uses_the_publishers_name(self):
        urls = uf.original_candidates("10.1038/s41598-024-51889-9", {}, "41598_2024_51889_Fig1_HTML.jpg")
        self.assertEqual(urls[0], ("https://media.springernature.com/full/springer-static/image/art%3A10.1038%2Fs41598-024-51889-9/MediaObjects/41598_2024_51889_Fig1_HTML.png", None))
        self.assertEqual(len(urls), 2)
        urls = uf.original_candidates("10.1016/j.xcrm.2026.102638", {"alternative-id": ["S2666379126000558"]}, "fx1.jpg")
        self.assertEqual(urls[0], ("https://ars.els-cdn.com/content/image/1-s2.0-S2666379126000558-fx1_lrg.jpg", None))

    def test_figure_one_is_asked_for_otherwise(self):
        urls = uf.original_candidates("10.1016/j.eururo.2022.09.004", {"alternative-id": ["S0302283822026331"]}, "EMS158090-f0001.jpg")
        self.assertEqual(urls[0], ("https://ars.els-cdn.com/content/image/1-s2.0-S0302283822026331-gr1_lrg.jpg", "Figure 1"))
        urls = uf.original_candidates("10.1038/s41588-026-02550-w", {}, None)
        self.assertTrue(urls[0][0].endswith("/41588_2026_2550_Fig1_HTML.png"))
        self.assertEqual(urls[0][1], "Figure 1")

    def test_cell_press_graphical_abstract_is_tried_first(self):
        work = {"alternative-id": ["S0092867421005730"], "container-title": ["Cell"]}
        urls = uf.original_candidates("10.1016/j.cell.2021.04.038", work, None)
        self.assertEqual(urls[0], ("https://ars.els-cdn.com/content/image/1-s2.0-S0092867421005730-fx1_lrg.jpg", "Graphical abstract"))
        self.assertIn(("https://ars.els-cdn.com/content/image/1-s2.0-S0092867421005730-gr1_lrg.jpg", "Figure 1"), urls)
        other = {"alternative-id": ["S2665963821000580"], "container-title": ["Software Impacts"]}
        self.assertEqual(uf.original_candidates("10.1016/j.simpa.2021.100142", other, None)[0][1], "Figure 1")

    def test_an_fx1_that_is_not_square_is_not_a_graphical_abstract(self):
        wide, square = picture((900, 300), FIGURE_A), picture((996, 996), FIGURE_A)
        work = {"alternative-id": ["S0092867421005730"], "container-title": ["Cell"]}
        with mock.patch.object(uf, "fetch", side_effect=lambda url, **kw: wide if "fx1" in url else square):
            self.assertEqual(uf.fetch_original("10.1016/j.cell.2021.04.038", work, None)["label"], "Figure 1")
        with mock.patch.object(uf, "fetch", return_value=square):
            self.assertEqual(uf.fetch_original("10.1016/j.cell.2021.04.038", work, None)["label"], "Graphical abstract")

    def test_jci(self):
        urls = uf.original_candidates("10.1172/jci124358", {}, None)
        self.assertEqual(urls, [("https://dm5migu4zj3pb.cloudfront.net/manuscripts/124000/124358/large/JCI124358.ga.jpg", "Graphical abstract"),
                                ("https://dm5migu4zj3pb.cloudfront.net/manuscripts/124000/124358/large/JCI124358.f1.jpg", "Figure 1")])
        urls = uf.original_candidates("10.1172/jci.insight.121256", {}, None)
        self.assertEqual(urls[1], ("https://df6sxcketz7bb.cloudfront.net/manuscripts/121000/121256/large/jci.insight.121256.f1.jpg", "Figure 1"))

    def test_a_refused_request_moves_on_to_the_next_address(self):
        import urllib.error
        good = picture((800, 600), FIGURE_A)

        def answer(url, **kw):
            if ".ga." in url:
                raise urllib.error.HTTPError(url, 403, "Forbidden", None, None)
            return good

        with mock.patch.object(uf, "fetch", side_effect=answer):
            self.assertEqual(uf.fetch_original("10.1172/jci124358", {}, None), {"data": good, "label": "Figure 1"})

    def test_copyright_line(self):
        line = lambda value: uf.copyright_line({"assertion": [{"name": "copyright", "value": value}]})
        self.assertEqual(line("© 2021 Elsevier Inc."), "© 2021 Elsevier Inc.")
        self.assertEqual(line("© 2023 The Authors. Published by Elsevier Inc."), "© 2023 The Authors")
        self.assertEqual(line("Copyright © 2021 A Society & Another Society. Published by Elsevier Inc. All rights reserved."), "© 2021 A Society & Another Society")
        self.assertIsNone(uf.copyright_line({}))

    def test_publishers_without_a_known_address(self):
        self.assertEqual(uf.original_candidates("10.1084/jem.20230930", {"alternative-id": ["10.1084/jem.20230930"]}, "JEM_20230930_Fig1.jpg"), [])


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


def picture(size, boxes, fmt="PNG"):
    """A white image with dark boxes at (left, top, right, bottom) fractions: a stand-in for a figure."""
    from PIL import Image, ImageDraw
    image = Image.new("RGB", size, (255, 255, 255))
    draw = ImageDraw.Draw(image)
    for left, top, right, bottom in boxes:
        draw.rectangle([left * size[0], top * size[1], right * size[0], bottom * size[1]], fill=(40, 60, 90))
    data = io.BytesIO(); image.save(data, fmt)
    return data.getvalue()


FIGURE_A = [(0.05, 0.05, 0.45, 0.4), (0.55, 0.1, 0.9, 0.3), (0.1, 0.6, 0.8, 0.9)]
FIGURE_B = [(0.5, 0.05, 0.95, 0.55), (0.05, 0.5, 0.3, 0.95), (0.4, 0.7, 0.6, 0.8)]


class SamePicture(unittest.TestCase):
    def test_one_figure_at_two_sizes(self):
        self.assertTrue(uf.same_picture(picture((700, 500), FIGURE_A, "JPEG"), picture((2800, 2000), FIGURE_A)))

    def test_different_figures_of_the_same_shape(self):
        self.assertFalse(uf.same_picture(picture((700, 500), FIGURE_A), picture((2800, 2000), FIGURE_B)))

    def test_same_content_in_a_different_shape(self):
        self.assertFalse(uf.same_picture(picture((700, 500), FIGURE_A), picture((2800, 2400), FIGURE_A)))

    def test_blank_images(self):
        self.assertTrue(uf.same_picture(picture((100, 100), []), picture((400, 400), [])))


class Images(unittest.TestCase):
    def test_saved_whole_never_cropped(self):
        from PIL import Image
        source = Image.new("RGBA", (4800, 1500), (10, 20, 30, 0))
        data = io.BytesIO(); source.save(data, "PNG")
        with tempfile.TemporaryDirectory() as tmp:
            info = uf.save_images(data.getvalue(), "a-paper", Path(tmp))
            self.assertEqual((info["width"], info["height"]), (2400, 750))                 # same 3.2:1 shape
            self.assertEqual((info["thumb_width"], info["thumb_height"]), (480, 150))
            self.assertEqual(info["image"], "/assets/images/papers/a-paper.jpg")
            full = Image.open(Path(tmp) / "a-paper.jpg")
            self.assertEqual(full.mode, "RGB")
            self.assertEqual(full.getpixel((5, 5)), (255, 255, 255))                       # transparency becomes white

    def test_small_figures_are_not_enlarged(self):
        with tempfile.TemporaryDirectory() as tmp:
            info = uf.save_images(picture((700, 500), FIGURE_A), "small", Path(tmp))
            self.assertEqual((info["width"], info["height"]), (700, 500))

    def test_files_that_are_not_images(self):
        self.assertIsNone(uf.image_size(b"<html>Just a moment...</html>"))
        self.assertEqual(uf.image_size(picture((30, 20), [])), (30, 20))


class Decision(unittest.TestCase):
    """Which copy of the figure is used, and under which license."""

    SMALL = picture((700, 500), FIGURE_A, "JPEG")
    LARGE = picture((2800, 2000), FIGURE_A)
    OTHER = picture((2800, 2000), FIGURE_B)
    OPEN_COPY = {"href": "gr1.jpg", "label": "Graphical abstract", "license": ("CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"),
                 "source": "https://europepmc.org/article/PMC/PMC1"}

    def decide(self, open_copy, work, original, confirmed=frozenset(), all_papers=False):
        found = ({**self.OPEN_COPY, "data": open_copy}, "") if open_copy else (None, "no open-access copy")
        self.saved = None

        def save(data, slug):
            self.saved = data
            return {"image": "x.jpg", "thumb": "x-thumb.jpg", "width": 1, "height": 1, "thumb_width": 1, "thumb_height": 1}

        with mock.patch.object(uf, "from_europe_pmc", return_value=found), mock.patch.object(uf, "crossref_work", return_value=work), \
             mock.patch.object(uf, "fetch_original", return_value=original) as self.asked, mock.patch.object(uf, "save_images", side_effect=save):
            return uf.figure_for("10.1016/j.x.2024.01.001", TODAY, confirmed, all_papers)

    def test_larger_copy_of_the_same_figure_replaces_the_small_one(self):
        entry = self.decide(self.SMALL, {}, {"data": self.LARGE, "label": None})
        self.assertEqual(self.saved, self.LARGE)
        self.assertEqual((entry["label"], entry["license"], entry["source"]), ("Graphical abstract", "CC BY 4.0", "https://europepmc.org/article/PMC/PMC1"))

    def test_a_different_picture_is_not_used_on_the_open_copys_license(self):
        entry = self.decide(self.SMALL, {}, {"data": self.OTHER, "label": "Figure 1"})
        self.assertEqual(self.saved, self.SMALL)
        self.assertEqual(entry["label"], "Graphical abstract")

    def test_publishers_figure_is_used_when_the_published_version_is_openly_licensed(self):
        entry = self.decide(self.SMALL, crossref(("vor", CC, (2024, 1, 1))), {"data": self.OTHER, "label": "Figure 1"})
        self.assertEqual(self.saved, self.OTHER)
        self.assertEqual((entry["label"], entry["license"], entry["source"]), ("Figure 1", "CC BY-NC-ND 4.0", "https://doi.org/10.1016/j.x.2024.01.001"))

    def test_open_license_without_a_copy_in_europe_pmc(self):
        entry = self.decide(None, crossref(("vor", CC, (2024, 1, 1))), {"data": self.LARGE, "label": "Figure 1"})
        self.assertEqual((entry["status"], entry["label"], entry["license_url"]), ("ok", "Figure 1", "https://creativecommons.org/licenses/by-nc-nd/4.0/"))

    def test_no_open_license_means_no_figure_and_no_request_to_the_publisher(self):
        entry = self.decide(None, crossref(("vor", "http://www.elsevier.com/open-access/userlicense/1.0/", (2022, 1, 1))), {"data": self.LARGE, "label": "Figure 1"})
        self.assertEqual((entry["status"], entry["reason"]), ("none", "no open license"))
        self.asked.assert_not_called()
        self.assertIsNone(self.saved)

    def test_contradictory_record_waits_for_a_person(self):
        work = crossref(("vor", CC, (2022, 11, 9)), copyright_line="Copyright © 2021 A Society. All rights reserved.")
        entry = self.decide(None, work, {"data": self.LARGE, "label": "Figure 1"})
        self.assertEqual(entry["status"], "none")
        self.assertIn("license unclear", entry["reason"])
        self.asked.assert_not_called()
        entry = self.decide(None, work, {"data": self.LARGE, "label": "Figure 1"}, confirmed=frozenset({"10.1016/j.x.2024.01.001"}))
        self.assertEqual(entry["status"], "ok")

    def test_lab_permission_covers_papers_without_an_open_license(self):
        work = crossref(("vor", "http://www.elsevier.com/open-access/userlicense/1.0/", (2022, 1, 1)), copyright_line="© 2021 Elsevier Inc.")
        entry = self.decide(None, work, {"data": self.LARGE, "label": "Graphical abstract"}, all_papers=True)
        self.assertEqual((entry["status"], entry["label"], entry["license"], entry["license_url"]), ("ok", "Graphical abstract", None, None))
        self.assertEqual((entry["copyright"], entry["source"]), ("© 2021 Elsevier Inc.", "https://doi.org/10.1016/j.x.2024.01.001"))

    def test_lab_permission_does_not_invent_a_license_for_an_unclear_record(self):
        work = crossref(("vor", CC, (2022, 11, 9)), copyright_line="Copyright © 2021 A Society. All rights reserved.")
        entry = self.decide(None, work, {"data": self.LARGE, "label": "Figure 1"}, all_papers=True)
        self.assertEqual((entry["status"], entry["license"]), ("ok", None))

    def test_lab_permission_with_nothing_to_fetch(self):
        entry = self.decide(None, {}, None, all_papers=True)
        self.assertEqual((entry["status"], entry["reason"]), ("none", "no open license; no figure file this script can fetch"))

    def test_open_license_but_nothing_to_fetch(self):
        entry = self.decide(None, crossref(("vor", CC, (2024, 1, 1))), None)
        self.assertEqual(entry["status"], "none")
        self.assertIn("open license (CC BY-NC-ND 4.0)", entry["reason"])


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
        self.assertTrue(uf.needs_check(recent, today, False, refresh=True))


if __name__ == "__main__":
    unittest.main()
