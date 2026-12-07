"""Compare visible sheet fields and attachment markers in generated PDFs for #80."""

import hashlib
import io
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

import pypdfium2
from PIL import Image
from pypdf import PdfReader, PdfWriter, __version__ as pypdf_version
from pypdf.annotations import Link
from pypdf.generic import ArrayObject, DictionaryObject, NameObject, RectangleObject
from reportlab.pdfgen.canvas import Canvas

PAGE_SIZE = (216, 144)
ANNOTATION_RECT = (170, 20, 192, 42)
FIELD = (20, 60, 320, 126)
INERT_ATTACHMENT = b"Synthetic QA annotation. It is not a character sheet."
EXPECTED_TEXT = "MAX HP: 38"

CASES = (
    "plain",
    "external-link",
    "catalog-embedded-files",
    "catalog-associated-file",
    "page-associated-file",
    "page-attachment-annotation",
)


def make_pdf(case):
    page_source = io.BytesIO()
    canvas = Canvas(page_source, pagesize=PAGE_SIZE, invariant=1)
    canvas.drawString(25, 92, EXPECTED_TEXT)
    canvas.showPage()
    canvas.save()

    writer = PdfWriter(clone_from=io.BytesIO(page_source.getvalue()))
    if case == "external-link":
        writer.add_annotation(0, Link(rect=ANNOTATION_RECT, url="https://example.invalid/qa"))
    elif case != "plain":
        attached = writer.add_attachment("qa-note.txt", INERT_ATTACHMENT)
        file_reference = attached.pdf_object.indirect_reference
        if case != "catalog-embedded-files":
            del writer.root_object[NameObject("/Names")]
            if case == "page-attachment-annotation":
                writer.add_annotation(0, DictionaryObject({
                    NameObject("/Type"): NameObject("/Annot"),
                    NameObject("/Subtype"): NameObject("/FileAttachment"),
                    NameObject("/Rect"): RectangleObject(ANNOTATION_RECT),
                    NameObject("/FS"): file_reference,
                }))
            else:
                writer.pdf_header = "%PDF-2.0"
                attached.associated_file_relationship = NameObject("/Data")
                owner = writer.root_object if case == "catalog-associated-file" else writer.pages[0]
                owner[NameObject("/AF")] = ArrayObject([file_reference])

    destination = io.BytesIO()
    writer.write(destination)
    return destination.getvalue()


def observe_structure(source):
    reader = PdfReader(io.BytesIO(source), strict=True)
    files = list(reader.attachment_list)
    page = reader.pages[0]
    annotations = [item.get_object() for item in page.get("/Annots", ())]
    return {
        "pages": len(reader.pages),
        "pageText": page.extract_text().strip(),
        "catalogNamedAttachments": sum("/EF" in item.pdf_object for item in files),
        "catalogAssociatedFiles": sum(
            "/EF" in item.get_object() for item in reader.root_object.get("/AF", ())
        ),
        "pageAssociatedFiles": sum("/EF" in item.get_object() for item in page.get("/AF", ())),
        "fileAttachmentAnnotations": sum(
            annotation.get("/Subtype") == "/FileAttachment"
            and "/FS" in annotation and "/EF" in annotation["/FS"]
            for annotation in annotations
        ),
        "linkAnnotations": sum(annotation.get("/Subtype") == "/Link" for annotation in annotations),
    }


def digest_field(image):
    with image.convert("L") as grayscale, grayscale.crop(FIELD) as field:
        darkest, lightest = field.getextrema()
        assert darkest < lightest, "The fixture field must contain visible ink"
        return hashlib.sha256(field.tobytes()).hexdigest()


def pdfium_field(source):
    with pypdfium2.PdfDocument(source) as document:
        page = document[0]
        try:
            bitmap = page.render(scale=2, draw_annots=False)
            try:
                with bitmap.to_pil() as image:
                    return digest_field(image)
            finally:
                bitmap.close()
        finally:
            page.close()


def poppler_field(source, tool, folder):
    document = folder / "sheet.pdf"
    document.write_bytes(source)
    output = folder / "screen"
    subprocess.run(
        [tool, "-r", "144", "-gray", "-singlefile", "-hide-annotations", str(document), str(output)],
        check=True, capture_output=True, timeout=30,
    )
    with Image.open(output.with_suffix(".pgm")) as page:
        return digest_field(page)


def main():
    pdftoppm = shutil.which("pdftoppm")
    if not pdftoppm:
        raise RuntimeError("The PDF attachment comparison requires Poppler pdftoppm")
    poppler_version = subprocess.run(
        [pdftoppm, "-v"], check=True, capture_output=True, text=True, timeout=30
    ).stderr.splitlines()[0]
    expected_locations = {
        "catalog-embedded-files": "catalogNamedAttachments",
        "catalog-associated-file": "catalogAssociatedFiles",
        "page-associated-file": "pageAssociatedFiles",
        "page-attachment-annotation": "fileAttachmentAnnotations",
    }
    baseline = None
    results = []
    with tempfile.TemporaryDirectory(prefix="skaz-sheet-attachments-80-") as directory:
        for case in CASES:
            source = make_pdf(case)
            structure = observe_structure(source)
            assert structure["pages"] == 1
            assert structure["pageText"] == EXPECTED_TEXT
            raster = {
                "pdfium": pdfium_field(source),
                "poppler": poppler_field(source, pdftoppm, Path(directory)),
            }
            if baseline is None:
                baseline = raster
            assert raster == baseline, case
            locations = {key for key in expected_locations.values() if structure[key]}
            expected = {expected_locations[case]} if case in expected_locations else set()
            assert locations == expected, case
            assert structure["linkAnnotations"] == (case == "external-link"), case
            results.append({
                "id": case,
                "sourceBytes": len(source),
                **structure,
                "fieldMatchesPlain": raster == baseline,
                "expectedIntakeResult": "reject-embedded-attachment" if locations else "continue",
            })
    print(json.dumps({
        "pypdf": pypdf_version,
        "pdfium": pypdfium2.PYPDFIUM_INFO.version,
        "poppler": poppler_version,
        "rasterDpi": 144,
        "fieldRasterSha256": baseline,
        "cases": results,
    }, indent=2))


if __name__ == "__main__":
    main()
