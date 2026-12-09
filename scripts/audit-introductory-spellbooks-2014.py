#!/usr/bin/env python3
"""Read spell-header evidence from the two pinned Wizards rulebook PDFs."""

import argparse
import hashlib
import json
import re
from collections import Counter
from io import BytesIO
from pathlib import Path

from pypdf import PdfReader


BOOKS = (
    {
        "id": "starter-set-2014",
        "url": "https://media.wizards.com/2020/dnd/downloads/dnd_starter_rulebook.pdf",
        "sha256": "668b6c126f459b2e7abaae420461a7dafc9f428bdd3c1f1437a20450dfc75bc0",
        "pages": (24, 31),
        "listPage": 23,
        "printedPageOffset": 0,
        "expectedCount": 53,
    },
    {
        "id": "essentials-kit-2019",
        "url": "https://media.wizards.com/2020/dnd/downloads/dnd_essentials_rulebook.pdf",
        "sha256": "6900c715e807b66fd6afc93a20f1ed94959f066999466670cbba249c54cddbbb",
        "pages": (52, 63),
        "printedPageOffset": -1,
        "classListPages": {"bard": 13, "cleric": 15, "wizard": 23},
        "expectedCount": 74,
    },
)
SCHOOL = (
    "abjuration|conjuration|divination|enchantment|"
    "evocation|illusion|necromancy|transmutation"
)
SPELL_HEADER = re.compile(
    rf"(?:([123])(?:st|nd|rd)-level ({SCHOOL})|({SCHOOL}) cantrip)( \(ritual\))?"
)
LEVEL_HEADER = re.compile(r"([123])(?:st|nd|rd) Level")
FIELD_NAMES = ("Casting Time:", "Range:", "Components:", "Duration:")


def page_lines(reader, page):
    return [line.strip() for line in reader.pages[page - 1].extract_text().splitlines() if line.strip()]


def read_level_entries(rows):
    entries = []
    level = None
    for value in rows:
        if value == "Cantrips (0 Level)":
            level = 0
        elif header := LEVEL_HEADER.fullmatch(value):
            level = int(header[1])
        elif level is None:
            raise ValueError(f"Spell appears before a level heading: {value!r}")
        else:
            entries.append({"name": value, "level": level})
    return entries


def read_starter_lists(reader, page):
    lines = page_lines(reader, page)
    rows = lines[lines.index("Spell Lists") + 1:lines.index("Schools of Magic")]
    wizard = rows.index("Wizard Spells")
    if rows[0] != "Cleric Spells":
        raise ValueError("Missing Cleric Spells heading")
    return {"cleric": read_level_entries(rows[1:wizard]), "wizard": read_level_entries(rows[wizard + 1:])}


def read_essentials_list(reader, class_id, page, names):
    lines = page_lines(reader, page)
    header = lines.index(f"{class_id.title()} Spell List")
    first = lines.index("Cantrips (0 Level)", header)
    last = lines.index("Cantrips", first)
    rows = []
    # The PDF encodes the italic school/ritual annotations separately. Some
    # names use the same embedded font. Keep a literal table for those names
    # and reject any new value that is not in this book's description chapter.
    glyph_names = {
        "IDHULH\x03śUH": "Faerie Fire",
        "VDFUHG\x03ŜDPH": "Sacred Flame",
        "LQŜLFW\x03ZRXQGV": "Inflict Wounds",
        "śUH\x03EROW": "Fire Bolt",
        "ŜDPLQJ\x03VSKHUH": "Flaming Sphere",
        "śUHEDOO": "Fireball",
        "Ŝ\\": "Fly",
    }
    school_codes = {
        "".join(chr(ord(letter) - 29) for letter in school)
        for school in SCHOOL.split("|")
    }
    for line in lines[first:last]:
        value = line.strip(" \x03")
        code = value.split("\x0f", 1)[0].strip()
        if code in school_codes or code in {"ULWXDO", "WLRQ"}:
            continue
        if value == "Cantrips (0 Level)" or LEVEL_HEADER.fullmatch(value):
            rows.append(value)
            continue
        name = glyph_names.get(value, value.split(" (", 1)[0])
        if name.casefold() not in names:
            raise ValueError(f"Unexpected {class_id} spell list entry on page {page}: {value!r}")
        rows.append(names[name.casefold()])
    return read_level_entries(rows)


def identify_spell(name, page, heading, headers):
    fields = SPELL_HEADER.fullmatch(heading.lower())
    if not fields or not name:
        raise ValueError(f"Bad spell heading on page {page}: {name!r} {heading!r}")
    rank, school, cantrip_school, ritual = fields.groups()
    cast, distance, components, duration = (
        header.removeprefix(prefix).strip(" \x18")
        for header, prefix in zip(headers, FIELD_NAMES)
    )
    # Some italic fields of the Essentials PDF extract in the embedded font's
    # glyph codes. The two reaction headers and the component/duration prefixes
    # below were checked against the printed pages; any other code fails closed.
    if cast.startswith(")\x18j]Y[lagf$"):
        cast = "1 reaction"
    else:
        cast = cast.partition(",")[0]
    if cast not in {"1 action", "1 bonus action", "1 reaction", "1 minute", "10 minutes"}:
        raise ValueError(f"Unknown casting time on page {page}: {cast!r}")
    component_symbols = re.match(r"[VSM](?:, [VSM])*", components)
    if component_symbols:
        symbols = component_symbols[0].split(", ")
    else:
        encoded = re.match(r"[NKE](?:\$\x18[NKE])*", components)
        if not encoded:
            raise ValueError(f"Unknown component codes on page {page}: {name}")
        symbols = [dict(N="V", K="S", E="M")[code] for code in encoded[0].split("$\x18")]
    if duration.startswith(("Concentration,", ";gf[]fljYlagf$")):
        concentration = True
    elif re.match(r"(Instantaneous|Until dispelled|(?:Up to )?\d+ (?:round|minute|hour)s?)$", duration):
        concentration = False
    else:
        raise ValueError(f"Unknown duration on page {page}: {name}")
    return {
        "name": name,
        "pdfPage": page,
        "level": int(rank) if rank else 0,
        "school": school or cantrip_school,
        "ritual": bool(ritual),
        "castingTime": cast,
        "range": distance,
        "components": sorted(symbols),
        "concentration": concentration,
    }


def extract_book(path, book):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != book["sha256"]:
        raise ValueError(f"Unexpected publisher PDF SHA-256: {path}")
    reader = PdfReader(BytesIO(data))
    first, last = book["pages"]
    lines = [(page, line) for page in range(first, last + 1) for line in page_lines(reader, page)]
    cast_positions = [index for index, (_, line) in enumerate(lines) if line.startswith(FIELD_NAMES[0])]
    spells = {}
    for index, end in zip(cast_positions, cast_positions[1:] + [len(lines)]):
        page, name = lines[index - 2]
        heading = lines[index - 1][1]
        headers = [lines[index][1]]
        for prefix in FIELD_NAMES[1:]:
            matching = [line for _, line in lines[index + 1:end] if line.startswith(prefix)]
            if len(matching) != 1:
                raise ValueError(f"Expected exactly one {prefix} field for {name} on page {page}")
            headers.extend(matching)
        if name in spells:
            raise ValueError(f"Duplicate spell in {book['id']}: {name}")
        spells[name] = identify_spell(name, page, heading, headers)
    if len(spells) != book["expectedCount"]:
        raise ValueError(f"Unexpected spell count for {book['id']}: {len(spells)}")
    output = {key: value for key, value in book.items() if key != "expectedCount"}
    output["levelCounts"] = dict(sorted(Counter(spell["level"] for spell in spells.values()).items()))
    descriptions = {(spell["name"], spell["level"]) for spell in spells.values()}
    if "listPage" in book:
        lists = read_starter_lists(reader, book["listPage"])
    else:
        names = {name.casefold(): name for name in spells}
        lists = {
            class_id: read_essentials_list(reader, class_id, page, names)
            for class_id, page in book["classListPages"].items()
        }
    listed_spells = {(row["name"], row["level"]) for rows in lists.values() for row in rows}
    if not listed_spells <= descriptions or ("listPage" in book and listed_spells != descriptions):
        raise ValueError(f"Class list/description mismatch in {book['id']}")
    if any(len({row["name"] for row in rows}) != len(rows) for rows in lists.values()):
        raise ValueError(f"Duplicate spell in a class list in {book['id']}")
    output["classLists"] = lists
    output["spellHeaders"] = sorted(spells.values(), key=lambda spell: spell["name"].casefold())
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("starter", type=Path)
    parser.add_argument("essentials", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    books = [extract_book(path, book) for path, book in zip((args.starter, args.essentials), BOOKS)]
    report = {"schemaVersion": 1, "ruleset": "5e-2014", "publications": books}
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
