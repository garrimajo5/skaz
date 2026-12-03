"""Compare PotA fifth-printing changes with the two exact EEPC PDFs."""

import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re
import runpy

ROOT = Path(__file__).resolve().parents[1]
EEPC = runpy.run_path(str(Path(__file__).with_name("audit-eepc-spell-inventory.py")))
POTA = runpy.run_path(str(Path(__file__).with_name("audit-pota-spell-errata.py")))
INVENTORY = EEPC["INVENTORY_PATH"]
ERRATA = "catalog/pota-spell-errata-locators-2014.json"
DIGITAL = "catalog/xge-eepc-spell-locators-2014.json"
OUTPUT = ROOT / "catalog/eepc-pota-fifth-printing-comparison-2014.json"


def description_clauses(pages, target_printing):
    # The folio is extracted before the first-page title and across a page break.
    raw = "\n".join(line for page in pages for line in page.splitlines()
                    if not line.startswith("Version 1.5 @2017"))
    text = " ".join(raw.split()).replace("fu - ture printing", "future printing")
    if not any(page.startswith("Version 1.5 @2017") for page in pages):
        raise ValueError("Missing PotA errata version folio")
    halves = text.split("Appendix B")
    if len(halves) != 2:
        raise ValueError("Expected the pinned PotA 1.5 Appendix B")
    appendix = halves[1]
    matches = list(POTA["HEADING"].finditer(appendix))
    clauses = {}
    for heading, stop in zip(matches, [match.start() for match in matches[1:]] + [len(appendix)], strict=True):
        title = heading[1]
        if title in POTA["CLASSES"]:
            continue
        passage = appendix[heading.end():stop]
        start = 0
        for printing in POTA["PRINTING"].finditer(passage):
            if printing[1] == target_printing:
                key = EEPC["name_key"](title)
                if key in clauses:
                    raise ValueError("Ambiguous description clause for printing: " + title)
                clauses[key] = passage[start:printing.start()].strip()
            start = printing.end()
    return clauses


def fifth_printing_clauses(pages):
    return description_clauses(pages, "5th")


def has_corrected_clause(name, body, notice):
    def normalize(text):
        return re.sub(r"\s+", "", text).casefold()

    spell = normalize(body)
    if name == "erupting earth":
        ordinals = re.findall(r"\b\d(?:st|nd|rd|th)\b", notice)
        if len(ordinals) != 4 or ordinals[0] != ordinals[3]:
            raise ValueError("Unexpected Erupting Earth scaling directive")
        return (ordinals[1] + "levelorhigher" in spell
                and "foreachslotlevelabove" + ordinals[3] in spell)
    quotes = re.findall(r"\u201c([^\u201d]+)\u201d", notice)
    if not quotes:
        raise ValueError("A fifth-printing description has no replacement clause: " + name)
    # A correction may quote the previous wording before its replacement.
    return normalize(quotes[-1].rstrip(".")) in spell


def selected_class_lists(pages):
    sorcerer_start = pages[11].split("Sorcerer Spells", 1)
    if len(sorcerer_start) != 2 or "Cantrips (0 Level)" not in sorcerer_start[1]:
        raise ValueError("Missing sorcerer list start on page 12")
    sources = {"sorcerer": pages[12], "wizard": pages[13]}
    bounds = {"sorcerer": ("Chapter 2 | Spells", "Warlock Spells"),
              "wizard": ("Wizard Spells", None)}
    lists = {}
    for name, page in sources.items():
        start, stop = bounds[name]
        chunks = page.split(start)
        if len(chunks) != 2 or (stop and chunks[1].count(stop) != 1):
            raise ValueError("Missing class list boundaries: " + name)
        content = chunks[1].split(stop, 1)[0] if stop else chunks[1]
        by_level = defaultdict(set)
        level = None
        for value in content.splitlines():
            line = value.strip()
            if not line:
                continue
            heading = re.fullmatch(r"([1-9])(?:st|nd|rd|th) Level|Cantrips \(0 Level\)", line)
            if heading:
                level = int(heading[1] or "0")
            elif level is not None:
                entry = re.fullmatch(r"(.+?)\s+\(([a-z]+)(?:, ritual)?\)", line)
                if not entry or entry[2] not in EEPC["SCHOOLS"]:
                    raise ValueError("Unexpected class spell list entry: " + line)
                by_level[level].add(EEPC["name_key"](entry[1]))
        if not by_level or not {1, 2, 3} <= by_level.keys():
            raise ValueError("Required EEPC class levels missing: " + name)
        lists[name] = by_level
    return lists


def report(original, alternate, errata_pdf):
    inputs = {path: (ROOT / path).read_bytes() for path in (INVENTORY, ERRATA, DIGITAL)}
    inventory, errata, digital = (json.loads(inputs[path]) for path in (INVENTORY, ERRATA, DIGITAL))
    specs = {row["id"]: row for row in inventory["publisherSources"]}
    names = {row["observationId"]: row for row in inventory["records"]}
    addresses = {row["observationId"]: row for row in digital["records"] if row["eepcIndexPage"] is not None}
    clauses = fifth_printing_clauses(EEPC["read_pdf"](errata_pdf, {**errata["publisherSource"], "id": "pota-v1.5"}))
    rows = [row for row in errata["descriptionErrata"] if "5th" in row["printings"]]
    if clauses.keys() != {EEPC["name_key"](row["observedName"]) for row in rows}:
        raise ValueError("Fifth printing headings differ from the committed PotA inventory")
    spell_lists, bodies = {}, {}
    for source, pdf in (("ee2015", original), ("ee2016", alternate)):
        pages = EEPC["read_pdf"](pdf, specs[source])
        spell_lists[source] = selected_class_lists(pages)
        headings = {EEPC["name_key"](row["observedName"]): row["pdfPages"][source] for row in inventory["records"]}
        bodies[source] = EEPC["extract_bodies"](pages, headings)

    def locator(row):
        card = addresses[row["observationId"]]
        return {key: card[key] for key in ("cardUrl", "eepcIndexPage", "xgeIndexPage")}

    description_rows = []
    for row in rows:
        key = EEPC["name_key"](row["observedName"])
        evidence = {}
        for source in specs:
            body = bodies[source][key]
            evidence[source] = {
                "pageRange": body["pageRange"],
                "containsCorrectedClause": has_corrected_clause(key, body["text"], clauses[key]),
            }
        description_rows.append({
            "observationId": row["observationId"], "observedName": row["observedName"],
            "potaPrintedPage": row["printedPage"], "digitalLocator": locator(row), "eepc": evidence,
        })

    list_rows = []
    for row in errata["spellListAdditions"]:
        if row["printing"] != "5th":
            raise ValueError("Unexpected printing in class-list additions")
        level = names[row["observationId"]]["level"]
        class_name = row["class"]
        title = EEPC["name_key"](row["observedName"])
        list_rows.append({
            "observationId": row["observationId"], "observedName": row["observedName"],
            "class": class_name, "level": level, "potaPrintedPage": row["printedPage"],
            "digitalLocator": locator(row), "eepcPdfPage": {"sorcerer": 13, "wizard": 14}[class_name],
            "presentInEepcClassList": {
                source: title in lists[class_name].get(level, set()) for source, lists in spell_lists.items()
            },
        })

    return {
        "schemaVersion": 1,
        "ruleset": "5e-2014",
        "targetPrinting": "5th",
        "inputSha256": {path: hashlib.sha256(raw).hexdigest() for path, raw in inputs.items()},
        "publisherSources": {"eepc": inventory["publisherSources"], "potaErrata": errata["publisherSource"]},
        "descriptionChecks": description_rows,
        "classListChecks": list_rows,
        "directPotaAppendixRead": False,
        "directXgePrintRead": False,
        "automaticRulesPatch": False,
        "textReusePermission": "not-established",
        "approvedDenominator": None,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--original", required=True, type=Path)
    parser.add_argument("--alternate", required=True, type=Path)
    parser.add_argument("--errata", required=True, type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    result = report(args.original, args.alternate, args.errata)
    if args.output:
        with args.output.open("x", encoding="utf-8", newline="\n") as out:
            json.dump(result, out, ensure_ascii=False, indent=2)
            out.write("\n")
    elif result != json.loads(OUTPUT.read_bytes()):
        raise SystemExit("Committed fifth-printing comparison differs")
    print(f"Verified {len(result['descriptionChecks'])} descriptions and {len(result['classListChecks'])} class entries")


if __name__ == "__main__":
    main()
