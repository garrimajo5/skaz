"""Measure upload byte totals and page counts on generated #80 input batches."""

import io
import json
from secrets import token_hex

from PIL import Image, PngImagePlugin, __version__ as pillow_version
from pypdf import PdfReader, PdfWriter, __version__ as pypdf_version

MAX_BYTES = 10 * 1024**2
MAX_PAGES = 6


def make_pdf(page_count, *, encrypted=False):
    writer = PdfWriter()
    for _ in range(page_count):
        writer.add_blank_page(width=80, height=48)
    if encrypted:
        writer.encrypt(token_hex(16))
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue()


def make_image(kind, *, text_padding=None):
    options = {}
    if text_padding is not None:
        png_info = PngImagePlugin.PngInfo()
        png_info.add_text("Comment", "a" * text_padding)
        options["pnginfo"] = png_info
    output = io.BytesIO()
    with Image.new("RGB", (80, 48), "white") as image:
        image.save(output, kind, **options)
    return output.getvalue()


def observe_source(kind, source):
    if kind == "PDF":
        reader = PdfReader(io.BytesIO(source), strict=True)
        page_count = None if reader.is_encrypted else len(reader.pages)
        return {
            "kind": kind,
            "sourceBytes": len(source),
            "pages": page_count,
            "encrypted": reader.is_encrypted,
        }

    with Image.open(io.BytesIO(source)) as image:
        if image.format != kind:
            raise RuntimeError(f"Fixture is {image.format}, expected {kind}")
        image.load()
        return {
            "kind": kind,
            "sourceBytes": len(source),
            "pages": 1,
            "raster": image.size,
        }


def observe_batch(case_id, sources):
    values = [observe_source(kind, source) for kind, source in sources]
    sizes = [item["pages"] for item in values]
    page_count = None if None in sizes else sum(sizes)
    total_bytes = sum(item["sourceBytes"] for item in values)
    return {
        "id": case_id,
        "sourceCount": len(values),
        "sources": values,
        "totalSourceBytes": total_bytes,
        "withinByteBudget": total_bytes <= MAX_BYTES,
        "countedPages": page_count,
        "withinCountBudget": None if page_count is None else 1 <= page_count <= MAX_PAGES,
    }


def main():
    png = make_image("PNG", text_padding=0)
    jpeg = make_image("JPEG")
    four_pages = make_pdf(4)
    png_padding = MAX_BYTES - len(four_pages) - len(jpeg) - len(png)
    exact_bytes = make_image("PNG", text_padding=png_padding)
    extra_byte = make_image("PNG", text_padding=png_padding + 1)
    empty_pdf = make_pdf(0)

    cases = (
        ("six-pages-one-file", (("PDF", make_pdf(6)),)),
        ("six-pages-mixed", (("PDF", four_pages), ("PNG", png), ("JPEG", jpeg))),
        ("seven-pages-mixed", (("PDF", make_pdf(5)), ("PNG", png), ("JPEG", jpeg))),
        ("bytes-at-limit", (("PDF", four_pages), ("PNG", exact_bytes), ("JPEG", jpeg))),
        ("bytes-one-over", (("PDF", four_pages), ("PNG", extra_byte), ("JPEG", jpeg))),
        ("encrypted-and-raster", (("PDF", make_pdf(1, encrypted=True)), ("PNG", png))),
        ("zero-pages", (("PDF", empty_pdf),)),
        ("zero-pages-and-raster", (("PDF", empty_pdf), ("PNG", png))),
    )

    print(json.dumps({
        "maxSourceBytes": MAX_BYTES,
        "maxPages": MAX_PAGES,
        "pypdf": pypdf_version,
        "pillow": pillow_version,
        "cases": [observe_batch(case_id, sources) for case_id, sources in cases],
    }, indent=2))


if __name__ == "__main__":
    main()
