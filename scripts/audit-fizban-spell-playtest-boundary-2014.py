"""Audit Fizban's published spell listings apart from the 2021 playtest."""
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
SOURCE_ID = '152'
BOOK = 'fizbans-treasury-of-dragons'
INDEX = PUBLISHER + '/spells?filter-source=81'
TOC = PUBLISHER + '/sources/dnd/ftod'
CHAPTER = '/sources/ftod/dragon-magic'
MARKETPLACE = 'https://marketplace.dndbeyond.com'
UA_URL = 'https://media.wizards.com/2021/dnd/downloads/UA2021-DraconicOptions.pdf'
UA_SHA = '6d44c0f75224e987aa505321577a4744ac5888354c8dec83f2c797283b589951'
CANDIDATE_PREDECESSORS = {"Ashardalon's Stride": 'Flame Stride', "Rime's Binding Ice": "Icingdeath's Frost"}
SCHOOLS = 'abjuration|conjuration|enchantment|evocation|illusion|transmutation'
TABLE_ROW = re.compile(r'^([2-7])(?:nd|rd|th) (.+?) (' + SCHOOLS + r') (Yes|No) (Yes|No) [^\n]+$', re.M | re.I)
UA_BLOCK = re.compile(r'^([^ \n][^\n]+)\n\s*([2-7])(?:nd|rd|th)-level (' + SCHOOLS + r')\s*\n'
                      r'\s*Casting Time: ([^\n]+)\n\s*Range: ([^\n]+)\n\s*Components: ([VSM, ]+)', re.M)
AREA_HEADER = re.compile(r'\((\d+)-foot cone\)')
AREA_EFFECT = re.compile(r'\b(\d+)-\s*foot cone\b')
SPELL_CONE_DRAFTS = {'Draconic Transformation', "Icingdeath's Frost"}


def playtest(path):
    if digest(path.read_bytes()) != UA_SHA:
        raise ValueError('Expected the pinned April 2021 playtest PDF')
    pages = [page.extract_text().replace('\ufffd', "'").replace('’', "'") for page in PdfReader(path).pages]
    if len(pages) != 7 or 'This Is Playtest Material' not in pages[0] or 'Draconic Options' not in pages[0]:
        raise ValueError('Expected the labeled seven-page Draconic Options playtest')
    table = {name: (int(level), school.casefold(), concentration == 'Yes', ritual == 'Yes')
             for level, name, school, concentration, ritual in TABLE_ROW.findall(pages[4])}
    result = {}
    for number, content in enumerate(pages[4:], 5):
        headings = list(UA_BLOCK.finditer(content))
        for index, hit in enumerate(headings):
            name, level, school, time, range_label, components = (value.strip() for value in hit.groups())
            row_level, row_school, concentration, ritual = table[name]
            if (int(level), school) != (row_level, row_school) or name in result:
                raise ValueError('Playtest table and spell header disagree: ' + name)
            end = headings[index + 1].start() if index + 1 < len(headings) else len(content)
            header = AREA_HEADER.search(range_label)
            effect = AREA_EFFECT.search(content[hit.end():end]) if name in SPELL_CONE_DRAFTS else None
            if name in SPELL_CONE_DRAFTS and not effect:
                raise ValueError('Expected cone in the draft spell effect: ' + name)
            result[name] = {
                'title': name, 'printedPage': number,
                'fields': {'level': row_level, 'school': school, 'components': sorted(components.split(', ')),
                           'concentration': concentration, 'ritual': ritual},
                'castingTime': time, 'rangeHeading': range_label,
                'headingConeFeet': int(header[1]) if header else None,
                'effectConeFeet': int(effect[1]) if effect else None,
            }
    if len(table) != 7 or table.keys() != result.keys():
        raise ValueError('The seven draft blocks must match the playtest table')
    return result


def display_area(row):
    range_cell = only(row.find(lambda n: n.has('spell-range')), 'range cell')
    icons = [key.removeprefix('i-aoe-') for tag in range_cell.find(lambda n: n.tag == 'i')
             for key in tag.attrs.get('class', '').split() if key.startswith('i-aoe-')]
    if not icons:
        return None
    size = clean(only(range_cell.find(lambda n: n.has('aoe-size')), 'area size'))
    match = re.fullmatch(r'\((\d+) ft\.\s*\)', size)
    if len(icons) != 1 or not match:
        raise ValueError('Unexpected public spell area')
    return {'shape': icons[0], 'feet': int(match[1])}


def report(folder, date):
    texts = {file: (ROOT / file).read_text(encoding='utf-8') for file in (SCOPE, METADATA)}
    rows = [row for row in json.loads(texts[SCOPE])['records'] if row['section'] == 'spells' and SOURCE_ID in row['sourceIds']]
    scope = {row['names']['en'].casefold(): row['id'] for row in rows}
    previous = {row['pageId']: row['fields'] for row in json.loads(texts[METADATA])['records'] if SOURCE_ID in row['sourceIds']}
    raw_index = (folder / 'spells-81-page-1.html').read_bytes()
    source = raw_index.decode('utf-8')
    listings = PARSERS['SPELL_FILTERS']['parse_page'](source, '81', BOOK, 1, 1)
    if len(listings) != 7 or len(rows) != 7 or scope.keys() != {name.casefold() for name, _ in listings}:
        raise ValueError('The seven official Fizban spell names must match the source observations')
    if previous.keys() != set(scope.values()):
        raise ValueError('The saved projection has a different set of observations')

    raw_toc = (folder / 'toc.html').read_bytes()
    toc = Tree()
    toc.feed(raw_toc.decode('utf-8'))
    chapter = only(toc.root.find(lambda n: n.tag == 'a' and clean(n) == 'Spells' and
                                 n.attrs.get('href') == CHAPTER + '#Spells'), 'dragon magic spells locator')
    chapter_urls = [PUBLISHER + CHAPTER, TOC + '/dragon-magic', PUBLISHER + '/marketplace/sourcebooks/' + BOOK]
    receipts = json.loads((folder / 'route-receipts.json').read_text(encoding='utf-8-sig'))
    routes = {route['requestedUrl']: route for route in receipts}
    if len(routes) != len(receipts) or routes.keys() != {url for _, url in listings} | set(chapter_urls):
        raise ValueError('Unexpected receipt set for Fizban')
    if any(route['bodyRead'] is not False for route in receipts):
        raise ValueError('Expected routes without reading the full card or chapter')
    chapter_routes = [routes[url] for url in chapter_urls]
    if [(r['status'], r['redirectUrl']) for r in chapter_routes] != [
        (301, chapter_urls[1]), (307, chapter_urls[2]), (301, MARKETPLACE + '/sourcebooks/' + BOOK),
    ]:
        raise ValueError('Unexpected Dragon Magic chapter route')

    draft = playtest(folder / 'draconic-options-ua.pdf')
    tree = Tree()
    tree.feed(source)
    spells = []
    for name, url in listings:
        observation = scope[name.casefold()]
        row = spell_row(tree.root, name, url)
        facts, timing = primary_metadata(row)
        before = draft[CANDIDATE_PREDECESSORS.get(name, name)]
        projection = previous[observation]
        if facts != before['fields']:
            raise ValueError('Index facts disagree with the candidate draft fields: ' + name)
        expected = {**facts, 'components': ['M', 'V']} if name == "Nathair's Mischief" else facts
        if projection != expected:
            raise ValueError('The saved projection differs from the expected observation: ' + name)
        route = routes[url]
        if route['status'] != 303 or route['redirectUrl'] != MARKETPLACE + '/category/' + BOOK:
            raise ValueError('Unexpected Fizban card route: ' + name)
        spells.append({'name': name, 'observationId': observation, 'cardUrl': url, 'indexFields': facts,
                       'indexTiming': timing, 'indexArea': display_area(row), 'access': route,
                       'savedProjectionComponents': projection['components'],
                       'playtestCandidate': before, 'identityEstablished': False})

    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014', 'sourceId': SOURCE_ID,
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'baseIndex': {'url': INDEX, 'sha256': digest(raw_index), 'rowCount': len(spells)},
        'toc': {'url': TOC, 'sha256': digest(raw_toc), 'locator': PUBLISHER + chapter.attrs['href'],
                'routes': chapter_routes},
        'playtest': {'url': UA_URL, 'sha256': UA_SHA, 'pages': 7, 'inApprovedScope': False},
        'spells': spells, 'fullPublishedTextReviewed': False, 'rulesetRevisionEstablished': False,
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
    print('Seven published spell records kept separate from seven playtest observations')


if __name__ == '__main__':
    main()
