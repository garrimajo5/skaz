"""Reconcile captured public D&D Beyond filters with the pinned 5e14 spell index."""
import argparse
from collections import defaultdict
import hashlib
import html
import json
from pathlib import Path
import re
import runpy
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
PARSER = runpy.run_path(str(ROOT / "scripts/audit-xge-eepc-spell-locators.py"))
ORIGIN = PARSER["ORIGIN"]
OUTPUT = ROOT / "catalog/publisher-spell-filter-coverage-2014.json"
PINNED = "catalog/dndsu-spell-index-metadata.json"
PHB = "catalog/d07-phb2014-complete-spell-index.json"
GAPS = "catalog/spell-catalog-gap-2014.json"
XGE = "catalog/xge-eepc-spell-locators-2014.json"
SOURCES = (
    1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 13, 14, 15, 25, 26, 27, 28, 33, 34, 35, 36, 37,
    38, 40, 41, 43, 44, 47, 48, 49, 50, 51, 52, 54, 55, 56, 57, 59, 60, 61, 62, 66, 67,
    68, 69, 79, 80, 81, 83, 85, 87, 89, 90, 91, 93, 94, 95, 101, 102, 103, 104, 105, 109,
    110, 112, 113, 114, 115, 116, 121, 122, 124, 125, 126, 128, 129, 132, 135, 136, 137,
)
SELECT = re.compile(r'<select\b[^>]*\bid="filter-source"[^>]*>(.*?)</select>', re.S)
OPTION = re.compile(r'<option\b([^>]*?)>([^<]*)</option>', re.S)
LISTING = re.compile(r'<ul class="listing listing-rpgspell rpgspell-listing"[^>]*>(.*?)<div class="listing-footer">', re.S)


def digest(blob):
    return hashlib.sha256(blob).hexdigest()


def publisher_id(url):
    address = urlsplit(url)
    match = re.fullmatch(r"/spells/(\d+)-[a-z0-9-]+", address.path)
    if not match or address.scheme != "https" or address.netloc != "www.dndbeyond.com":
        raise ValueError(f"Invalid publisher spell URL: {url}")
    return match[1]


def selected_book(text, source):
    select = SELECT.search(text)
    options = [
        (attrs, html.unescape(title.strip()))
        for attrs, title in OPTION.findall(select[1] if select else "")
        if 'selected="selected"' in attrs
    ]
    if len(options) != 1:
        raise ValueError(f"Expected one selected source option for {source}")
    attrs, title = options[0]
    slug = re.search(r'\bid="filter-source-([^"]+)"', attrs)
    if not slug or not title or not re.search(rf'\bvalue="{source}"', attrs):
        raise ValueError(f"Unexpected selected source for {source}")
    return slug[1], title


def read_book(folder, source):
    rows = {}
    pages = []
    book = None
    for number in range(1, 25):
        raw = (folder / f"{source}-{number}.html").read_bytes()
        text = raw.decode("utf-8")
        selected = selected_book(text, source)
        if book is not None and selected != book:
            raise ValueError(f"Source label changed on page {number} of {source}")
        book = selected
        has_next = bool(re.search(r'<a href="[^"]+" rel="next"', text))
        cards = PARSER["parse_page"](text, str(source), book[0], number, number + int(has_next))
        listing = LISTING.search(text)
        empty_marker = listing and 'class="alert no-results"' in listing[1]
        if not listing or bool(cards) == bool(empty_marker) or (not cards and (number > 1 or has_next)):
            raise ValueError(f"Inconsistent spell listing for {source} page {number}")
        for title, url in cards:
            card = publisher_id(url)
            if card in rows:
                raise ValueError(f"Repeated publisher ID {card} in source {source}")
            rows[card] = title
        pages.append({
            "number": number,
            "rows": len(cards),
            "sha256": digest(raw),
        })
        if not has_next:
            break
    else:
        raise ValueError(f"Page limit exceeded for source {source}")
    return {
        "filterValue": source,
        "filterOptionId": "filter-source-" + book[0],
        "selectedTitle": book[1],
        "url": PARSER["url_for"](str(source), 1),
        "rows": len(rows),
        "pages": pages,
    }, rows


def reconcile(captures, receipts):
    observations = {item["pageId"]: item for item in receipts[PINNED]["records"]}
    phb = receipts[PHB]
    pairs = list(phb["matchedObservationCards"].items())
    pairs.extend((item["id"], item["publisher"]["url"]) for item in receipts[GAPS]["missing"])
    pairs.extend((item["observationId"], item["cardUrl"]) for item in receipts[XGE]["records"])
    by_url = defaultdict(set)
    for observation, url in pairs:
        if observation not in observations:
            raise ValueError(f"Unpinned observation: {observation}")
        by_url[publisher_id(url)].add(observation)
    generic_rows = {
        publisher_id(item["genericCard"]["cardUrl"]): item
        for item in phb["additionalDigitalRows"]
    }
    by_card = defaultdict(list)
    for source, rows in captures:
        for card, title in rows.items():
            by_card[card].append({"source": source, "title": title})
    matched = set()
    paired = []
    unresolved = []
    for card, listings in sorted(by_card.items(), key=lambda item: int(item[0])):
        exact = sorted(by_url.get(card, ()))
        former = generic_rows.get(card)
        if len(exact) == 1 and not former:
            matched.add(exact[0])
        elif not exact and former:
            paired.append({
                "genericPublisherId": card,
                "namedPublisherId": publisher_id(former["namedCard"]["cardUrl"]),
                "namedObservationId": former["namedObservationId"],
                "rulesIdentityEstablished": former["rulesIdentityEstablished"],
            })
        else:
            unresolved.append({"publisherId": card, "observations": exact, "publicListings": listings})
    unmatched = [
        {
            "observationId": key,
            "level": row["fields"]["level"],
            "sourceIds": row["sourceIds"],
        }
        for key, row in observations.items() if key not in matched
    ]
    return {
        "uniquePublisherCards": len(by_card),
        "exactPublisherCards": len(by_card) - len(paired) - len(unresolved),
        "exactPinnedObservations": len(matched),
        "exactPinnedObservationsThroughFifth": sum(observations[oid]["fields"]["level"] <= 5 for oid in matched),
        "pairedGenericPublisherCards": paired,
        "unresolvedPublisherCards": unresolved,
        "pinnedWithoutExactListing": unmatched,
    }


def build(folder, checked_on):
    raw_inputs = {name: (ROOT / name).read_bytes() for name in (PINNED, PHB, GAPS, XGE)}
    books = [read_book(folder, source) for source in SOURCES]
    book_records = [metadata for metadata, _ in books]
    same_cards = defaultdict(list)
    for record, rows in books:
        if rows:
            same_cards[frozenset(rows)].append(record["filterValue"])
    return {
        "schemaVersion": 1,
        "checkedOn": checked_on,
        "rulesetScope": "5e-2014-publication-candidates",
        "scope": "Selected public publisher spell filters, not a catalog of book contents",
        "approvedDenominator": None,
        "fullBookTextsChecked": False,
        "inputSha256": {name: digest(raw.replace(b"\r\n", b"\n")) for name, raw in raw_inputs.items()},
        "sourceFilters": book_records,
        "summary": {
            "sourceFilters": len(book_records),
            "pages": sum(len(book["pages"]) for book in book_records),
            "emptyFilters": sum(book["rows"] == 0 for book in book_records),
            "rowOccurrences": sum(book["rows"] for book in book_records),
            "identicalNonemptyFilters": [group for group in same_cards.values() if len(group) > 1],
            **reconcile(
                [(record["filterValue"], rows) for record, rows in books],
                {name: json.loads(raw) for name, raw in raw_inputs.items()},
            ),
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture_directory", type=Path)
    parser.add_argument("--checked-on", required=True, help="Local date of capture (YYYY-MM-DD)")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    result = json.dumps(build(args.capture_directory, args.checked_on), ensure_ascii=False, indent=2) + "\n"
    if args.check:
        if args.output.read_text(encoding="utf-8") != result:
            raise SystemExit("Committed publisher filter report differs from the captures")
    else:
        args.output.write_text(result, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
