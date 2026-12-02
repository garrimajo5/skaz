"""Audit unresolved PHB 2014 spells by circle against two separate publisher views."""
import argparse
import json
from pathlib import Path
import re
import runpy
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
PAGES = runpy.run_path(str(ROOT / 'scripts/audit-phb2014-complete-spell-index.py'))
PARSERS = PAGES['PARSERS']
Tree, only, clean, digest, primary_metadata, spell_row = (
    PARSERS[name] for name in ('Tree', 'only', 'clean', 'digest', 'primary_metadata', 'spell_row')
)
PUBLISHER = PAGES['PUBLISHER']
GAP = 'catalog/d07-phb2014-srd-spell-gap.json'
INDEX = 'catalog/d07-phb2014-complete-spell-index.json'
ERRATA = PUBLISHER + '/sources/dnd/sae/players-handbook-2014'
BOOK_ROUTE = 'https://marketplace.dndbeyond.com/category/players-handbook'
CONTROLS = ['Twinned Spell (p. 102)', 'Wizard Spells (p. 211)', 'Moonbeam (p. 261)']


def query_capture(folder, filename, value, book, name):
    found, tree, sha = PAGES['page'](folder / filename, value, book)
    field = only(tree.find(lambda n: n.tag == 'input' and n.attrs.get('id') == 'filter-search'), 'spell name query')
    query = field.attrs.get('value', '')
    if PAGES['key'](query) != PAGES['key'](name):
        raise ValueError('The selected filter did not use the requested name: ' + name)
    exact = [(title, url) for title, url in found if PAGES['key'](title) == PAGES['key'](name)]
    if len(exact) > 1:
        raise ValueError('The name query yields several exact cards: ' + name)
    url = PUBLISHER + '/spells?filter-source=' + value + '&filter-search=' + quote(query)
    return exact, tree, {'url': url, 'sha256': sha, 'query': query,
                         'otherTitles': [title for title, _ in found if PAGES['key'](title) != PAGES['key'](name)]}


def errata_scope(path, names):
    raw = path.read_bytes()
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    canonical = only(tree.root.find(lambda n: n.tag == 'link' and n.attrs.get('rel') == 'canonical'), 'PHB errata canonical')
    article = only(tree.root.find(lambda n: n.tag == 'article' and n.has('p-article')), 'PHB errata article')
    if canonical.attrs.get('href') != ERRATA:
        raise ValueError('Expected the official PHB 2014 errata page')
    headings, mentions, direct = set(), {name: [] for name in names}, {name: [] for name in names}
    heading = ''
    patterns = {name: re.compile(r'\b' + re.escape(PAGES['key'](name)) + r'\b') for name in names}
    for node in article.find(lambda n: n.tag in ('h2', 'h3', 'p', 'li')):
        text = clean(node)
        if node.tag in ('h2', 'h3'):
            heading = text
            headings.add(heading)
        normalized = PAGES['key'](text)
        for name, pattern in patterns.items():
            if not pattern.search(normalized) or not heading:
                continue
            hits = direct[name] if node.tag in ('h2', 'h3') else mentions[name]
            if heading not in hits:
                hits.append(heading)
    if not set(CONTROLS).issubset(headings):
        raise ValueError('Expected the controlled PHB errata article')
    mentions = {name: [heading for heading in values if heading not in direct[name]] for name, values in mentions.items()}
    return {'url': ERRATA, 'sha256': digest(raw), 'controls': CONTROLS,
            'directSpellHeadings': {name: hits for name, hits in direct.items() if hits},
            'mentionsInOtherHeadings': {name: hits for name, hits in mentions.items() if hits}}


def phb_pages(folder, phb, selected):
    name_by_url = {row['cardUrl']: row['name'] for row in selected}
    found = {}
    for number in range(1, PAGES['PAGES'] + 1):
        path = folder / f'spells-2-page-{number}.html'
        if not path.exists():
            continue
        cards, tree, sha = PAGES['page'](path, '2', 'players-handbook-2014', number, PAGES['PAGES'])
        if sha != phb['publisherIndex']['pages'][number - 1]['sha256']:
            raise ValueError(f'PHB 2014 page {number} no longer matches the complete audit')
        for title, url in cards:
            if url not in name_by_url:
                continue
            if PAGES['key'](title) != PAGES['key'](name_by_url[url]) or url in found:
                raise ValueError('Unexpected named PHB 2014 card: ' + title)
            fields, timing = primary_metadata(spell_row(tree, title, url))
            found[url] = {'name': title, 'cardUrl': url, 'indexPage': number,
                          'sha256': sha, 'fields': fields, 'timing': timing}
    if found.keys() != name_by_url.keys():
        raise ValueError('Missing anchored PHB 2014 pages for this circle')
    return found


def report(folder, date, levels):
    texts = {file: (ROOT / file).read_text(encoding='utf-8') for file in (GAP, INDEX)}
    selected = [row for row in json.loads(texts[GAP])['open'] if row['level'] in levels]
    phb = json.loads(texts[INDEX])
    if not selected or any(phb['matchedObservationCards'][row['observationId']] != row['cardUrl'] for row in selected):
        raise ValueError('Expected open observations matched to PHB 2014 publisher addresses')
    found = phb_pages(folder, phb, selected)
    raw_routes = (folder / 'route-receipts.json').read_bytes()
    receipts = json.loads(raw_routes.decode('utf-8-sig'))
    routes = {route['requestedUrl']: route for route in receipts}
    if len(routes) != len(receipts) or routes.keys() != found.keys():
        raise ValueError('Unexpected set of PHB 2014 receipts for the selected circles')

    spells = []
    for row in selected:
        url = row['cardUrl']
        original = found[url]
        name = original['name']
        if original['fields']['level'] != row['level']:
            raise ValueError('The display circle disagrees with the original observation: ' + name)
        route = routes[url]
        if (route['status'], route['redirectUrl']) != (303, BOOK_ROUTE) or route['bodyRead'] is not False:
            raise ValueError('Expected the PHB 2014 redirect without reading the full card: ' + name)
        label = url.rsplit('/', 1)[1].split('-', 1)[1]
        basic, _, basic_query = query_capture(folder, f'basic-{label}.html', '1', 'basic-rules-2014', name)
        modern, tree, modern_query = query_capture(folder, f'phb2024-{label}.html', '145', 'players-handbook', name)
        modern_card = None
        if modern:
            modern_name, modern_url = modern[0]
            if modern_url == url:
                raise ValueError('Expected a separate PHB 2024 card: ' + name)
            fields, timing = primary_metadata(spell_row(tree, modern_name, modern_url))
            modern_card = {'cardUrl': modern_url, 'fields': fields, 'timing': timing}
        spells.append({
            'name': name, 'observationId': row['observationId'], 'level': row['level'],
            'phb2014': {**original, 'access': route},
            'basicRules2014': {**basic_query, 'exactCardUrl': basic[0][1] if basic else None},
            'comparison2024': {**modern_query, 'exactCard': modern_card, 'inApprovedScope': False},
        })
    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014', 'levels': levels,
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'routeReceiptsSha256': digest(raw_routes), 'spells': spells,
        'errata': errata_scope(folder / 'errata.html', [row['name'] for row in spells]),
        'fullCardTextReviewed': False, 'printedVersionsEquivalent': None,
        'reusePermissionForPhb2014Text': 'not-established', 'approvedDenominator': None,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture_directory', type=Path)
    parser.add_argument('--levels', type=int, choices=range(1, 10), nargs='+', required=True)
    parser.add_argument('--checked-on', required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if args.output.resolve().is_relative_to(args.capture_directory.resolve()):
        parser.error('Output must stay separate from the captured files')
    levels = sorted(set(args.levels))
    result = report(args.capture_directory, args.checked_on, levels)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
    print(f"{len(result['spells'])} open PHB 2014 observations audited at levels {levels}")


if __name__ == '__main__':
    main()
