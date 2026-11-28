"""Tests for scripts/add_figure.py. Run: python -m unittest discover tests"""

import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import add_figure as af  # noqa: E402
import update_figures as uf  # noqa: E402
from test_update_figures import FIGURE_A, FIGURE_B, picture  # noqa: E402

DOI = "10.1000/example.1"


class Licenses(unittest.TestCase):
    def test_names_people_type(self):
        self.assertEqual(af.license_named("CC BY-NC-ND 4.0"), ("CC BY-NC-ND 4.0", "https://creativecommons.org/licenses/by-nc-nd/4.0/"))
        self.assertEqual(af.license_named("cc-by"), ("CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"))
        self.assertEqual(af.license_named("CC BY 3.0")[1], "https://creativecommons.org/licenses/by/3.0/")
        self.assertEqual(af.license_named("CC0")[0], "CC0 1.0")

    def test_anything_else_is_refused(self):
        for name in ("all rights reserved", "CC", "CC BY-XX 4.0", "MIT"):
            with self.assertRaises(ValueError, msg=name):
                af.license_named(name)


class Adding(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        patch = mock.patch.object(uf, "ROOT", self.root)
        patch.start()
        self.addCleanup(patch.stop)
        self.addCleanup(self.tmp.cleanup)
        self.dir = self.root / "assets" / "images" / "papers" / "manual"
        # An automatic, openly licensed figure already on the site.
        auto = self.root / "assets" / "images" / "papers"
        auto.mkdir(parents=True)
        (auto / "auto.jpg").write_bytes(picture((700, 500), FIGURE_A, "JPEG"))
        self.figures = {DOI: {"status": "ok", "image": "/assets/images/papers/auto.jpg", "license": "CC BY-NC 4.0",
                              "license_url": "https://creativecommons.org/licenses/by-nc/4.0/"}}

    def test_sharper_copy_of_the_same_picture_keeps_the_license(self):
        entries = {}
        entry = af.add(DOI, picture((2800, 2000), FIGURE_A), "Figure 1", None, None, None, self.figures, entries, self.dir)
        self.assertEqual((entry["license"], entry["width"], entry["height"]), ("CC BY-NC 4.0", 2400, 1714))
        self.assertEqual(entry["image"], "/assets/images/papers/manual/10-1000-example-1.jpg")
        self.assertTrue((self.dir / "10-1000-example-1.jpg").is_file() and (self.dir / "10-1000-example-1-thumb.jpg").is_file())
        self.assertIs(entries[DOI], entry)

    def test_a_different_picture_does_not_inherit_the_license(self):
        entry = af.add(DOI, picture((2800, 2000), FIGURE_B), "Figure 2", None, "© 2024 The Authors", None, self.figures, {}, self.dir)
        self.assertNotIn("license", entry)
        self.assertEqual((entry["label"], entry["copyright"]), ("Figure 2", "© 2024 The Authors"))

    def test_stated_license_and_credit(self):
        entry = af.add("10.1000/other", picture((900, 600), FIGURE_B), "Image", "CC BY 4.0", None, "Image: A. Person", self.figures, {}, self.dir)
        self.assertEqual((entry["license_url"], entry["credit"]), ("https://creativecommons.org/licenses/by/4.0/", "Image: A. Person"))

    def test_remove_deletes_the_files(self):
        entries = {}
        af.add(DOI, picture((900, 600), FIGURE_A), "Figure 1", None, None, None, {}, entries, self.dir)
        self.assertTrue(af.remove(DOI, entries))
        self.assertEqual((entries, list(self.dir.iterdir())), ({}, []))
        self.assertFalse(af.remove(DOI, entries))

    def test_file_round_trip(self):
        path = self.root / "figures_manual.yml"
        af.dump({}, path)
        self.assertEqual(af.load(path), {})
        entries = {DOI: {"image": "/a.jpg", "label": "Figure 1", "copyright": "© 2024 Jovanović"}}
        af.dump(entries, path)
        self.assertEqual(af.load(path), entries)
        self.assertTrue(path.read_text(encoding="utf-8").startswith("# Figures added by hand"))
        self.assertIn("Jovanović", path.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
