"""Check the exact PotA future-printing notes against the pinned EEPC PDFs."""

import argparse
import json
from pathlib import Path
import re
import runpy

ROOT = Path(__file__).resolve().parents[1]
FIFTH = runpy.run_path(str(Path(__file__).with_name("audit-eepc-pota-fifth-printing.py")))
EEPC = FIFTH["EEPC"]
OUTPUT = ROOT / "catalog/eepc-pota-future-printing-comparison-2014.json"

# Indexes identify quotes inside each exact publisher note. Other checks refer
# to an explicitly identified field or damage value in that same note.
CHECKS = {
    "abi-dalzim's horrid wilting": (("damage", "dice", 0), ("plants", "quote", 0)),
    "bones of the earth": (("clearing-time", "quote", 0),),
    "catapult": (("range", "range", 0),),
    "control winds": (("weapon-attack-disadvantage", "quote", 1),),
    "create bonfire": (("entry-trigger", "quote", 1), ("ignition", "quote", 2)),
    "dust devil": (("failed-save-damage-and-push", "quote", 0),),
    "earthbind": (("safe-descent", "quote", 1),),
    "earth tremor": (("range", "range", 0), ("clearing-time", "quote", 0)),
    "ice knife": (("burst-targets", "quote", 0),),
    "immolation": (("initial-damage", "dice", 0), ("subsequent-damage", "dice", 1), ("ash", "quote", 0)),
    "investiture of stone": (("resistance", "quote", 0),),
    "magic stone": (("recast-ends-previous", "quote", 0),),
    "pyrotechnics": (("flame-size", "quote", 0),),
    "thunderclap": (("range", "range", 0), ("affected-creatures", "quote", 0)),
    "tidal wave": (("water-disappears", "quote", 0),),
    "transmute rock": (("duration", "duration", 0), ("save-and-breaking", "quote", 1)),
    "vitriolic sphere": (("burst-shape", "quote", 0), ("failed-save-damage", "quote", 1)),
    "watery sphere": (
        ("radius", "radius", 0), ("initial-saves", "quote", 0),
        ("repeat-save", "quote", 1), ("over-capacity-prefix", "quote", 2),
        ("per-turn-limit-removed", "removed", 3), ("water-disappears", "quote", 4),
    ),
}


def comparable(text):
    text = re.sub(r"(?<=\w)\s+-\s+(?=\w)", "", text)
    return re.sub(r"\s+", "", text).casefold().replace("\u2019", "'").replace("\ufffd", "'")


def compare_change(notice, body, method, index):
    quotes = re.findall(r"\u201c([^\u201d]+)\u201d", notice)
    if method in {"quote", "removed"}:
        wanted = comparable(quotes[index].removesuffix(". . .").rstrip(" ."))
        if not wanted:
            raise ValueError("Empty errata phrase")
        present = wanted in comparable(body)
        return present if method == "quote" else not present
    if method == "dice":
        wanted = re.findall(r"\b\d+d\d+\b", notice)[index]
        return bool(re.search(rf"(?<!\w){re.escape(wanted)}(?!\w)", body))
    if method in {"range", "radius"}:
        wanted = re.findall(r"\b(\d+) feet\b", notice)[index]
        if method == "radius":
            return f"{wanted}-footradius" in comparable(body)
        actual = re.search(r"\bRange:\s*(.*?)\s*Components:", body)
        if not actual:
            raise ValueError("Cannot locate the range field")
        return comparable(actual[1]) == wanted + "feet"
    if method == "duration":
        actual = re.search(r"\bDuration:\s*(.*)", body)
        if not actual:
            raise ValueError("Cannot locate the duration field")
        return comparable(actual[1]).startswith(comparable(quotes[index].rstrip(".")))
    raise ValueError("Unknown note check: " + method)


def report(original, alternate, errata_pdf):
    files = (FIFTH["INVENTORY"], FIFTH["ERRATA"], FIFTH["DIGITAL"])
    inputs = {path: (ROOT / path).read_bytes() for path in files}
    inventory, errata, digital = (json.loads(inputs[path]) for path in files)
    locator = {row["observationId"]: row for row in digital["records"] if row["eepcIndexPage"] is not None}
    sources = {row["id"]: row for row in inventory["publisherSources"]}
    pota = EEPC["read_pdf"](errata_pdf, {**errata["publisherSource"], "id": "pota-v1.5"})
    clauses = FIFTH["description_clauses"](pota, "future")
    target = [row for row in errata["descriptionErrata"] if "future" in row["printings"]]
    if clauses.keys() != CHECKS.keys() or clauses.keys() != {EEPC["name_key"](row["observedName"]) for row in target}:
        raise ValueError("Future-printing clauses, checks and PotA inventory do not agree")

    bodies = {}
    for source, pdf in (("ee2015", original), ("ee2016", alternate)):
        pages = EEPC["read_pdf"](pdf, sources[source])
        headings = {EEPC["name_key"](row["observedName"]): row["pdfPages"][source] for row in inventory["records"]}
        bodies[source] = EEPC["extract_bodies"](pages, headings)

    records = []
    for row in target:
        spell = EEPC["name_key"](row["observedName"])
        evidence = {source: entries[spell] for source, entries in bodies.items()}
        records.append({
            "observationId": row["observationId"],
            "observedName": row["observedName"],
            "potaPrintedPage": row["printedPage"],
            "digitalLocator": {key: locator[row["observationId"]][key]
                               for key in ("cardUrl", "eepcIndexPage", "xgeIndexPage")},
            "eepcPageRanges": {source: body["pageRange"] for source, body in evidence.items()},
            "checks": [{
                "change": change,
                "matches": {source: compare_change(clauses[spell], body["text"], method, index)
                            for source, body in evidence.items()},
            } for change, method, index in CHECKS[spell]],
        })

    return {
        "schemaVersion": 1,
        "ruleset": "5e-2014",
        "targetPrinting": "future",
        "inputSha256": {path: EEPC["digest"](raw) for path, raw in inputs.items()},
        "publisherSources": {"eepc": inventory["publisherSources"], "potaErrata": errata["publisherSource"]},
        "records": records,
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
        raise SystemExit("Committed future-printing comparison differs")
    num_checks = sum(len(row["checks"]) for row in result["records"])
    print(f"Verified {num_checks} change checks across {len(result['records'])} descriptions")


if __name__ == "__main__":
    main()
