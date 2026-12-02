"""Audit shared spell card IDs in Tasha, SCAG and Rime beside the SCAG erratum."""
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
TASHA = 'tashas-cauldron-of-everything'
RIME = 'icewind-dale-rime-of-the-frostmaiden'
SCAG = 'sword-coast-adventurers-guide'
MARKETPLACE = 'https://marketplace.dndbeyond.com'
TOC = PUBLISHER + '/sources/dnd/tcoe'
CHAPTER = '/sources/tcoe/magical-miscellany'
ERRATA_URL = 'https://media.wizards.com/2021/dnd/downloads/SCAG-Errata.pdf'
ERRATA_SHA = 'b208ec526a8e95752786e16464127da646e2702bff80f6ea7051bf79f63bee55'
CORRECTIONS = {'Booming Blade': 142, 'Green-Flame Blade': 142, 'Lightning Lure': 143, 'Sword Burst': 143}


def filter_page(folder, filter_id, book, page=1, pages=1):
    raw = (folder / f'spells-{filter_id}-page-{page}.html').read_bytes()
    source = raw.decode('utf-8')
    listings = PARSERS['SPELL_FILTERS']['parse_page'](source, filter_id, book, page, pages)
    tree = Tree()
    tree.feed(source)
    url = PARSERS['SPELL_FILTERS']['url_for'](filter_id, page)
    return listings, tree.root, {'url': url, 'sha256': digest(raw), 'rowCount': len(listings)}


def erratum(path):
    if digest(path.read_bytes()) != ERRATA_SHA:
        raise ValueError('Expected the pinned SCAG erratum PDF')
    reader = PdfReader(path)
    text = reader.pages[1].extract_text()
    if len(reader.pages) != 2 or 'Version 2.2' not in text or 'for personal use only' not in text:
        raise ValueError('Expected version 2.2 and the personal-use notice on page 2')
    headings = list(re.finditer(r'^\s*(' + '|'.join(re.escape(name) for name in CORRECTIONS) +
                                r') \(p\. (142|143)\)\.', text, re.M))
    if [hit[1] for hit in headings] != list(CORRECTIONS):
        raise ValueError('The four SCAG correction headings are missing or out of order')
    result = {}
    for index, hit in enumerate(headings):
        name, printed_page = hit[1], int(hit[2])
        end = headings[index + 1].start() if index + 1 < len(headings) else len(text)
        block = ' '.join(text[hit.end():end].split())
        range_hit = re.search(r'Self \((5|15)-foot radius\)', block)
        cost_hit = re.search(r'Components: S, M \(a melee weapon worth at least (\d+) sp\)', block)
        if CORRECTIONS[name] != printed_page or not range_hit or bool(cost_hit) != (printed_page == 142):
            raise ValueError('Expected the scoped range and component proof for ' + name)
        result[name] = {'printedPage': printed_page, 'correctedRadiusFeet': int(range_hit[1]),
                        'weaponMinimumSp': int(cost_hit[1]) if cost_hit else None}
    return result


def report(folder, date):
    texts = {file: (ROOT / file).read_text(encoding='utf-8') for file in (SCOPE, METADATA)}
    rows = [row for row in json.loads(texts[SCOPE])['records'] if row['section'] == 'spells' and '117' in row['sourceIds']]
    scope = {row['names']['en'].casefold(): row for row in rows}
    previous = {row['pageId']: row['fields'] for row in json.loads(texts[METADATA])['records'] if '117' in row['sourceIds']}
    first, first_tree, one = filter_page(folder, '67', TASHA, 1, 2)
    second, second_tree, two = filter_page(folder, '67', TASHA, 2, 2)
    scag, scag_tree, scag_proof = filter_page(folder, '13', SCAG)
    rime, _, rime_proof = filter_page(folder, '66', RIME)
    all_cards = first + second
    if (len(first), len(second), len(rows), len(scope)) != (20, 1, 21, 21) or (
        scope.keys() != {name.casefold() for name, _ in all_cards}
    ):
        raise ValueError('Expected exactly the 21 published Tasha spell rows')
    if previous.keys() != {row['id'] for row in rows}:
        raise ValueError('The saved projection has a different set of observations')
    corrected = erratum(folder / 'scag-errata.pdf')
    if set(scag) != {card for card in all_cards if card[0] in corrected} or len(scag) != 4:
        raise ValueError('Expected four shared digital IDs with the SCAG spell index')
    blade = only((card for card in rime if card[0] == 'Blade of Disaster'), 'Rime Blade of Disaster')
    if blade not in all_cards or {name for name, _ in rime} != {'Blade of Disaster', 'Create Magen', 'Frost Fingers'}:
        raise ValueError('Expected the same Blade of Disaster among three Rime index entries')

    raw_toc = (folder / 'toc.html').read_bytes()
    toc = Tree()
    toc.feed(raw_toc.decode('utf-8'))
    chapter = only(toc.root.find(lambda n: n.tag == 'a' and clean(n) == 'Spells' and
                                 n.attrs.get('href') == CHAPTER + '#Spells'), 'Magical Miscellany spell locator')
    chapter_urls = [PUBLISHER + CHAPTER, TOC + '/magical-miscellany', PUBLISHER + '/marketplace/sourcebooks/' + TASHA]
    receipts = json.loads((folder / 'route-receipts.json').read_text(encoding='utf-8-sig'))
    routes = {route['requestedUrl']: route for route in receipts}
    if len(routes) != len(receipts) or routes.keys() != {url for _, url in all_cards} | set(chapter_urls):
        raise ValueError('Unexpected Tasha receipt set')
    if any(route['bodyRead'] is not False for route in receipts):
        raise ValueError('Expected routes without reading the full card or chapter')
    chapter_routes = [routes[url] for url in chapter_urls]
    if [(r['status'], r['redirectUrl']) for r in chapter_routes] != [
        (301, chapter_urls[1]), (307, chapter_urls[2]), (301, MARKETPLACE + '/sourcebooks/' + TASHA),
    ]:
        raise ValueError('Unexpected Magical Miscellany chapter route')

    spells = []
    for page, tree, listings in [(1, first_tree, first), (2, second_tree, second)]:
        for name, url in listings:
            observed = scope[name.casefold()]
            facts, timing = primary_metadata(spell_row(tree, name, url))
            if facts != previous[observed['id']]:
                raise ValueError('Index facts disagree with the saved observation: ' + name)
            redirect_book = TASHA
            if name in corrected:
                if set(observed['sourceIds']) != {'108', '117'} or (
                    primary_metadata(spell_row(scag_tree, name, url)) != (facts, timing)
                ):
                    raise ValueError('Expected matching public SCAG and Tasha fields: ' + name)
                redirect_book = 'SRC-00013'
            elif (name, url) == blade:
                redirect_book = RIME
            route = routes[url]
            if (route['status'], route['redirectUrl']) != (303, MARKETPLACE + '/category/' + redirect_book):
                raise ValueError('Unexpected shared or single-source spell route: ' + name)
            spells.append({'name': name, 'observationId': observed['id'], 'observationSources': observed['sourceIds'],
                           'cardUrl': url, 'indexPage': page, 'indexFields': facts, 'indexTiming': timing,
                           'scagErrata': corrected.get(name), 'alsoInRimeIndex': (name, url) == blade, 'access': route})

    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014', 'sourceId': '117',
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'tashaIndexPages': [one, two], 'scagIndex': scag_proof, 'rimeIndex': rime_proof,
        'toc': {'url': TOC, 'sha256': digest(raw_toc), 'locator': PUBLISHER + chapter.attrs['href'],
                'routes': chapter_routes},
        'scagErrata': {'url': ERRATA_URL, 'sha256': ERRATA_SHA, 'page': 2, 'version': '2.2',
                       'personalUseNotice': True},
        'spells': spells, 'fullPublishedTextReviewed': False, 'printedVersionsEquivalent': None,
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
    print('21 Tasha cards, four shared SCAG IDs and a shared Rime ID verified')


if __name__ == '__main__':
    main()
