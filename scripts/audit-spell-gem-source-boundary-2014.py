"""Verify the official Spell Gem index and source links without reading locked rules."""
import argparse
import json
from pathlib import Path
import runpy

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
ADVENTURES = runpy.run_path(str(ROOT / 'scripts/audit-adventure-item-indexes-2014.py'))
digest, read_page, Tree, only, clean = (ADVENTURES[k] for k in ('digest', 'read_page', 'Tree', 'only', 'clean'))
PUBLISHER = 'https://www.dndbeyond.com'
APPENDIX_LOOKUP = PUBLISHER + '/compendium/adventures/oota/appendix-b-magic-items'
SOURCE_PRODUCT = 'https://marketplace.dndbeyond.com/adventures/SRC-00009'
CARD_PRODUCT = 'https://marketplace.dndbeyond.com/category/SRC-00009'
ERRATA = 'https://media.wizards.com/2017/dnd/downloads/OotA-Errata.pdf'
BOUNDARY = 'catalog/d07-adventure-item-index-boundary-2014.json'
SCOPE = 'catalog/scope-register-2014.json'
DMG_PRODUCT = 'https://marketplace.dndbeyond.com/category/dungeon-masters-guide'


def report(folder, date):
    base = (ROOT / BOUNDARY).read_text(encoding='utf-8')
    imr = json.loads(base)['sources']['161']['rows']
    prior_rows = {row['itemId']: row for row in imr if row['relationship'] == 'spell-gem-family'}

    index, rows = read_page(folder, '9', 1, 1, 'Out of the Abyss', 'out-of-the-abyss')
    indexed_gems = [row for row in rows if row['name'] == 'Spell Gem' or row['name'].startswith('Spell Gem (')]
    if len(indexed_gems) != 11 or {row['itemId'] for row in indexed_gems} != prior_rows.keys():
        raise ValueError('The two source filters disagree on which digital IDs belong to Spell Gem')
    if len(rows) != len({row['cardUrl'] for row in rows}):
        raise ValueError('Publisher listing repeats a card')

    receipt_list = json.loads((folder / 'additional-route-receipts.json').read_text(encoding='utf-8-sig'))
    new_receipts = {row['requestedUrl']: row for row in receipt_list}
    if len(new_receipts) != len(receipt_list) or any(row['bodyRead'] is not False for row in receipt_list):
        raise ValueError('Incomplete or ambiguous route receipt')
    for row in indexed_gems:
        previous = prior_rows[row['itemId']]
        if any(previous[key] != value for key, value in row.items()):
            raise ValueError(f'Publisher metadata differs between the two filters: {row["name"]}')
        card = previous.get('cardAccess')
        if card is None:
            card = new_receipts.pop(row['cardUrl'])
        if card['status'] != 303 or card['redirectUrl'] != CARD_PRODUCT or card['bodyRead'] is not False:
            raise ValueError(f'Unexpected Spell Gem route: {row["name"]}')
        row['access'] = {key: card[key] for key in ('status', 'redirectUrl', 'bodyRead')}

    raw = (folder / 'oota-contents.html').read_bytes()
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    appendix = only(tree.root.find(lambda n: n.tag == 'a' and clean(n) == 'Appendix B: Magic Items'), 'appendix title')
    url = appendix.attrs['href']
    if url != APPENDIX_LOOKUP:
        raise ValueError('The appendix heading points to a new source')
    chain = []
    while url in new_receipts and len(chain) < 6:
        receipt = new_receipts.pop(url)
        if receipt['status'] not in (301, 302, 307):
            raise ValueError('Unexpected public appendix access status')
        chain.append(receipt)
        url = receipt['redirectUrl']
    if url != SOURCE_PRODUCT or new_receipts:
        raise ValueError('The appendix route did not reach the expected product')

    errata = folder / 'oota-errata.pdf'
    normalized = [' '.join(page.extract_text().casefold().split()) for page in PdfReader(errata).pages]
    if len(normalized) != 1 or 'version 1.1' not in normalized[0] or 'out of the abyss' not in normalized[0]:
        raise ValueError('Unexpected official errata version')
    hit_pages = [i for i, text in enumerate(normalized, 1) if 'spell gem' in text or 'appendix b' in text]
    if hit_pages:
        raise ValueError('The official errata contains a new Spell Gem or appendix correction to review')

    scope_input = (ROOT / SCOPE).read_text(encoding='utf-8')
    scope_rows = json.loads(scope_input)['records']
    scope_names = ADVENTURES['observed_names'](scope_rows)
    direct_matches = {'dndsu:items:2373'}
    other = [row for row in rows if row['itemId'] not in prior_rows]
    other_receipt_list = json.loads((folder / 'other-item-route-receipts.json').read_text(encoding='utf-8-sig'))
    other_routes = {row['requestedUrl']: row for row in other_receipt_list}
    if len(other_routes) != len(other_receipt_list) or set(other_routes) != {row['cardUrl'] for row in other}:
        raise ValueError('Additional Out of the Abyss route receipts do not cover the other index items')
    for row in other:
        matched = only(scope_names[ADVENTURES['key'](row['name'])], row['name'] + ' reference name')
        source_ids = matched['sourceIds']
        if source_ids == ['129']:
            destination = CARD_PRODUCT
            direct_matches.add(matched['id'])
        elif source_ids == ['101']:
            destination = DMG_PRODUCT
        else:
            raise ValueError(f'Additional item has an unreviewed source: {row["name"]}')
        route = other_routes[row['cardUrl']]
        if route['status'] != 303 or route['bodyRead'] is not False or route['redirectUrl'] != destination:
            raise ValueError(f'Additional item route disagrees with the reference: {row["name"]}')
        row['exactNameObservation'] = matched
        row['access'] = {key: route[key] for key in ('status', 'redirectUrl', 'bodyRead')}

    unmatched = [{'id': row['id'], 'name': row['names']['en']} for row in scope_rows
                 if row['section'] == 'items' and '129' in row['sourceIds'] and row['id'] not in direct_matches]
    if unmatched != [{'id': 'dndsu:items:2374', 'name': 'Gravenhollow Compass Ring'}]:
        raise ValueError('The unlocated Out of the Abyss reference set changed')

    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014',
        'sourceId': '129', 'referenceObservation': 'dndsu:items:2373',
        'inputSha256': {BOUNDARY: digest(base.encode()), SCOPE: digest(scope_input.encode())}, 'index': index,
        'toc': {'url': PUBLISHER + '/sources/dnd/oota', 'sha256': digest(raw), 'appendixRedirects': chain},
        'errata': {'url': ERRATA, 'sha256': digest(errata.read_bytes()), 'version': '1.1', 'pages': len(normalized),
                   'spellGemOrAppendixBPages': hit_pages},
        'rows': indexed_gems, 'otherIndexRows': other, 'unlocatedReferenceNames': unmatched,
        'fullAppendixReviewed': False, 'exactPrintVersion': 'unverified',
        'reusePermission': 'not-established', 'catalogId': None, 'approvedDenominator': None,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture_directory', type=Path)
    parser.add_argument('--checked-on', required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if args.output.resolve().is_relative_to(args.capture_directory.resolve()):
        parser.error('Output must stay separate from the captured files')
    result = report(args.capture_directory, args.checked_on)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
    print(f"{len(result['rows'])} shared Spell Gem IDs; all these card routes lead to Out of the Abyss")


if __name__ == '__main__':
    main()
