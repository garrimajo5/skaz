"""Audit the three PHB 2014 cantrips without treating 2024 as a substitute."""
import argparse
import json
from pathlib import Path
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
REVIEW = [('Blade Ward', 'blade-ward', 2), ('Friends', 'friends', 8), ('Thorn Whip', 'thorn-whip', 18)]


def name_query(folder, path, value, book, name):
    found, tree, sha = PAGES['page'](folder / path, value, book)
    query = only(tree.find(lambda n: n.tag == 'input' and n.attrs.get('id') == 'filter-search'), 'spell name query')
    if query.attrs.get('value') != name:
        raise ValueError('The selected filter did not use the requested name: ' + name)
    url = PUBLISHER + '/spells?filter-source=' + value + '&filter-search=' + quote(name)
    return found, tree, {'url': url, 'sha256': sha, 'query': name, 'visibleRowCount': len(found)}


def errata_scope(path):
    raw = path.read_bytes()
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    canonical = only(tree.root.find(lambda n: n.tag == 'link' and n.attrs.get('rel') == 'canonical'), 'PHB errata canonical')
    article = only(tree.root.find(lambda n: n.tag == 'article' and n.has('p-article')), 'PHB errata article')
    if canonical.attrs.get('href') != ERRATA:
        raise ValueError('Expected the official PHB 2014 errata page')
    headings = [(n.tag, clean(n)) for n in article.find(lambda n: n.tag in ('h2', 'h3'))]
    start = only((i for i, item in enumerate(headings) if item == ('h2', 'Spells')), 'Spells errata section')
    end = next(i for i in range(start + 1, len(headings)) if headings[i][0] == 'h2')
    entries = [label for _, label in headings[start + 1:end]]
    controls = ['Wizard Spells (p. 211)', 'Moonbeam (p. 261)']
    if not set(controls).issubset(entries):
        raise ValueError('Expected the text of the controlled Spells errata section')
    if any(entry.casefold().startswith(name.casefold()) for name, _, _ in REVIEW for entry in entries):
        raise ValueError('A reviewed cantrip now has an errata heading and needs review')
    return {'url': ERRATA, 'sha256': digest(raw), 'scopedHeadingCount': len(entries),
            'controls': controls, 'directCantripHeadings': []}


def report(folder, date):
    texts = {file: (ROOT / file).read_text(encoding='utf-8') for file in (GAP, INDEX)}
    open_cantrips = {row['name'].casefold(): row for row in json.loads(texts[GAP])['open'] if row['level'] == 0}
    index = json.loads(texts[INDEX])
    if open_cantrips.keys() != {name.casefold() for name, _, _ in REVIEW}:
        raise ValueError('Expected the three still-open PHB 2014 cantrip observations')
    receipts = json.loads((folder / 'route-receipts.json').read_text(encoding='utf-8-sig'))
    routes = {route['requestedUrl']: route for route in receipts}
    if len(routes) != len(receipts) or routes.keys() != {row['cardUrl'] for row in open_cantrips.values()}:
        raise ValueError('Unexpected set of three PHB 2014 cantrip receipts')
    cantrips = []
    for name, label, page_number in REVIEW:
        observed = open_cantrips[name.casefold()]
        found, tree, sha = PAGES['page'](folder / f'spells-2-page-{page_number}.html',
                                       '2', 'players-handbook-2014', page_number, 19)
        url = only((url for title, url in found if title == name), 'exact PHB 2014 title ' + name)
        matched_page = index['publisherIndex']['pages'][page_number - 1]
        if url != index['matchedObservationCards'][observed['observationId']] or matched_page['sha256'] != sha:
            raise ValueError('PHB 2014 page or address no longer matches the complete audit: ' + name)
        fields, timing = primary_metadata(spell_row(tree, name, url))
        route = routes[url]
        if (route['status'], route['redirectUrl']) != (303, BOOK_ROUTE) or route['bodyRead'] is not False:
            raise ValueError('Expected the PHB 2014 redirect without reading the full card: ' + name)
        basic, _, basic_query = name_query(folder, f'basic-{label}.html', '1', 'basic-rules-2014', name)
        if any(title.casefold() == name.casefold() for title, _ in basic):
            raise ValueError('An exact Basic Rules 2014 card is now available and needs review: ' + name)
        modern, modern_tree, modern_query = name_query(folder, f'phb2024-{label}.html', '145', 'players-handbook', name)
        modern_url = only((url for title, url in modern if title.casefold() == name.casefold()), 'exact 2024 card ' + name)
        if modern_url == url:
            raise ValueError('Expected a separate PHB 2024 card: ' + name)
        modern_fields, modern_timing = primary_metadata(spell_row(modern_tree, name, modern_url))
        cantrips.append({
            'name': name, 'observationId': observed['observationId'],
            'phb2014': {'cardUrl': url, 'indexPage': page_number, 'sha256': sha, 'fields': fields,
                        'timing': timing, 'access': route},
            'basicRules2014': {**basic_query, 'exactTitleFound': False,
                               'otherTitles': [title for title, _ in basic]},
            'comparison2024': {**modern_query, 'cardUrl': modern_url, 'fields': modern_fields,
                               'timing': modern_timing, 'inApprovedScope': False},
        })
    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014',
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'cantrips': cantrips, 'errata': errata_scope(folder / 'errata.html'),
        'fullCardTextReviewed': False, 'printedVersionsEquivalent': None,
        'reusePermissionForPhb2014Text': 'not-established', 'approvedDenominator': None,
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
    print('Three PHB 2014 cantrip records, Basic Rules searches and separate 2024 IDs verified')


if __name__ == '__main__':
    main()
