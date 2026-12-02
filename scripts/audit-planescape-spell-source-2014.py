"""Audit the two Planescape spell listings and named chapter anchors."""
import argparse
import json
from pathlib import Path
import re
import runpy

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
PARSERS = runpy.run_path(str(ROOT / 'scripts/audit-kwalish-spell-source-boundary-2014.py'))
Tree, only, clean, digest, primary_metadata, spell_row = (
    PARSERS[name] for name in ('Tree', 'only', 'clean', 'digest', 'primary_metadata', 'spell_row')
)
PUBLISHER = PARSERS['PUBLISHER']
METADATA, SCOPE = PARSERS['METADATA'], PARSERS['SCOPE']
SOURCE = '205'
BOOK = 'planescape-adventures-in-the-multiverse'
INDEX = PUBLISHER + '/spells?filter-source=114'
TOC = PUBLISHER + '/sources/dnd/paitm/sato'
CHAPTER = '/sources/paitm/sato/character-options'
MARKET = 'https://marketplace.dndbeyond.com'
FRAGMENTS = {'Spells': 'Spells', 'Gate Seal': 'GateSeal', 'Warp Sense': 'WarpSense'}
GATE_HEADING = re.compile(r'\bgate 9th[-\s\u00ad\u2010\u2011]+level conjuration\b')


def tree_for(raw):
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    return tree.root


def search_srd(path, names):
    if digest(path.read_bytes()) != PARSERS['SRD_SHA']:
        raise ValueError('Expected the pinned CC copy of SRD 5.1')
    pages = [' '.join(page.extract_text().casefold().split()) for page in PdfReader(path).pages]
    control = [i for i, text in enumerate(pages, 1) if GATE_HEADING.search(text)]
    if len(pages) != 403 or control != [148]:
        raise ValueError('The Gate control or SRD page count changed')
    matches = {name: [i for i, text in enumerate(pages, 1) if name.casefold() in text] for name in names}
    if any(matches.values()):
        raise ValueError('An audited spell name was found in the SRD and needs review')
    return {'url': PARSERS['SRD_URL'], 'sha256': PARSERS['SRD_SHA'], 'pages': len(pages),
            'gateHeadingPage': control[0], 'exactNamePages': matches}


def report(folder, srd, date):
    texts = {file: (ROOT / file).read_text(encoding='utf-8') for file in (SCOPE, METADATA)}
    rows = [row for row in json.loads(texts[SCOPE])['records'] if row['section'] == 'spells' and SOURCE in row['sourceIds']]
    scope = {row['names']['en'].casefold(): row for row in rows}
    previous = {row['pageId']: row['fields'] for row in json.loads(texts[METADATA])['records'] if SOURCE in row['sourceIds']}
    raw_index = (folder / 'spells-114-page-1.html').read_bytes()
    listings = PARSERS['SPELL_FILTERS']['parse_page'](raw_index.decode('utf-8'), '114', BOOK, 1, 1)
    if len(listings) != 2 or len(rows) != 2 or scope.keys() != {name.casefold() for name, _ in listings}:
        raise ValueError('Unexpected pair of published Planescape spell observations')
    if previous.keys() != {row['id'] for row in rows}:
        raise ValueError('The saved projection has a different set of observations')

    raw_toc = (folder / 'planescape-toc.html').read_bytes()
    toc = tree_for(raw_toc)
    locators = {}
    for label, fragment in FRAGMENTS.items():
        href = CHAPTER + '#' + fragment
        entry = only(toc.find(lambda n: n.tag == 'a' and clean(n) == label and n.attrs.get('href') == href),
                     'Planescape contents locator for ' + label)
        locators[label] = PUBLISHER + entry.attrs['href']
    chapter_urls = [PUBLISHER + CHAPTER, TOC + '/character-options',
                    PUBLISHER + '/marketplace/sourcebooks/' + BOOK + '-digital']
    raw_routes = (folder / 'planescape-receipts.json').read_bytes()
    receipts = json.loads(raw_routes.decode('utf-8-sig'))
    routes = {route['requestedUrl']: route for route in receipts}
    if len(routes) != len(receipts) or routes.keys() != {url for _, url in listings} | set(chapter_urls):
        raise ValueError('Unexpected Planescape receipt set')
    if any(route['bodyRead'] is not False for route in receipts):
        raise ValueError('Expected routes without reading the full card or chapter')
    chapter_routes = [routes[url] for url in chapter_urls]
    if [(r['status'], r['redirectUrl']) for r in chapter_routes] != [
        (301, chapter_urls[1]), (307, chapter_urls[2]), (301, MARKET + '/sourcebooks/' + BOOK + '-digital'),
    ]:
        raise ValueError('Unexpected Sigil and the Outlands chapter route')

    display = tree_for(raw_index)
    spells = []
    for name, url in listings:
        observed = scope[name.casefold()]
        node = spell_row(display, name, url)
        facts, timing = primary_metadata(node)
        if facts != previous[observed['id']]:
            raise ValueError('Index facts disagree with the original observation: ' + name)
        area = None
        if name == 'Gate Seal':
            cell = only(node.find(lambda n: n.has('spell-range')), 'Gate Seal range')
            only(cell.find(lambda n: n.tag == 'i' and n.has('i-aoe-cube')), 'Gate Seal cube icon')
            if timing['range'] != '60 ft. (30 ft. )':
                raise ValueError('Unexpected Gate Seal public range or area')
            area = {'shape': 'cube', 'feet': 30}
        route = routes[url]
        if (route['status'], route['redirectUrl']) != (303, MARKET + '/category/' + BOOK):
            raise ValueError('Unexpected Planescape card route: ' + name)
        spells.append({'name': name, 'observationId': observed['id'], 'cardUrl': url, 'indexFields': facts,
                       'indexTiming': timing, 'indexArea': area, 'tocLocator': locators[name], 'access': route})
    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014', 'sourceId': SOURCE,
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'baseIndex': {'url': INDEX, 'sha256': digest(raw_index), 'rowCount': len(spells)},
        'toc': {'url': TOC, 'sha256': digest(raw_toc), 'locator': locators['Spells'], 'routes': chapter_routes},
        'routeReceiptsSha256': digest(raw_routes), 'spells': spells,
        'srd': search_srd(srd, [spell['name'] for spell in spells]),
        'printedVersionEstablished': False, 'fullSpellTextReviewed': False,
        'reusePermission': 'not-established', 'approvedDenominator': None,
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
    print('Two Planescape spell listings, three contents locators and the Gate SRD control verified')


if __name__ == '__main__':
    main()
