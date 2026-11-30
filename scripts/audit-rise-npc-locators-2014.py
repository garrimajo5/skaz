
"""Reproduce public Rise and Tyranny locators for two named NPCs."""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
from urllib.parse import urlencode

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
EDITION = runpy.run_path(str(HERE / "audit-guard-drake-source-edition-2014.py"))
FILTERS = runpy.run_path(str(HERE / "audit-remaining-bestiary-filters-2014.py"))
SITE = "https://www.dndbeyond.com"
BOOK = "Tyranny of Dragons"
OUTPUT = ROOT / "catalog/rise-npc-locators-2014.json"
REGISTER = ROOT / "catalog/scope-register-2014.json"
PREVIOUS = ROOT / "catalog/tod-npc-errata-evidence-2014.json"
ORIGINAL_APPENDIX = f"{SITE}/sources/rot/appendix-d-monsters"
ENTRIES = (
    ("Severin", "Severin", "486", "21914", "severin-query.html"),
    ("Naergoth Bladelord", "NaergothBladelord", "488", "21906", "naergoth-query.html"),
)


def evidence(raw, url=None):
    result = {"bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}
    return {"url": url, **result} if url is not None else result


def check_redirects(path, cards):
    rows = json.loads(path.read_bytes())
    expected_cards = [
        {"url": card, "status": 303,
         "target": "https://marketplace.dndbeyond.com/category/tyranny-of-dragons"}
        for card in cards
    ]
    canonical = f"{SITE}/sources/dnd/rot/appendix-d-monsters"
    expected_appendix = [
        {"url": ORIGINAL_APPENDIX, "status": 301, "target": canonical},
        {"url": canonical, "status": 307, "target": f"{SITE}/marketplace/source/rise-of-tiamat"},
    ]
    if rows != expected_cards + expected_appendix:
        raise ValueError("Public card or historical appendix redirect evidence changed")
    return rows


def build(directory):
    sources = {}
    previous_report = PREVIOUS.read_bytes().replace(b"\r\n", b"\n")
    prior = json.loads(previous_report)["sources"]
    for name, edition in [("rot-toc.html", "rot"), ("tod-toc.html", "tod")]:
        sources[name] = evidence((directory / name).read_bytes(), f"{SITE}/sources/dnd/{edition}")
        if sources[name] != prior[name]:
            raise ValueError(f"Previously verified table of contents changed: {name}")

    find_link = EDITION["HELPER"]["find_link"]
    original = EDITION["scoped_toc"](EDITION["tree"](directory / "rot-toc.html"), "Contents")
    combined = EDITION["scoped_toc"](EDITION["tree"](directory / "tod-toc.html"), "Appendix D: Monsters")
    original_appendix = find_link(original, "Appendix D: Monsters", "/sources/rot/appendix-d-monsters")
    source_rows = REGISTER.read_bytes().replace(b"\r\n", b"\n")
    observations = {r["id"]: r for r in json.loads(source_rows)["records"]}
    entries = []
    for name, anchor, old_id, card_id, filename in ENTRIES:
        row = observations[f"dndsu:bestiary:{old_id}"]
        if row["names"]["en"].casefold() != name.casefold() or row["sourceIds"] != ["106"]:
            raise ValueError(f"Historical observation changed: {name}")
        raw = (directory / filename).read_bytes()
        query = name.lower()
        url = f"{SITE}/monsters?" + urlencode({"filter-search": query, "filter-source": "102"})
        sources[filename] = evidence(raw, url)
        candidates = FILTERS["query_evidence"](raw, query, "102", BOOK)
        card = EDITION["only"](candidates, name + " filtered row")
        if card["nameMatch"] != "exact" or card["displayedPublication"] != BOOK:
            raise ValueError(f"The publisher's combined publication changed: {name}")
        if not card["cardUrl"].startswith(f"{SITE}/monsters/{card_id}-"):
            raise ValueError(f"Combined edition card ID changed: {name}")
        entries.append({
            "observation": {"id": row["id"], "names": row["names"], "sourceIds": row["sourceIds"]},
            "combinedAppendixLink": find_link(combined, name, "/sources/tod/monsters#" + anchor),
            "publicIndex": card,
            "originalStatBlockVerified": False,
            "combinedStatBlockVerified": False,
        })
    redirect_path = directory / "redirects.json"
    redirects = check_redirects(redirect_path, [row["publicIndex"]["cardUrl"] for row in entries])
    sources[redirect_path.name] = evidence(redirect_path.read_bytes())
    return {
        "schemaVersion": 1,
        "checkedOn": "2026-11-30",
        "rulesetTarget": "5e-2014",
        "originalAppendixLink": original_appendix,
        "combinedIndexFilter": "102",
        "sources": sources,
        "observedPublicRedirects": redirects,
        "entries": entries,
        "printedEquivalenceEstablished": False,
        "textReusePermission": "not-established",
        "accepted": False,
        "approvedDenominator": None,
        "inputSha256": {
            "catalog/scope-register-2014.json": evidence(source_rows)["sha256"],
            "catalog/tod-npc-errata-evidence-2014.json": evidence(previous_report)["sha256"],
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    report = build(args.directory)
    if args.write:
        OUTPUT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n",
                          encoding="utf-8", newline="\n")
    if report != json.loads(OUTPUT.read_text(encoding="utf-8")):
        raise SystemExit("Rise NPC locator evidence differs from the tracked report")
    print("Verified two original observations, two combined locators and four public redirects")
