#!/usr/bin/env python3
"""Verify the named Rise supplement statblocks and variant without exporting rule text."""

import argparse
import hashlib
import json
import re
from pathlib import Path

from pypdf import PdfReader

CATALOG = Path(__file__).resolve().parents[1] / "catalog"
SOURCE_FILES = (
    "rise-supplement-v1.pdf",
    "rise-supplement-printer.pdf",
    "rise-supplement-v0-2.pdf",
)
STATBLOCK = re.compile(
    r"^([^\n]+)\n(?:Tiny|Small|Medium|Large|Huge|Gargantuan) [^\n]+\nArmor Class\s+(\d+)",
    re.IGNORECASE | re.MULTILINE,
)
ARMOR_CLASS = re.compile(r"^Armor Class \d+", re.MULTILINE)
VARIANT = re.compile(r"^\s*Variant:\s*([^\n]+)", re.MULTILINE)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def read_source(directory, filename, source):
    path = directory / filename
    raw = path.read_bytes()
    if len(raw) != source["bytes"] or hashlib.sha256(raw).hexdigest() != source["sha256"]:
        raise ValueError(f"{filename}: bytes differ from the pinned PDF")
    return PdfReader(path).pages


def read_headings(pages, offset, first_spell_page):
    entries = []
    variants = []
    for index in range(3 + offset, first_spell_page - 1):
        text = pages[index].extract_text()
        headings = STATBLOCK.findall(text)
        if len(ARMOR_CLASS.findall(text)) != len(headings):
            raise ValueError(f"Unmatched armor class on page {index + 1}")
        for name, armor_class in headings:
            name = name.strip()
            if name == "Va mpir e":
                name = "Vampire"
            entries.append((name, index + 1 - offset, int(armor_class)))
        variants.extend((name.strip(), index + 1 - offset) for name in VARIANT.findall(text))
    return entries, variants


def verify(directory, manifest):
    sources = read_json(CATALOG / manifest["sourceManifest"])["sources"]
    expected_entries = [
        (entry["name"], entry["pdfPage"], entry["armorClass"])
        for entry in manifest["namedStatBlocks"]
    ]
    expected_variants = [(entry["name"], entry["pdfPage"]) for entry in manifest["variants"]]
    for filename, source in zip(SOURCE_FILES, sources, strict=True):
        first_spell_page = source["spellPages"][0]
        offset = first_spell_page - sources[0]["spellPages"][0]
        pages = read_source(directory, filename, source)
        entries, variants = read_headings(pages, offset, first_spell_page)
        if entries != expected_entries or variants != expected_variants:
            raise ValueError(f"{filename}: named statblocks or variants differ from the manifest")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="Folder containing the three original PDFs")
    args = parser.parse_args()
    record = read_json(CATALOG / "rise-supplement-bestiary-2014.json")
    try:
        verify(args.directory, record)
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    print(f"Verified {len(record['namedStatBlocks'])} named statblocks and "
          f"{len(record['variants'])} variant in {len(SOURCE_FILES)} pinned PDFs.")