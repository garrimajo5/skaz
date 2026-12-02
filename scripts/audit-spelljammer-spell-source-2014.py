"""Audit Spelljammer's two public spell listings alongside its open errata."""
import argparse
import json
from pathlib import Path
import runpy

ROOT = Path(__file__).resolve().parents[1]
PARSERS = runpy.run_path(str(ROOT / 'scripts/audit-kwalish-spell-source-boundary-2014.py'))
Tree, only, clean, digest, primary_metadata, spell_row = (
    PARSERS[name] for name in ('Tree', 'only', 'clean', 'digest', 'primary_metadata', 'spell_row')
)
PUBLISHER = PARSERS['PUBLISHER']
METADATA, SCOPE = PARSERS['METADATA'], PARSERS['SCOPE']
SOURCE = '160'
BOOK = 'spelljammer-adventures-in-space'
INDEX = PUBLISHER + '/spells?filter-source=90'
TOC = PUBLISHER + '/sources/dnd/sais/aag'
CHAPTER = '/sources/sais/aag/astral-adventuring'
ERRATA = PUBLISHER + '/sources/dnd/sae/' + BOOK
MARKET = 'https://marketplace.dndbeyond.com'
OBSERVATION_NAMES = {'Air Bubble': 'air bubble', 'Create Spelljamming Helm': 'creating spelljamming helm'}


def tree_for(raw):
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    return tree.root


def errata_scope(raw):
    root = tree_for(raw)
    canonical = only(root.find(lambda n: n.tag == 'link' and n.attrs.get('rel') == 'canonical'), 'publisher canonical')
    article = only(root.find(lambda n: n.tag == 'article' and n.has('p-article')), 'errata article')
    if canonical.attrs.get('href') != ERRATA or 'official updates to Spelljammer:' not in clean(article):
        raise ValueError('Expected the official Spelljammer errata')
    headings = [(n.tag, clean(n)) for n in article.find(lambda n: n.tag in ('h2', 'h3'))]
    section_starts = [i for i, (tag, text) in enumerate(headings) if tag == 'h2' and text.startswith('Astral Adventurer')]
    start = only(section_starts, 'Astral Adventurer’s Guide errata heading')
    end = next(i for i in range(start + 1, len(headings)) if headings[i][0] == 'h2')
    entries = [text for tag, text in headings[start + 1:end] if tag == 'h3']
    if not {'Backgrounds (p. 7)', 'Speed (p. 17)'}.issubset(entries):
        raise ValueError('Expected two control corrections in the scoped errata headings')
    spell_titles = tuple({name.casefold() for name in OBSERVATION_NAMES} | set(OBSERVATION_NAMES.values()))
    if any(entry.casefold().startswith(spell_titles) for entry in entries):
        raise ValueError('An audited spell now has an errata heading and needs review')
    return {'url': ERRATA, 'sha256': digest(raw), 'scopedHeadings': entries, 'directSpellHeadings': []}


def report(folder, date):
    texts = {file: (ROOT / file).read_text(encoding='utf-8') for file in (SCOPE, METADATA)}
    rows = [row for row in json.loads(texts[SCOPE])['records'] if row['section'] == 'spells' and SOURCE in row['sourceIds']]
    scope = {row['names']['en'].casefold(): row for row in rows}
    previous = {row['pageId']: row['fields'] for row in json.loads(texts[METADATA])['records'] if SOURCE in row['sourceIds']}
    raw_index = (folder / 'spells-90-page-1.html').read_bytes()
    listings = PARSERS['SPELL_FILTERS']['parse_page'](raw_index.decode('utf-8'), '90', BOOK, 1, 1)
    if len(listings) != 2 or len(rows) != 2 or {name for name, _ in listings} != OBSERVATION_NAMES.keys() or (
        scope.keys() != set(OBSERVATION_NAMES.values())
    ):
        raise ValueError('Unexpected pair of published Spelljammer spell observations')
    if previous.keys() != {row['id'] for row in rows}:
        raise ValueError('The saved projection has a different set of observations')

    raw_toc = (folder / 'toc.html').read_bytes()
    spell_link = only(tree_for(raw_toc).find(lambda n: n.tag == 'a' and clean(n) == 'Spells' and
                                          n.attrs.get('href') == CHAPTER + '#Spells'), 'Astral Adventuring spell locator')
    chapter_urls = [PUBLISHER + CHAPTER, TOC + '/astral-adventuring', PUBLISHER + '/marketplace/sourcebooks/' + BOOK]
    receipts = json.loads((folder / 'route-receipts.json').read_text(encoding='utf-8-sig'))
    routes = {route['requestedUrl']: route for route in receipts}
    if len(routes) != len(receipts) or routes.keys() != {url for _, url in listings} | set(chapter_urls):
        raise ValueError('Unexpected Spelljammer receipt set')
    if any(route['bodyRead'] is not False for route in receipts):
        raise ValueError('Expected routes without reading the full card or chapter')
    chapter_routes = [routes[url] for url in chapter_urls]
    if [(r['status'], r['redirectUrl']) for r in chapter_routes] != [
        (301, chapter_urls[1]), (307, chapter_urls[2]), (301, MARKET + '/sourcebooks/' + BOOK),
    ]:
        raise ValueError('Unexpected Astral Adventuring chapter route')

    display = tree_for(raw_index)
    spells = []
    for name, url in listings:
        observed = scope[OBSERVATION_NAMES[name]]
        facts, timing = primary_metadata(spell_row(display, name, url))
        if facts != previous[observed['id']]:
            raise ValueError('Index facts disagree with the original observation: ' + name)
        route = routes[url]
        if (route['status'], route['redirectUrl']) != (303, MARKET + '/category/' + BOOK):
            raise ValueError('Unexpected Spelljammer card route: ' + name)
        spells.append({'name': name, 'observationName': observed['names']['en'], 'observationId': observed['id'],
                       'cardUrl': url, 'indexFields': facts, 'indexTiming': timing, 'access': route})
    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014', 'sourceId': SOURCE,
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'baseIndex': {'url': INDEX, 'sha256': digest(raw_index), 'rowCount': len(spells)},
        'toc': {'url': TOC, 'sha256': digest(raw_toc), 'locator': PUBLISHER + spell_link.attrs['href'],
                'routes': chapter_routes},
        'spells': spells, 'errata': errata_scope((folder / 'errata.html').read_bytes()),
        'printedVersionEstablished': False, 'fullSpellTextReviewed': False,
        'reusePermission': 'not-established', 'approvedDenominator': None,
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
    print('Two published spell cards and the scoped Spelljammer errata verified')


if __name__ == '__main__':
    main()
