"""Audit the Strixhaven spell index and the scope of its open editorials."""
import argparse
import json
from pathlib import Path
import re
import runpy

ROOT = Path(__file__).resolve().parents[1]
PARSERS = runpy.run_path(str(ROOT / 'scripts/audit-kwalish-spell-source-boundary-2014.py'))
Tree, only, clean, digest, primary_metadata = (
    PARSERS[name] for name in ('Tree', 'only', 'clean', 'digest', 'primary_metadata')
)
PUBLISHER = PARSERS['PUBLISHER']
METADATA, SCOPE = PARSERS['METADATA'], PARSERS['SCOPE']
SOURCE_ID = '155'
BOOK = 'strixhaven-a-curriculum-of-chaos'
INDEX = PUBLISHER + '/spells?filter-source=80'
TOC = PUBLISHER + '/sources/dnd/sacoc'
CHAPTER = '/sources/sacoc/character-options'
MARKETPLACE = 'https://marketplace.dndbeyond.com'
ARTICLES = {
    'silvery-barbs': (
        'dndsu:spells:3946',
        '/posts/1371-silvery-barbs-snatch-a-victory-from-the-jaws-of',
        ('succeeds on an attack roll, an ability check, or a saving throw',
         'reroll the d20, using the lower roll', 'choose a different creature.{0,25}including yourself',
         'the next attack roll, ability check, or saving throw.{0,25}within 1 minute'),
        ('reaction-after-success', 'keep-lower-d20', 'different-recipient-including-caster',
         'advantage-on-next-roll-within-one-minute'),
    ),
    'wither-and-bloom': (
        'dndsu:spells:3948',
        '/posts/1339-wither-and-bloom-heal-allies-kill-enemies-with-one',
        ('within a 10-foot radius', 'constitution saving throw', '2d6 necrotic damage',
         'unspent hit dice', 'per spell slot above 2nd level'),
        ('ten-foot-area', 'constitution-save', 'base-2d6-necrotic',
         'healing-spends-hit-die', 'damage-and-hit-dice-scale-above-second-level'),
    ),
}


def editorial(folder, slug, item):
    observation, path, anchors, supported = item
    raw = (folder / f'{slug}-editorial.html').read_bytes()
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    canonical = only(tree.root.find(lambda n: n.tag == 'link' and n.attrs.get('rel') == 'canonical'), 'article canonical')
    article = only(tree.root.find(lambda n: n.tag == 'article' and n.has('p-article')), 'editorial body')
    body = clean(article).casefold()
    if canonical.attrs.get('href') != PUBLISHER + path or not all(re.search(anchor, body) for anchor in anchors):
        raise ValueError(f'The scoped publisher editorial evidence changed for {slug}')
    return {'observationId': observation, 'url': PUBLISHER + path, 'sha256': digest(raw),
            'supportedDetails': supported, 'evidenceKind': 'publisher-editorial-summary'}


def report(folder, date):
    texts = {file: (ROOT / file).read_text(encoding='utf-8') for file in (SCOPE, METADATA)}
    rows = [row for row in json.loads(texts[SCOPE])['records'] if row['section'] == 'spells' and SOURCE_ID in row['sourceIds']]
    scope = {row['names']['en'].casefold(): row['id'] for row in rows}
    previous = {row['pageId']: row['fields'] for row in json.loads(texts[METADATA])['records'] if SOURCE_ID in row['sourceIds']}
    raw_index = (folder / 'spells-80-page-1.html').read_bytes()
    source = raw_index.decode('utf-8')
    listings = PARSERS['SPELL_FILTERS']['parse_page'](source, '80', BOOK, 1, 1)
    if len(listings) != 5 or len(rows) != 5 or scope.keys() != {name.casefold() for name, _ in listings}:
        raise ValueError('The five official Strixhaven spell names must match the source observations')
    if previous.keys() != set(scope.values()):
        raise ValueError('The saved projection has a different set of observations')

    raw_toc = (folder / 'toc.html').read_bytes()
    toc = Tree()
    toc.feed(raw_toc.decode('utf-8'))
    chapter = only(toc.root.find(lambda n: n.tag == 'a' and clean(n) == 'Spells' and
                                 n.attrs.get('href') == CHAPTER + '#Spells'), 'chapter spells locator')
    chapter_urls = [PUBLISHER + CHAPTER, TOC + '/character-options', PUBLISHER + '/marketplace/sourcebooks/' + BOOK]
    receipts = json.loads((folder / 'route-receipts.json').read_text(encoding='utf-8-sig'))
    routes = {route['requestedUrl']: route for route in receipts}
    if len(routes) != len(receipts) or routes.keys() != {url for _, url in listings} | set(chapter_urls):
        raise ValueError('Unexpected receipt set for Strixhaven')
    if any(route['bodyRead'] is not False for route in receipts):
        raise ValueError('Expected routes without reading the full card or chapter')
    chapter_routes = [routes[url] for url in chapter_urls]
    if [(r['status'], r['redirectUrl']) for r in chapter_routes] != [
        (301, chapter_urls[1]), (307, chapter_urls[2]), (301, MARKETPLACE + '/sourcebooks/' + BOOK),
    ]:
        raise ValueError('Unexpected character options chapter route')

    tree = Tree()
    tree.feed(source)
    spells = []
    for name, url in listings:
        path = url.removeprefix(PUBLISHER)
        observation = scope[name.casefold()]
        row = only(tree.root.find(lambda n: n.has('info') and n.attrs.get('data-type') == 'spells' and
                        any(n.find(lambda a: a.tag == 'a' and a.attrs.get('href') == path))), name + ' display row')
        facts, timing = primary_metadata(row)
        if facts != previous[observation]:
            raise ValueError('Index facts disagree with the saved projection: ' + name)
        route = routes[url]
        if route['status'] != 303 or route['redirectUrl'] != MARKETPLACE + '/category/' + BOOK:
            raise ValueError('Unexpected Strixhaven card route: ' + name)
        spells.append({'name': name, 'observationId': observation, 'cardUrl': url, 'indexFields': facts,
                       'indexTiming': timing, 'access': route})

    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014', 'sourceId': SOURCE_ID,
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'baseIndex': {'url': INDEX, 'sha256': digest(raw_index), 'rowCount': len(spells)},
        'toc': {'url': TOC, 'sha256': digest(raw_toc), 'locator': PUBLISHER + chapter.attrs['href'],
                'routes': chapter_routes},
        'spells': spells, 'editorials': [editorial(folder, slug, item) for slug, item in ARTICLES.items()],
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
    print('Five Strixhaven spell cards and two publisher editorials verified')


if __name__ == '__main__':
    main()
