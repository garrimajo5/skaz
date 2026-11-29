#!/usr/bin/env python3
"""Verify public Rise of Tiamat supplement locators without exporting rule text."""
import argparse
import hashlib
import json
import re
import unicodedata
from pathlib import Path

import pypdfium2

MANIFEST = Path(__file__).resolve().parents[1] / "catalog/rise-supplement-print-scope-2014.json"


def normalized(text):
    return " ".join(unicodedata.normalize("NFKC", text).replace("\u2019", "'").split())


def text_pages(path, expected):
    source = path.read_bytes()
    if len(source) != expected["bytes"] or hashlib.sha256(source).hexdigest() != expected["sha256"]:
        raise ValueError(f"{path.name}: source bytes differ from the pinned PDF")
    with pypdfium2.PdfDocument(source) as document:
        return [page.get_textpage().get_text_bounded() for page in document]


def verify(directory, manifest):
    color = text_pages(directory / "rot-color.pdf", manifest["sources"]["rot-color.pdf"])
    printer = text_pages(directory / "rot-printer.pdf", manifest["sources"]["rot-printer.pdf"])
    length = manifest["normalizedTextPagesCompared"]
    if len(color) != length or len(printer) != length:
        raise ValueError("PDF page counts differ from the witness")
    color_text = list(map(normalized, color))
    if color_text != list(map(normalized, printer)):
        raise ValueError("The normalized text layers differ")
    if manifest["edition"] not in color_text[0]:
        raise ValueError("The edition statement is missing from the cover")
    scope = color_text[manifest["monstersScope"]["pdfPage"] - 1].casefold()
    if "monsters" not in scope or "excluding those found in that adventure's appendix" not in scope:
        raise ValueError("The monster section's scope statement is missing")
    for pages in (color, printer):
        headings = [{normalized(line).casefold() for line in page.splitlines()} for page in pages]
        for name, expected_page in manifest["selectedMonsterHeadings"].items():
            found = [i for i, lines in enumerate(headings, 1) if name.casefold() in lines]
            if found != [expected_page]:
                raise ValueError(f"{name}: expected locator on page {expected_page}, found {found}")
    joined = " ".join(color_text)
    for name in manifest["absentFromTextLayer"]:
        if re.search(r"\b" + re.escape(name) + r"\b", joined, re.IGNORECASE):
            raise ValueError(f"{name}: unexpectedly present in the text layer")
    return length


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="Folder containing the two public PDFs")
    args = parser.parse_args()
    record = json.loads(MANIFEST.read_text(encoding="utf-8"))
    try:
        compared = verify(args.directory, record)
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    print(f"Verified {compared} normalized pages, {len(record['selectedMonsterHeadings'])} locators, "
          f"and {len(record['absentFromTextLayer'])} text-layer absences.")
