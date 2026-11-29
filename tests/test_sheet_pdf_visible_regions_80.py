"""Verify PDF page geometry with synthetic sheets, without invoking OCR."""

import io
import json
import math
import unittest
from pathlib import Path

import pypdfium2
from PIL import ImageChops, ImageStat
from pypdf import PdfReader, PdfWriter

FIXTURES = Path(__file__).resolve().parents[1] / "docs/design/fixtures/sheet-visual"
MANIFEST = json.loads((FIXTURES / "manifest.json").read_text(encoding="utf-8"))
SINGLE_CLASS = next(case for case in MANIFEST["cases"] if case["id"] == "single-class")
PNG = next(asset for asset in SINGLE_CLASS["assets"] if asset["kind"] == "png")
SCALE = 200 / 72
MARGIN_PT = 18
MARGIN_PX = 50
HP_FIELDS = ("hp.max", "hp.current", "hp.temp")


def transformed_pdf(filename, rotation, *, margin=False, only_labels=False):
    reader = PdfReader(FIXTURES / filename)
    writer = PdfWriter()
    page = writer.add_page(reader.pages[0])
    if margin:
        page.cropbox.lower_left = (MARGIN_PT, MARGIN_PT)
        page.cropbox.upper_right = (
            float(page.mediabox.right) - MARGIN_PT,
            float(page.mediabox.top) - MARGIN_PT,
        )
    if only_labels:
        page.cropbox.right = 250
    if rotation:
        page.rotate(rotation)
    stream = io.BytesIO()
    writer.write(stream)
    return stream.getvalue()


def render(source, *, correction=0):
    with pypdfium2.PdfDocument(source) as document:
        page = document[0]
        bitmap = page.render(scale=SCALE, rotation=correction)
        try:
            return bitmap.to_pil().convert("RGB")
        finally:
            bitmap.close()


def field_box(field, raster_size):
    x, y, width, height = next(region["box"] for region in SINGLE_CLASS["regions"]
                               if region["field"] == field)
    horizontal = raster_size[0] / PNG["width"]
    vertical = raster_size[1] / PNG["height"]
    return (
        math.floor(x * horizontal),
        math.floor(y * vertical),
        math.ceil((x + width) * horizontal),
        math.ceil((y + height) * vertical),
    )


class PdfVisibleRegions(unittest.TestCase):
    def test_cropbox_and_metadata_rotation_apply_before_source_coordinates(self):
        for filename in ("single-class-text.pdf", "single-class-scan.pdf"):
            original = render((FIXTURES / filename).read_bytes())
            expected = original.crop((MARGIN_PX, MARGIN_PX,
                                      original.width - MARGIN_PX, original.height - MARGIN_PX))
            for rotation in (90, 180, 270):
                with self.subTest(file=filename, rotation=rotation):
                    pdf = transformed_pdf(filename, rotation, margin=True)
                    shown = render(pdf)
                    self.assertEqual(shown.size, expected.size[::-1] if rotation in (90, 270) else expected.size)
                    corrected = render(pdf, correction=(-rotation) % 360)
                    self.assertEqual(corrected.size, expected.size)
                    for field in HP_FIELDS:
                        left, top, right, bottom = field_box(field, original.size)
                        box = (left - MARGIN_PX, top - MARGIN_PX, right - MARGIN_PX, bottom - MARGIN_PX)
                        reference = expected.crop(box).convert("L")
                        self.assertLess(reference.getextrema()[0], 64, field)
                        correctly_mapped = corrected.crop(box).convert("L")
                        stale = corrected.crop((left, top, right, bottom)).convert("L")
                        # Rendering again with a new crop can change antialiasing at glyph edges.
                        self.assertLess(ImageStat.Stat(ImageChops.difference(correctly_mapped, reference)).mean[0], 1, field)
                        self.assertGreater(ImageStat.Stat(ImageChops.difference(stale, reference)).mean[0], 4, field)

    def test_unbounded_pdf_text_retains_values_outside_cropbox(self):
        pdf = transformed_pdf("single-class-text.pdf", 90, only_labels=True)
        raw = PdfReader(io.BytesIO(pdf)).pages[0].extract_text().splitlines()
        self.assertTrue({"33", "21", "0"} <= {line.strip() for line in raw})
        with pypdfium2.PdfDocument(pdf) as document:
            page = document[0]
            text_page = page.get_textpage()
            self.assertEqual(page.get_rotation(), 90)
            self.assertEqual(page.get_bbox()[2], 250)
            visible = {line.strip() for line in text_page.get_text_bounded().splitlines()}
        for label in ("Максимум хитов", "Текущие хиты", "Временные хиты"):
            self.assertIn(label, visible)
        self.assertTrue({"33", "21", "0"}.isdisjoint(visible))

        corrected = render(pdf, correction=270)
        original = render((FIXTURES / "single-class-text.pdf").read_bytes())
        self.assertEqual(corrected.size, (math.ceil(250 * SCALE), original.height))
        for field in HP_FIELDS:
            self.assertLess(corrected.width, field_box(field, original.size)[0], field)


if __name__ == "__main__":
    unittest.main()
