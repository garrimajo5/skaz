"""Preserve differences between the Acquisitions spell index and its local projection."""
import argparse
import json
from pathlib import Path
import runpy

ROOT = Path(__file__).resolve().parents[1]
PARSERS = runpy.run_path(str(ROOT / 'scripts/audit-kwalish-spell-source-boundary-2014.py'))
Tree, only, clean, digest, primary_metadata = (
    PARSERS[name] for name in ('Tree', 'only', 'clean', 'digest', 'primary_metadata')
)
PUBLISHER = PARSERS['PUBLISHER']
METADATA, SCOPE = PARSERS['METADATA'], PARSERS['SCOPE']
SOURCE_ID = '115'
INDEX_URL = PUBLISHER + '/spells?filter-source=44'
TOC_URL = PUBLISHER + '/sources/dnd/ai'
CHAPTER_LOCATOR = PUBLISHER + '/sources/ai/player-options#NewSpells'
MARKETPLACE = 'https://marketplace.dndbeyond.com/category/acquisitions-incorporated'


def name_key(name):
    return name.casefold().replace("'", '').replace('’', '')


def report(folder, date):
    texts = {file: (ROOT / file).read_text(encoding='utf-8') for file in (SCOPE, METADATA)}
    observations = [row for row in json.loads(texts[SCOPE])['records']
                    if row['section'] == 'spells' and SOURCE_ID in row['sourceIds']]
    scope = {name_key(row['names']['en']): row for row in observations}
    earlier = {row['pageId']: row['fields'] for row in json.loads(texts[METADATA])['records']
               if SOURCE_ID in row['sourceIds']}
    raw_index = (folder / 'spells-44-page-1.html').read_bytes()
    source = raw_index.decode('utf-8')
    listings = PARSERS['SPELL_FILTERS']['parse_page'](source, '44', 'acquisitions-incorporated', 1, 1)
    if len(listings) != 7 or len(observations) != 7 or scope.keys() != {name_key(name) for name, _ in listings}:
        raise ValueError('The seven Acquisitions spell names must match the source observations')
    if earlier.keys() != {row['id'] for row in observations}:
        raise ValueError('The saved projection has a different set of observations')

    raw_routes = (folder / 'route-receipts.json').read_bytes()
    receipts = json.loads(raw_routes.decode('utf-8-sig'))
    routes = {route['requestedUrl']: route for route in receipts}
    if len(routes) != len(receipts) or routes.keys() != {url for _, url in listings}:
        raise ValueError('The direct route receipts must cover exactly these seven cards')

    tree = Tree()
    tree.feed(source)
    spells = []
    for name, url in listings:
        path = url.removeprefix(PUBLISHER)
        observed = scope[name_key(name)]
        row = only(tree.root.find(lambda n: n.has('info') and n.attrs.get('data-type') == 'spells' and
                        any(n.find(lambda a: a.tag == 'a' and a.attrs.get('href') == path))), name + ' display row')
        facts, timing = primary_metadata(row)
        projection = earlier[observed['id']]
        if {**facts, 'components': [code for code in facts['components'] if code != 'R']} != projection:
            raise ValueError('Publisher fields and the saved projection differ beyond the R marker: ' + name)
        route = routes[url]
        if route['status'] != 303 or route['bodyRead'] is not False or route['redirectUrl'] != MARKETPLACE:
            raise ValueError('Unexpected Acquisitions card route: ' + name)
        spells.append({'name': name, 'observationName': observed['names']['en'], 'observationId': observed['id'],
                       'cardUrl': url, 'indexFields': facts, 'indexTiming': timing,
                       'projectionComponents': projection['components'], 'access': route})
    if {row['name'] for row in spells if 'R' in row['indexFields']['components']} != {
        'Gift of Gab', "Jim's Glowing Coin",
    }:
        raise ValueError('The publisher R marker must be visible on Gift of Gab and Jim’s Glowing Coin only')

    raw_toc = (folder / 'ai-contents.html').read_bytes()
    toc = Tree()
    toc.feed(raw_toc.decode('utf-8'))
    chapter = only(toc.root.find(lambda n: n.tag == 'a' and clean(n) == 'New Spells'), 'New Spells toc entry')
    if chapter.attrs.get('href') != CHAPTER_LOCATOR:
        raise ValueError('The public New Spells locator changed')
    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014', 'sourceId': SOURCE_ID,
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'baseIndex': {'url': INDEX_URL, 'sha256': digest(raw_index), 'rowCount': len(spells)},
        'toc': {'url': TOC_URL, 'sha256': digest(raw_toc), 'newSpellsUrl': CHAPTER_LOCATOR},
        'routeReceiptsSha256': digest(raw_routes), 'spells': spells,
        'fullSpellTextReviewed': False, 'rulesetRevisionEstablished': False,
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
    print('Seven cards match Acquisitions Incorporated and preserve both visible R markers')


if __name__ == '__main__':
    main()
