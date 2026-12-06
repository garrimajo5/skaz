"""Verify PDF page geometry with synthetic sheets, without invoking OCR."""

import io
import json
import math
import unittest
from pathlib import Path

import pypdfium2
from PIL import ImageChops, ImageStat
from pypdf import PdfReader, PdfWriter
from pypdf.generic import (
    DecodedStreamObject, DictionaryObject, NameObject, NumberObject, RectangleObject,
    TextStringObject,
)
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas

FIXTURES = Path(__file__).resolve().parents[1] / "docs/design/fixtures/sheet-visual"
MANIFEST = json.loads((FIXTURES / "manifest.json").read_text(encoding="utf-8"))
SINGLE_CLASS = next(case for case in MANIFEST["cases"] if case["id"] == "single-class")
PNG = next(asset for asset in SINGLE_CLASS["assets"] if asset["kind"] == "png")
SCALE = 200 / 72
MARGIN_PT = 18
MARGIN_PX = 50
HP_FIELDS = ("hp.max", "hp.current", "hp.temp")
HP_LABELS = ("Максимум хитов", "Текущие хиты", "Временные хиты")
LAYER_TEST_PAGE = (320, 140)
LAYER_VALUE_BOUNDS = (95, 64, 170, 100)


def transformed_pdf(filename, rotation, *, margin=False, crop_right=None):
    reader = PdfReader(FIXTURES / filename)
    writer = PdfWriter()
    page = writer.add_page(reader.pages[0])
    if margin:
        page.cropbox.lower_left = (MARGIN_PT, MARGIN_PT)
        page.cropbox.upper_right = (
            float(page.mediabox.right) - MARGIN_PT,
            float(page.mediabox.top) - MARGIN_PT,
        )
    if crop_right is not None:
        page.cropbox.right = crop_right
    if rotation:
        page.rotate(rotation)
    stream = io.BytesIO()
    writer.write(stream)
    return stream.getvalue()


def render(source, *, correction=0, form_fields=False, annotations=True):
    with pypdfium2.PdfDocument(source) as document:
        if form_fields:
            document.init_forms()
        page = document[0]
        bitmap = page.render(scale=SCALE, rotation=correction, draw_annots=annotations)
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


def hp_pdf(value=None, *, text_mode=0, cover=False, raster=None, value_x=100):
    stream = io.BytesIO()
    page = Canvas(stream, pagesize=LAYER_TEST_PAGE, invariant=True)
    if raster is None:
        page.drawString(20, 112, "Maximum HP")
    else:
        page.drawImage(ImageReader(raster), 0, 0, width=LAYER_TEST_PAGE[0], height=LAYER_TEST_PAGE[1])
    if value is not None:
        text = page.beginText(value_x, 72)
        text.setFont("Helvetica", 20)
        text.setTextRenderMode(text_mode)
        text.textOut(value)
        page.drawText(text)
    if cover:
        page.setFillColorRGB(1, 1, 1)
        page.rect(95, 64, 75, 36, fill=1, stroke=0)
    page.save()
    return stream.getvalue()


def bounded_hp_value(source):
    with pypdfium2.PdfDocument(source) as document:
        text = document[0].get_textpage()
        try:
            return text.get_text_bounded(*LAYER_VALUE_BOUNDS).strip()
        finally:
            text.close()


def hp_nested_form_pdf(value, *, clip_right=48):
    stream = io.BytesIO()
    page = Canvas(stream, pagesize=LAYER_TEST_PAGE, invariant=True)
    page.drawString(20, 112, "Maximum HP")
    if value is not None:
        page.beginForm("HpValue", 0, 0, 48, 38)
        page.setFont("Helvetica", 20)
        page.drawString(4, 8, value)
        page.endForm()

        page.beginForm("HpAppearance", 0, 0, clip_right, 38)
        page.translate(3, 0)
        page.doForm("HpValue")
        page.endForm()

        page.saveState()
        page.translate(100, 65)
        page.doForm("HpAppearance")
        page.restoreState()
    page.save()
    return stream.getvalue()


def hp_annotation_pdf(*, no_view=False):
    writer = PdfWriter(clone_from=io.BytesIO(hp_pdf("38")))
    left, bottom, right, top = LAYER_VALUE_BOUNDS
    width, height = right - left, top - bottom
    appearance = DecodedStreamObject()
    appearance.set_data(f"q 1 1 1 rg 0 0 {width} {height} re f Q".encode("ascii"))
    appearance.update({
        NameObject("/Type"): NameObject("/XObject"),
        NameObject("/Subtype"): NameObject("/Form"),
        NameObject("/BBox"): RectangleObject((0, 0, width, height)),
        NameObject("/Resources"): DictionaryObject(),
    })
    print_flag, no_view_flag = 1 << 2, 1 << 5  # ISO 32000-1, Table 165.
    writer.add_annotation(0, DictionaryObject({
        NameObject("/Type"): NameObject("/Annot"),
        NameObject("/Subtype"): NameObject("/Square"),
        NameObject("/Rect"): RectangleObject(LAYER_VALUE_BOUNDS),
        NameObject("/F"): NumberObject(print_flag | (no_view_flag if no_view else 0)),
        NameObject("/AP"): DictionaryObject({NameObject("/N"): writer._add_object(appearance)}),
    }))
    stream = io.BytesIO()
    writer.write(stream)
    return stream.getvalue()


def acroform_pdf(appearance_value, *, canonical_value=None):
    stream = io.BytesIO()
    page = Canvas(stream, pagesize=LAYER_TEST_PAGE, invariant=True)
    page.drawString(20, 112, "Maximum HP")
    page.acroForm.textfield(name="HPMax", value=appearance_value, x=88, y=62,
                            width=82, height=37, fontName="Helvetica",
                            fontSize=20, borderWidth=0)
    page.showPage()
    page.save()
    if canonical_value is None:
        return stream.getvalue()
    writer = PdfWriter(clone_from=io.BytesIO(stream.getvalue()))
    form = writer.root_object["/AcroForm"]
    form["/Fields"][0].get_object()[NameObject("/V")] = TextStringObject(canonical_value)
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue()


class PdfVisibleRegions(unittest.TestCase):
    def test_parent_form_bbox_can_hide_text_inside_the_page(self):
        blank = render(hp_nested_form_pdf(None))
        prefix = render(hp_nested_form_pdf("3"))
        full = render(hp_nested_form_pdf("38"))
        zero_source = hp_nested_form_pdf("0")
        zero = render(zero_source)
        self.assertEqual(bounded_hp_value(zero_source), "0")
        self.assertIsNotNone(ImageChops.difference(zero, blank).getbbox())
        self.assertIsNotNone(ImageChops.difference(full, prefix).getbbox())

        for right, reference in ((7, blank), (18, prefix), (22, None), (48, full)):
            with self.subTest(clip_right=right):
                source = hp_nested_form_pdf("38", clip_right=right)
                page = PdfReader(io.BytesIO(source)).pages[0]
                parent = page["/Resources"]["/XObject"]["/FormXob.HpAppearance"].get_object()
                child = parent["/Resources"]["/XObject"]["/FormXob.HpValue"].get_object()
                self.assertEqual(page.cropbox, page.mediabox)
                self.assertEqual(list(parent["/BBox"]), [0, 0, right, 38])
                self.assertEqual(list(child["/BBox"]), [0, 0, 48, 38])
                self.assertEqual(page.extract_text().split(), ["Maximum", "HP", "38"])
                self.assertEqual(bounded_hp_value(source), "38")

                actual = render(source)
                self.assertEqual(actual.size, full.size)
                if reference is not None:
                    self.assertIsNone(ImageChops.difference(actual, reference).getbbox())
                else:
                    self.assertIsNotNone(ImageChops.difference(actual, prefix).getbbox())
                    self.assertIsNotNone(ImageChops.difference(actual, full).getbbox())

    def test_annotation_options_can_change_the_visible_value_without_changing_text(self):
        blank = render(hp_pdf())
        visible = render(hp_pdf("38"))
        covered = hp_annotation_pdf()
        print_only = hp_annotation_pdf(no_view=True)

        for source in (covered, print_only):
            self.assertEqual(bounded_hp_value(source), "38")
            self.assertIn("38", PdfReader(io.BytesIO(source)).pages[0].extract_text())
            self.assertIsNone(ImageChops.difference(visible, render(source, annotations=False)).getbbox())

        self.assertIsNone(ImageChops.difference(blank, render(covered, annotations=True)).getbbox())
        self.assertIsNone(ImageChops.difference(visible, render(print_only, annotations=True)).getbbox())

        zero_source = hp_pdf("0")
        self.assertEqual(bounded_hp_value(zero_source), "0")
        self.assertIsNotNone(ImageChops.difference(blank, render(zero_source)).getbbox())

    def test_acroform_value_can_disagree_with_the_visible_widget(self):
        def rendered_field(source):
            return render(source, form_fields=True).crop((
                math.floor(88 * SCALE),
                math.floor((LAYER_TEST_PAGE[1] - 99) * SCALE),
                math.ceil(170 * SCALE),
                math.ceil((LAYER_TEST_PAGE[1] - 62) * SCALE),
            ))

        correct = acroform_pdf("33")
        blank = acroform_pdf("")
        zero = acroform_pdf("0")
        blank_image = rendered_field(blank)
        for visible in (correct, zero):
            self.assertIsNotNone(ImageChops.difference(rendered_field(visible), blank_image).getbbox())
        for appearance, original in (("33", correct), ("", blank)):
            with self.subTest(appearance=appearance):
                stale = acroform_pdf(appearance, canonical_value="38")
                before = PdfReader(io.BytesIO(original))
                after = PdfReader(io.BytesIO(stale))
                self.assertEqual(before.get_fields()["HPMax"]["/V"], appearance)
                self.assertEqual(after.get_fields()["HPMax"]["/V"], "38")
                before_flags = before.trailer["/Root"]["/AcroForm"]
                after_flags = after.trailer["/Root"]["/AcroForm"]
                self.assertEqual(after_flags.get("/NeedAppearances"), before_flags.get("/NeedAppearances"))
                old_ap = before.pages[0]["/Annots"][0].get_object()["/AP"]["/N"].get_data()
                new_ap = after.pages[0]["/Annots"][0].get_object()["/AP"]["/N"].get_data()
                self.assertEqual(new_ap, old_ap)
                self.assertIsNone(ImageChops.difference(rendered_field(stale),
                                                         rendered_field(original)).getbbox())
        self.assertEqual(PdfReader(io.BytesIO(zero)).get_fields()["HPMax"]["/V"], "0")

    def test_hidden_or_covered_numeric_glyphs_do_not_change_visible_blank(self):
        blank_pdf = hp_pdf()
        blank = render(blank_pdf)
        self.assertEqual(bounded_hp_value(blank_pdf), "")
        for name, source in (
            ("invisible text", hp_pdf("33", text_mode=3)),
            ("glyphs covered by a white shape", hp_pdf("33", cover=True)),
        ):
            with self.subTest(case=name):
                self.assertEqual(bounded_hp_value(source), "33")
                self.assertIsNone(ImageChops.difference(render(source), blank).getbbox())
        zero = hp_pdf("0")
        self.assertEqual(bounded_hp_value(zero), "0")
        self.assertIsNotNone(ImageChops.difference(render(zero), blank).getbbox())

    def test_hidden_scan_layer_can_agree_or_disagree_with_the_same_render(self):
        image = render(hp_pdf("38"))
        visible_only = hp_pdf(raster=image)
        rendered = render(visible_only)
        blank_scan = render(hp_pdf(raster=render(hp_pdf())))
        left, bottom, right, top = LAYER_VALUE_BOUNDS
        height = LAYER_TEST_PAGE[1]
        value_crop = (math.floor(left * SCALE), math.floor((height - top) * SCALE),
                      math.ceil(right * SCALE), math.ceil((height - bottom) * SCALE))
        self.assertIsNotNone(ImageChops.difference(rendered.crop(value_crop),
                                                    blank_scan.crop(value_crop)).getbbox())
        self.assertEqual(bounded_hp_value(visible_only), "")
        for layer in ("38", "33"):
            with self.subTest(layer=layer):
                source = hp_pdf(layer, text_mode=3, raster=image)
                self.assertEqual(bounded_hp_value(source), layer)
                self.assertIsNone(ImageChops.difference(render(source), rendered).getbbox())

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
        pdf = transformed_pdf("single-class-text.pdf", 90, crop_right=250)
        raw = PdfReader(io.BytesIO(pdf)).pages[0].extract_text().splitlines()
        self.assertTrue({"33", "21", "0"} <= {line.strip() for line in raw})
        with pypdfium2.PdfDocument(pdf) as document:
            page = document[0]
            text_page = page.get_textpage()
            self.assertEqual(page.get_rotation(), 90)
            self.assertEqual(page.get_bbox()[2], 250)
            visible = {line.strip() for line in text_page.get_text_bounded().splitlines()}
        for label in HP_LABELS:
            self.assertIn(label, visible)
        self.assertTrue({"33", "21", "0"}.isdisjoint(visible))

        corrected = render(pdf, correction=270)
        original = render((FIXTURES / "single-class-text.pdf").read_bytes())
        self.assertEqual(corrected.size, (math.ceil(250 * SCALE), original.height))
        for field in HP_FIELDS:
            self.assertLess(corrected.width, field_box(field, original.size)[0], field)


    def test_declared_cropbox_can_include_text_outside_the_media_box(self):
        declared = (-80, 10, 250, 130)
        effective = (0, 10, 250, 130)

        def crop_and_rotate(source, rotation):
            writer = PdfWriter(clone_from=io.BytesIO(source))
            page = writer.pages[0]
            page.cropbox.lower_left = declared[:2]
            page.cropbox.upper_right = declared[2:]
            page.rotate(rotation)
            output = io.BytesIO()
            writer.write(output)
            return output.getvalue()

        for rotation in (0, 90, 270):
            with self.subTest(rotation=rotation):
                blank = crop_and_rotate(hp_pdf(), rotation)
                outside = crop_and_rotate(hp_pdf("38", value_x=-62), rotation)
                visible = crop_and_rotate(hp_pdf("38"), rotation)
                raw = PdfReader(io.BytesIO(outside)).pages[0]
                self.assertEqual(tuple(raw.cropbox), declared)
                self.assertIn("38", raw.extract_text().splitlines())
                with pypdfium2.PdfDocument(outside) as document:
                    page = document[0]
                    text = page.get_textpage()
                    try:
                        self.assertEqual(page.get_bbox(), effective)
                        self.assertIn("38", text.get_text_bounded(*declared).splitlines())
                        self.assertNotIn("38", text.get_text_bounded(*effective).splitlines())
                    finally:
                        text.close()
                with render(blank) as base, render(outside) as hidden, render(visible) as shown:
                    expected = (math.ceil(250 * SCALE), math.ceil(120 * SCALE))
                    self.assertEqual(hidden.size, expected if rotation == 0 else expected[::-1])
                    self.assertIsNone(ImageChops.difference(hidden, base).getbbox())
                    self.assertIsNotNone(ImageChops.difference(shown, base).getbbox())



    def test_partial_pdf_number_can_look_complete_in_bounded_text(self):
        def values(raw):
            lines = raw.splitlines()
            return tuple(lines[lines.index(label) + 1].strip() for label in HP_LABELS)

        for rotation in (0, 90, 180, 270):
            for crop, shown, fully_inside in (
                (277, ("3", "2", "0"), (False, False, True)),
                (280, ("33", "21", "0"), (False, False, True)),
                (285, ("33", "21", "0"), (True, True, True)),
            ):
                with self.subTest(rotation=rotation, crop=crop):
                    source = transformed_pdf("single-class-text.pdf", rotation, crop_right=crop)
                    with pypdfium2.PdfDocument(source) as document:
                        page = document[0]
                        text = page.get_textpage()
                        raw = text.get_text_range()
                        full_tokens = values(raw)
                        self.assertEqual(full_tokens, ("33", "21", "0"))
                        self.assertEqual(values(text.get_text_bounded()), shown)
                        self.assertEqual(page.get_rotation(), rotation)
                        left, bottom, right, top = page.get_bbox()
                        self.assertEqual(right, crop)
                        contained = []
                        for label, token in zip(HP_LABELS, full_tokens):
                            start = raw.index(label + "\r\n" + token) + len(label) + 2
                            boxes = [text.get_charbox(start + index) for index in range(len(token))]
                            contained.append(all(left <= x0 < x1 <= right and bottom <= y0 < y1 <= top
                                                 for x0, y0, x1, y1 in boxes))
                        self.assertEqual(tuple(contained), fully_inside)


if __name__ == "__main__":
    unittest.main()
