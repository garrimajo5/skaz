"""Measure the draft #80 raster budgets using generated, blank PDF pages."""

import hashlib
import io
import json
import math
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

import pypdfium2
from PIL import Image
from pypdf import PdfReader, PdfWriter, __version__ as pypdf_version
from pypdf.generic import FloatObject, NameObject

DPI = 200
MAX_PIXELS = 12_000_000
MAX_SIDE = 10_000

CASES = (
    ("area-at-limit", (1440, 1080), {}),
    ("area-one-row-above", (1440, 1080.36), {}),
    ("area-fractional-width", (691.2, 2250), {}),
    ("area-fractional-portrait", (1382.4, 1125), {"rotation": 90}),
    ("area-fractional-just-below", (691.19995, 2250), {}),
    ("area-fractional-just-above", (691.20005, 2250), {}),
    ("area-fractional-crop", (768, 2300), {
        "crop": (40, 25, 731.2, 2275),
        "rotation": 270,
    }),
    ("side-at-limit-after-rotation", (3600, 36), {"rotation": 90}),
    ("side-just-above-after-rotation", (3600.001, 36), {"rotation": 90}),
    ("crop-extends-beyond-media", (300, 180), {"crop": (-80, 10, 250, 160)}),
    ("crop-extends-beyond-media-rotated", (300, 180), {
        "crop": (-80, 10, 250, 160),
        "rotation": 90,
    }),
    ("small-page-default-unit", (72, 36), {}),
    ("small-page-user-unit", (72, 36), {"user_unit": 2}),
)


def make_pdf(size, *, crop=None, rotation=0, user_unit=1):
    writer = PdfWriter()
    page = writer.add_blank_page(width=size[0], height=size[1])
    if crop is not None:
        page.cropbox.lower_left = crop[:2]
        page.cropbox.upper_right = crop[2:]
    if rotation:
        page.rotate(rotation)
    if user_unit != 1:
        writer.pdf_header = "%PDF-1.6"
        page[NameObject("/UserUnit")] = FloatObject(user_unit)
    destination = io.BytesIO()
    writer.write(destination)
    return destination.getvalue()


def budget_outcome(size):
    width, height = size
    pixel_count = width * height
    return {
        "raster": [width, height],
        "pixelCount": pixel_count,
        "withinRasterBudget": pixel_count <= MAX_PIXELS and max(size) <= MAX_SIDE,
    }


def measure_pdfium(source):
    with pypdfium2.PdfDocument(source) as document:
        page = document[0]
        try:
            display_size = page.get_size()
            planned_raster = [math.ceil(side * (DPI / 72)) for side in display_size]
            bitmap = page.render(scale=DPI / 72)
            try:
                result = budget_outcome((bitmap.width, bitmap.height))
            finally:
                bitmap.close()
        finally:
            page.close()
    return {
        "displaySizePt": display_size,
        "plannedRaster": planned_raster,
        **result,
    }


def measure_poppler(source_path, pdftoppm, pdfinfo):
    output = source_path.with_suffix("")
    subprocess.run(
        [
            pdftoppm, "-singlefile", "-cropbox", "-gray", "-r", str(DPI),
            str(source_path), str(output),
        ],
        check=True, capture_output=True, timeout=30,
    )
    with Image.open(output.with_suffix(".pgm")) as page:
        result = budget_outcome(page.size)
    output.with_suffix(".pgm").unlink()

    info = subprocess.run(
        [pdfinfo, "-box", "-f", "1", "-l", "1", str(source_path)],
        check=True, capture_output=True, text=True, timeout=30,
    )
    size = re.search(
        r"^Page(?:\s+\d+)?\s+size:\s*([\d.]+)\s+x\s+([\d.]+)\s+pts",
        info.stdout,
        re.MULTILINE,
    )
    if size is None:
        raise RuntimeError("Could not read the page-size line from pdfinfo")
    return {"pdfinfoPrintedSizePt": list(size.groups()), **result}


def main():
    pdftoppm = shutil.which("pdftoppm")
    pdfinfo = shutil.which("pdfinfo")
    if not pdftoppm or not pdfinfo:
        raise SystemExit("Install Poppler and put pdftoppm and pdfinfo on PATH.")

    version = subprocess.run(
        [pdftoppm, "-v"], check=True, capture_output=True, text=True, timeout=10,
    )
    results = []
    with tempfile.TemporaryDirectory(prefix="skaz-sheet-pdf-budget-80-") as directory:
        for name, size, options in CASES:
            source = make_pdf(size, **options)
            source_path = Path(directory) / f"{name}.pdf"
            source_path.write_bytes(source)
            page = PdfReader(io.BytesIO(source)).pages[0]
            results.append({
                "id": name,
                "sourceSha256": hashlib.sha256(source).hexdigest(),
                "mediaBoxPt": list(page.mediabox),
                "cropBoxPt": list(page.cropbox),
                "rotation": page.rotation,
                "userUnit": page.user_unit,
                "pdfium": measure_pdfium(source),
                "poppler": measure_poppler(source_path, pdftoppm, pdfinfo),
            })
    print(json.dumps({
        "dpi": DPI,
        "maxPixels": MAX_PIXELS,
        "maxSide": MAX_SIDE,
        "pypdf": pypdf_version,
        "pypdfium2": str(pypdfium2.PYPDFIUM_INFO),
        "pdfium": str(pypdfium2.PDFIUM_INFO),
        "poppler": (version.stderr or version.stdout).splitlines()[0],
        "cases": results,
    }, indent=2))


if __name__ == "__main__":
    main()
