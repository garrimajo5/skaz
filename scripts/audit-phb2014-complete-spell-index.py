"""Audit the entire PHB 2014 spell filter and its extra public digital rows."""
import argparse
import json
from pathlib import Path
import re
import runpy
from urllib.parse import quote

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
PARSERS = runpy.run_path(str(ROOT / 'scripts/audit-kwalish-spell-source-boundary-2014.py'))
Tree, only, digest, primary_metadata, spell_row = (
    PARSERS[name] for name in ('Tree', 'only', 'digest', 'primary_metadata', 'spell_row')
)
PUBLISHER = PARSERS['PUBLISHER']
METADATA, SCOPE = PARSERS['METADATA'], PARSERS['SCOPE']
SOURCE = '102'
PAGES = 19
PAIRS = {
    'Acid Arrow': "Melf's Acid Arrow",
    'Arcane Hand': "Bigby's Hand",
    "Arcanist's Magic Aura": "Nystul's Magic Aura",
    'Black Tentacles': "Evard's Black Tentacles",
    'Faithful Hound': "Mordenkainen's Faithful Hound",
    'Floating Disk': "Tenser's Floating Disk",
    'Freezing Sphere': "Otiluke's Freezing Sphere",
    'Hideous Laughter': "Tasha's Hideous Laughter",
    'Instant Summons': "Drawmij's Instant Summons",
    'Magnificent Mansion': "Mordenkainen's Magnificent Mansion",
    'Private Sanctum': "Mordenkainen's Private Sanctum",
    'Resilient Sphere': "Otiluke's Resilient Sphere",
    'Secret Chest': "Leomund's Secret Chest",
    'Telepathic Bond': "Rary's Telepathic Bond",
    'Tiny Hut': "Leomund's Tiny Hut",
}
COMPARISONS = {'sphere': "Otiluke's Resilient Sphere", 'mansion': "Mordenkainen's Magnificent Mansion"}


def key(name):
    return ' '.join(name.replace('’', "'").casefold().split())


def page(path, value, book, number=1, total=1):
    raw = path.read_bytes()
    text = raw.decode('utf-8')
    tree = Tree()
    tree.feed(text)
    found = PARSERS['SPELL_FILTERS']['parse_page'](text, value, book, number, total)
    return found, tree.root, digest(raw)


def index(folder):
    cards, pages, seen_urls = {}, [], set()
    for number in range(1, PAGES + 1):
        found, tree, sha = page(folder / f'spells-2-page-{number}.html', '2', 'players-handbook-2014', number, PAGES)
        expected = 20 if number < PAGES else 16
        if len(found) != expected:
            raise ValueError(f'Unexpected PHB 2014 row count on page {number}')
        for name, url in found:
            if key(name) in cards or url in seen_urls:
                raise ValueError('Duplicate name or address in PHB 2014: ' + name)
            fields, timing = primary_metadata(spell_row(tree, name, url))
            cards[key(name)] = {'name': name, 'cardUrl': url, 'indexFields': fields, 'indexTiming': timing}
            seen_urls.add(url)
        pages.append({'page': number, 'url': PARSERS['SPELL_FILTERS']['url_for']('2', number),
                      'sha256': sha, 'rowCount': len(found)})
    return cards, pages


def srd_locations(path):
    if digest(path.read_bytes()) != PARSERS['SRD_SHA']:
        raise ValueError('Expected the pinned CC copy of SRD 5.1')
    pages = [key(page.extract_text()) for page in PdfReader(path).pages]
    headings = {}
    for name in PAIRS:
        pattern = re.compile(r'\b' + re.escape(key(name)) + r'\s+\d(?:st|nd|rd|th)[-\s\u00ad\u2010\u2011]+level \w+')
        matches = [number for number, text in enumerate(pages, 1) if pattern.search(text)]
        headings[name] = only(matches, 'one exact SRD heading for ' + name)
    if len(pages) != 403:
        raise ValueError('Unexpected SRD page count')
    return {'url': PARSERS['SRD_URL'], 'sha256': PARSERS['SRD_SHA'], 'pages': len(pages),
            'genericHeadingPages': headings}


def comparison_2024(folder, label, name, original):
    found, tree, sha = page(folder / f'phb2024-{label}.html', '145', 'players-handbook')
    query = only(tree.find(lambda n: n.tag == 'input' and n.attrs.get('id') == 'filter-search'), '2024 exact name filter')
    if len(found) != 1 or found[0][0] != name or query.attrs.get('value') != name:
        raise ValueError('Unexpected result in the selected PHB 2024 name filter: ' + name)
    url = found[0][1]
    if url == original['cardUrl']:
        raise ValueError('Expected a separate digital card for 2024: ' + name)
    fields, timing = primary_metadata(spell_row(tree, name, url))
    return {'name': name, 'cardUrl2014': original['cardUrl'], 'cardUrl2024': url,
            'indexFields2014': original['indexFields'], 'indexFields2024': fields,
            'indexTiming2024': timing, 'url': PUBLISHER + '/spells?filter-source=145&filter-search=' + quote(name),
            'sha256': sha, 'inApprovedScope': False}


def report(folder, srd, date):
    texts = {file: (ROOT / file).read_text(encoding='utf-8') for file in (SCOPE, METADATA)}
    rows = [row for row in json.loads(texts[SCOPE])['records'] if row['section'] == 'spells' and SOURCE in row['sourceIds']]
    scope = {key(row['names']['en']): row for row in rows}
    previous = {row['pageId']: row['fields'] for row in json.loads(texts[METADATA])['records'] if SOURCE in row['sourceIds']}
    cards, pages = index(folder)
    generic_keys = {key(name) for name in PAIRS}
    if len(rows) != len(scope) or len(scope) != 361 or cards.keys() != scope.keys() | generic_keys or (
        scope.keys() & generic_keys
    ):
        raise ValueError('Expected 361 matched observations and 15 separate digital rows')
    if previous.keys() != {row['id'] for row in rows}:
        raise ValueError('The saved projection has a different set of observations')

    matched = {}
    for spelling, observed in scope.items():
        card = cards[spelling]
        if card['indexFields'] != previous[observed['id']]:
            raise ValueError('Public spell metadata differs from the saved projection: ' + card['name'])
        matched[observed['id']] = card['cardUrl']

    raw_routes = (folder / 'route-receipts.json').read_bytes()
    receipts = json.loads(raw_routes.decode('utf-8-sig'))
    routes = {route['requestedUrl']: route for route in receipts}
    paired_urls = {cards[key(name)]['cardUrl'] for name in set(PAIRS) | set(PAIRS.values())}
    if len(routes) != len(receipts) or routes.keys() != paired_urls:
        raise ValueError('The receipt set does not match the thirty distinct paired cards')
    if any(route['bodyRead'] is not False for route in receipts):
        raise ValueError('Expected paired routes without reading card bodies')

    srd_index = srd_locations(srd)
    pairs = []
    for generic, named in PAIRS.items():
        generic_card, named_card = cards[key(generic)], cards[key(named)]
        if generic_card['indexFields'] != named_card['indexFields']:
            raise ValueError('The tested metadata of the title pair diverged: ' + generic)
        generic_route, named_route = routes[generic_card['cardUrl']], routes[named_card['cardUrl']]
        if (generic_route['status'], generic_route['redirectUrl']) != (200, '') or (
            named_route['status'], named_route['redirectUrl']
        ) != (303, 'https://marketplace.dndbeyond.com/category/players-handbook'):
            raise ValueError('Unexpected public or named-card access route: ' + generic)
        pairs.append({'genericCard': {**generic_card, 'access': generic_route},
                      'namedCard': {**named_card, 'access': named_route},
                      'namedObservationId': scope[key(named)]['id'],
                      'srdGenericHeadingPage': srd_index['genericHeadingPages'][generic],
                      'rulesIdentityEstablished': False})
    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014', 'sourceId': SOURCE,
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'publisherIndex': {'url': PUBLISHER + '/spells?filter-source=2', 'rowCount': len(cards), 'pages': pages},
        'matchedObservationCards': matched, 'additionalDigitalRows': pairs, 'srd': srd_index,
        'routeReceiptsSha256': digest(raw_routes),
        'comparison2024': [comparison_2024(folder, label, name, cards[key(name)]) for label, name in COMPARISONS.items()],
        'fullCardTextReviewed': False, 'printedVersionsEquivalent': None,
        'reusePermissionForNamedPublisherText': 'not-established', 'approvedDenominator': None,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture_directory', type=Path)
    parser.add_argument('srd', type=Path)
    parser.add_argument('--checked-on', required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if args.output.resolve().is_relative_to(args.capture_directory.resolve()) or args.output.resolve() == args.srd.resolve():
        parser.error('Output must stay separate from the captured files')
    result = report(args.capture_directory, args.srd, args.checked_on)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
    print('361 PHB observations, 15 extra public rows and two separate 2024 IDs verified')


if __name__ == '__main__':
    main()
