"""Check the digital Kwalish spell index against the existing source observations."""
import argparse
import json
from pathlib import Path
import re
import runpy

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
ADVENTURES = runpy.run_path(str(ROOT / 'scripts/audit-adventure-item-indexes-2014.py'))
SPELL_FILTERS = runpy.run_path(str(ROOT / 'scripts/audit-xge-eepc-spell-locators.py'))
Tree, only, clean, digest = (ADVENTURES[name] for name in ('Tree', 'only', 'clean', 'digest'))
PUBLISHER = 'https://www.dndbeyond.com'
APPENDIX_URL = PUBLISHER + '/compendium/adventures/llok/new-spells'
BASE_INDEX = PUBLISHER + '/spells?filter-source=40'
METADATA = 'catalog/dndsu-spell-index-metadata.json'
SCOPE = 'catalog/scope-register-2014.json'
SRD_URL = 'https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf'
SRD_SHA = '2504d2a0abb0a4d491a939be4f17910a2dde0312570ab8d208080225ccf0a1f0'
PRODUCT = 'https://marketplace.dndbeyond.com'
CLASSES = {
    '7': ('5e Core Rules', 'Warlock'),
    '8': ('5e Core Rules', 'Wizard'),
    '2190885': ('5.5e Core Rules', 'Warlock'),
    '2190886': ('5.5e Core Rules', 'Wizard'),
}


def capture(path):
    raw = path.read_bytes()
    source = raw.decode('utf-8')
    tree = Tree()
    tree.feed(source)
    listings = SPELL_FILTERS['parse_page'](source, '40', 'lost-laboratory-of-kwalish', 1, 1)
    return tree.root, listings, digest(raw)



def spell_row(root, name, url):
    path = url.removeprefix(PUBLISHER)
    return only(root.find(lambda n: n.has('info') and n.attrs.get('data-type') == 'spells' and
                          any(n.find(lambda a: a.tag == 'a' and a.attrs.get('href') == path))), name + ' display row')


def primary_metadata(row):
    name = only(row.find(lambda n: n.has('spell-name')), 'spell heading cell')
    line = only((n for n in name.children if getattr(n, 'tag', '') == 'span' and not n.has('name')),
                'spell metadata line')
    fields = [clean(n) for n in line.children if getattr(n, 'tag', '') == 'span']
    if len(fields) != 3:
        raise ValueError('Unknown shape for the school and components display')
    level = clean(only(row.find(lambda n: n.has('spell-level')), 'spell level'))
    match = re.fullmatch(r'([1-9])(?:st|nd|rd|th)', level)
    if not match and level != 'Cantrip':
        raise ValueError('Unknown spell level format')
    facts = {'level': int(match[1]) if match else 0, 'school': fields[0].casefold(), 'components': sorted(fields[2].split(', ')),
             'concentration': any(name.find(lambda n: n.has('i-concentration'))),
             'ritual': any(name.find(lambda n: n.has('i-ritual')))}
    timing = {field: clean(only(row.find(lambda n: n.has(css)), field)) for field, css in
              [('castingTime', 'spell-cast-time'), ('duration', 'spell-duration'), ('range', 'spell-range')]}
    return facts, timing


def report(folder, srd, date):
    texts = {file: (ROOT / file).read_text(encoding='utf-8') for file in (SCOPE, METADATA)}
    scope = {row['names']['en']: row for row in json.loads(texts[SCOPE])['records']
             if row['section'] == 'spells' and '153' in row['sourceIds']}
    earlier = {row['pageId']: row['fields'] for row in json.loads(texts[METADATA])['records'] if '153' in row['sourceIds']}
    root, listings, base_sha = capture(folder / 'spells-40-page-1.html')
    if len(listings) != 3 or scope.keys() != {name for name, _ in listings}:
        raise ValueError('The Kwalish source spell set changed')

    raw = json.loads((folder / 'spell-route-receipts.json').read_text(encoding='utf-8-sig'))
    routes = {row['requestedUrl']: row for row in raw}
    if len(routes) != len(raw) or routes.keys() != {url for _, url in listings}:
        raise ValueError('The spell access receipts do not cover the same cards')
    result = []
    for name, url in listings:
        row = spell_row(root, name, url)
        facts, timing = primary_metadata(row)
        if facts != earlier[scope[name]['id']]:
            raise ValueError(f'The spell metadata disagrees with the reference: {name}')
        route = routes[url]
        if route['status'] != 303 or route['bodyRead'] is not False or route['redirectUrl'] != PRODUCT + '/category/SRC-00040':
            raise ValueError(f'Unexpected Kwalish spell route: {name}')
        result.append({'name': name, 'observationId': scope[name]['id'], 'cardUrl': url, 'indexFields': facts,
                       'indexTiming': timing, 'access': route})

    checked_classes = []
    for class_id, (edition_group, name) in CLASSES.items():
        root, visible, sha = capture(folder / f'class-{class_id}.html')
        selector = only(root.find(lambda n: n.tag == 'select' and n.attrs.get('id') == 'filter-class'), 'class selector')
        group = only(selector.find(lambda n: n.tag == 'optgroup' and n.attrs.get('label') == edition_group), 'class edition group')
        option = only(selector.find(lambda n: n.tag == 'option' and 'selected' in n.attrs), 'one selected class')
        if option.attrs.get('value') != class_id or clean(option) != name or not any(group.find(lambda n: n is option)):
            raise ValueError('A different class or edition was selected')
        expected = [entry for entry in listings if name == 'Wizard' or entry[0] != "Galder's Tower"]
        if visible != expected:
            raise ValueError(f'The published class-filter result changed for {name} in {edition_group}')
        checked_classes.append({'classId': class_id, 'className': name, 'editionGroup': edition_group,
                                'url': BASE_INDEX + '&filter-class=' + class_id, 'sha256': sha,
                                'visibleCards': [url for _, url in visible]})

    raw = (folder / 'llok-contents.html').read_bytes()
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    appendix = only(tree.root.find(lambda n: n.tag == 'a' and clean(n) == 'Appendix E: New Spells'), 'appendix heading')
    chain = json.loads((folder / 'appendix-route-receipts.json').read_text(encoding='utf-8-sig'))
    if len(chain) != 5 or appendix.attrs.get('href') != APPENDIX_URL:
        raise ValueError('The Appendix E public locator changed')
    url = APPENDIX_URL
    for hop in chain:
        if hop['requestedUrl'] != url or hop['bodyRead'] is not False or hop['status'] not in (301, 302, 307):
            raise ValueError('The Appendix E access evidence is inconsistent')
        url = hop['redirectUrl']
    if url != PRODUCT + '/adventures/SRC-00040':
        raise ValueError('Appendix E did not lead to Kwalish')

    if digest(srd.read_bytes()) != SRD_SHA:
        raise ValueError('Expected the pinned SRD 5.1')
    pages = [' '.join(page.extract_text().casefold().replace('’', "'").split()) for page in PdfReader(srd).pages]
    control_heading = re.compile(r'find familiar 1st[-\u00ad\u2010\u2011]+level conjuration \(ritual\)')
    control = [i for i, text in enumerate(pages, 1) if control_heading.search(text)]
    if len(pages) != 403 or len(control) != 1:
        raise ValueError('The SRD page count or Find Familiar control is inconsistent')
    for spell in result:
        matches = [i for i, text in enumerate(pages, 1) if spell['name'].casefold() in text]
        if matches:
            raise ValueError(f'The SRD search found a match to review: {spell["name"]}')
        spell['srdExactNamePages'] = matches

    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014', 'sourceId': '153',
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'baseIndex': {'url': BASE_INDEX, 'sha256': base_sha, 'rowCount': len(result)},
        'spells': result, 'classFilters': checked_classes,
        'toc': {'url': PUBLISHER + '/sources/dnd/llok', 'sha256': digest(raw), 'appendixRedirects': chain},
        'srd': {'url': SRD_URL, 'sha256': SRD_SHA, 'pages': len(pages), 'findFamiliarHeadingPage': control[0]},
        'fullSpellTextReviewed': False, 'characterBuilderChecked': False,
        'rulesetRevisionEstablished': False, 'reusePermission': 'not-established', 'approvedDenominator': None,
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
    print('Three spell cards and four class-filter snapshots match the recorded Kwalish scope')


if __name__ == '__main__':
    main()
