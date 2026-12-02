"""Separate The Book of Many Things spell additions, cross-indexed cards and UA."""
import argparse
import json
from pathlib import Path
import re
import runpy
from urllib.parse import quote

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
PARSERS = runpy.run_path(str(ROOT / 'scripts/audit-kwalish-spell-source-boundary-2014.py'))
Tree, only, clean, digest, primary_metadata, spell_row = (
    PARSERS[name] for name in ('Tree', 'only', 'clean', 'digest', 'primary_metadata', 'spell_row')
)
PUBLISHER = PARSERS['PUBLISHER']
METADATA, SCOPE = PARSERS['METADATA'], PARSERS['SCOPE']
SOURCE = '207'
BOOK = 'the-book-of-many-things'
TOC = PUBLISHER + '/sources/dnd/tbomt'
CHAPTER = '/sources/tbomt/sage'
MARKET = 'https://marketplace.dndbeyond.com/category/'
UA_URL = 'https://media.wizards.com/2022/dnd/downloads/UA2022-WondersoftheMultiverse.pdf'
UA_SHA = 'da30c31b883c5ef616c9989a7cbac870010a6e3b88a6e388c71cff59558e7817'
ADDITIONS = {'Antagonize', 'Spirit of Death', 'Spray of Cards'}
ONLY_IN_PLAYTEST = {'House of Cards', 'Summon Warrior Spirit'}
PHB = {
    "Mordenkainen's Magnificent Mansion": ('mansion', 'dndsu:spells:16'),
    "Otiluke's Resilient Sphere": ('sphere', 'dndsu:spells:216'),
    "Tasha's Hideous Laughter": ('laughter', 'dndsu:spells:79'),
}
UA_BLOCK = re.compile(r'^([A-Z][A-Z ]{6,})[ \t]*\n[ \t]*([2-4])(?:nd|rd|th)-level ([a-z]+)[ \t]*\n'
                      r'\s*Casting Time: ([^\n]+)\n\s*Range: ([^\n]+)\n\s*Components: ([VSM, ]+)'
                      r'.*?\n\s*Duration: ([^\n]+)', re.M | re.S)


def tree_for(raw):
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    return tree.root


def read_playtest(path):
    if digest(path.read_bytes()) != UA_SHA:
        raise ValueError('Expected the pinned 2022 Wonders of the Multiverse PDF')
    reader = PdfReader(path)
    if len(reader.pages) != 12 or 'this is playtest material' not in reader.pages[0].extract_text().casefold():
        raise ValueError('Expected the labeled twelve-page playtest')
    names = {name.upper(): name for name in ADDITIONS | ONLY_IN_PLAYTEST}
    found = {}
    for page, data in enumerate(reader.pages[9:11], 10):
        for heading, level, school, time, range_label, components, duration in UA_BLOCK.findall(data.extract_text()):
            name = names.get(heading.strip())
            if not name or name in found:
                raise ValueError('Unexpected playtest spell block: ' + heading)
            duration = duration.strip()
            found[name] = {
                'name': name, 'printedPage': page, 'level': int(level), 'school': school,
                'components': sorted(components.strip().split(', ')), 'castingTime': time.strip(),
                'range': range_label.strip(), 'duration': duration, 'concentration': duration.startswith('Concentration,'),
            }
    if found.keys() != ADDITIONS | ONLY_IN_PLAYTEST:
        raise ValueError('The five scoped playtest spell blocks changed')
    return found


def phb_reference(folder, name, url, fields, timing):
    label, observation = PHB[name]
    raw = (folder / f'phb-{label}.html').read_bytes()
    listings = PARSERS['SPELL_FILTERS']['parse_page'](raw.decode('utf-8'), '2', 'players-handbook-2014', 1, 1)
    root = tree_for(raw)
    query = only(root.find(lambda n: n.tag == 'input' and n.attrs.get('id') == 'filter-search'), 'PHB name query')
    if query.attrs.get('value') != name or listings != [(name, url)]:
        raise ValueError('The exact PHB 2014 query did not yield the same digital record: ' + name)
    if primary_metadata(spell_row(root, name, url)) != (fields, timing):
        raise ValueError('The shared PHB card shows different fields: ' + name)
    return {'url': PUBLISHER + '/spells?filter-source=2&filter-search=' + quote(name),
            'sha256': digest(raw), 'observationId': observation}


def report(folder, date):
    texts = {file: (ROOT / file).read_text(encoding='utf-8') for file in (SCOPE, METADATA)}
    rows = json.loads(texts[SCOPE])['records']
    scope = {row['names']['en'].casefold(): row for row in rows if row['section'] == 'spells' and SOURCE in row['sourceIds']}
    previous = {row['pageId']: row['fields'] for row in json.loads(texts[METADATA])['records'] if SOURCE in row['sourceIds']}
    raw_index = (folder / 'spells-109-page-1.html').read_bytes()
    listings = PARSERS['SPELL_FILTERS']['parse_page'](raw_index.decode('utf-8'), '109', BOOK, 1, 1)
    if len(listings) != 6 or {name for name, _ in listings} != ADDITIONS | PHB.keys() or (
        scope.keys() != {name.casefold() for name in ADDITIONS}
    ):
        raise ValueError('Expected three distinct observations and three shared PHB rows')
    if previous.keys() != {row['id'] for row in scope.values()}:
        raise ValueError('The saved projection has a different set of observations')

    raw_toc = (folder / 'book-many-toc.html').read_bytes()
    anchor = only(tree_for(raw_toc).find(lambda n: n.tag == 'a' and clean(n) == 'Spells' and
                                       n.attrs.get('href') == CHAPTER + '#Spells'), 'Sage spells locator')
    chapter_urls = [PUBLISHER + CHAPTER, TOC + '/sage']
    receipts = json.loads((folder / 'many-receipts.json').read_text(encoding='utf-8-sig'))
    routes = {route['requestedUrl']: route for route in receipts}
    if len(routes) != len(receipts) or routes.keys() != {url for _, url in listings} | set(chapter_urls):
        raise ValueError('Unexpected Book of Many Things receipt set')
    if any(route['bodyRead'] is not False for route in receipts):
        raise ValueError('Expected routes without reading the full card or chapter')
    chapter_routes = [routes[url] for url in chapter_urls]
    if [(r['status'], r['redirectUrl']) for r in chapter_routes] != [
        (301, chapter_urls[1]), (307, MARKET + 'SRC-00109'),
    ]:
        raise ValueError('Unexpected Sage chapter route')

    draft = read_playtest(folder / 'many-wonders-ua.pdf')
    display = tree_for(raw_index)
    spells, shared = [], []
    for name, url in listings:
        node = spell_row(display, name, url)
        facts, timing = primary_metadata(node)
        route = routes[url]
        expected = 'SRC-00109' if name in ADDITIONS else 'players-handbook'
        if (route['status'], route['redirectUrl']) != (303, MARKET + expected):
            raise ValueError('Unexpected single or shared spell route: ' + name)
        base = {'name': name, 'cardUrl': url, 'indexFields': facts, 'indexTiming': timing, 'access': route}
        if name in ADDITIONS:
            observation = scope[name.casefold()]['id']
            before = draft[name]
            comparable = ('level', 'school', 'components', 'concentration')
            if facts != previous[observation] or any(facts[field] != before[field] for field in comparable):
                raise ValueError('Index facts disagree with the observation or candidate playtest fields: ' + name)
            spells.append({**base, 'observationId': observation, 'playtestCandidate': before, 'identityEstablished': False})
        else:
            proof = phb_reference(folder, name, url, facts, timing)
            old = only((row for row in rows if row['id'] == proof['observationId']), 'PHB original observation')
            if old['names']['en'].casefold() != name.casefold() or '102' not in old['sourceIds'] or SOURCE in old['sourceIds']:
                raise ValueError('Unexpected shared PHB observation: ' + name)
            shared.append({**base, 'phb2014Index': proof})
    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014', 'sourceId': SOURCE,
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'baseIndex': {'url': PUBLISHER + '/spells?filter-source=109', 'sha256': digest(raw_index), 'rowCount': len(listings)},
        'toc': {'url': TOC, 'sha256': digest(raw_toc), 'locator': PUBLISHER + anchor.attrs['href'], 'routes': chapter_routes},
        'spells': spells, 'sharedPhbSpells': shared,
        'playtest': {'url': UA_URL, 'sha256': UA_SHA, 'pages': 12, 'inApprovedScope': False,
                     'absentFromObservedPublishedFilter': [row for name, row in draft.items() if name in ONLY_IN_PLAYTEST]},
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
    print('Three published spell additions, three shared PHB rows and the five draft blocks verified')


if __name__ == '__main__':
    main()
