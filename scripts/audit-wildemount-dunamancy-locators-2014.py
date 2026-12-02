"""Audit the Wildemount public spell views without treating search as a catalog."""
import argparse
import json
from pathlib import Path
import re
import runpy

ROOT = Path(__file__).resolve().parents[1]
PARSERS = runpy.run_path(str(ROOT / 'scripts/audit-kwalish-spell-source-boundary-2014.py'))
Tree, only, clean, digest = (PARSERS[name] for name in ('Tree', 'only', 'clean', 'digest'))
PUBLISHER = PARSERS['PUBLISHER']
SCOPE = PARSERS['SCOPE']
SHAPE_LOCATORS = 'catalog/xge-eepc-spell-locators-2014.json'
SOURCE_ID = '116'
BOOK = 'explorers-guide-to-wildemount'
INDEX = PUBLISHER + '/spells?filter-source=59'
SEARCH = PUBLISHER + '/spells?filter-search=Gift%20of%20Alacrity'
TOC = PUBLISHER + '/sources/dnd/egtw'
CHAPTER = '/sources/egtw/character-options-subclasses'
ARTICLE = PUBLISHER + '/posts/757-spell-spotlight-dunamancy'
MARKETPLACE = 'https://marketplace.dndbeyond.com'
CARD_PATH = re.compile(r'/spells/\d+-[a-z0-9-]+')
SHAPE_WATER = 'https://www.dndbeyond.com/spells/2397-shape-water'


def tree_for(raw):
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    return tree.root


def editorial(raw, scope):
    root = tree_for(raw)
    canonical = only(root.find(lambda n: n.tag == 'link' and n.attrs.get('rel') == 'canonical'), 'editorial canonical')
    article = only(root.find(lambda n: n.tag == 'article' and n.has('p-article')), 'editorial body')
    body = clean(article).casefold()
    anchors = ('contains 15 dunamancy spells', 'graviturgy and chronurgy', 'restricted to the wizard class',
               'further restricted to certain subclasses', 'the dm can allow other spellcasters')
    if canonical.attrs.get('href') != ARTICLE or not all(anchor in body for anchor in anchors):
        raise ValueError('The scoped editorial count or access evidence changed')
    only(article.find(lambda n: n.tag == 'a' and clean(n) == 'chapter 4' and
                      n.attrs.get('href') == PUBLISHER + CHAPTER), 'editorial chapter link')
    links = {}
    for link in article.find(lambda n: n.tag == 'a'):
        name = clean(link).casefold()
        href = link.attrs.get('href', '')
        if name in scope and CARD_PATH.fullmatch(href):
            url = PUBLISHER + href
            if name in links and links[name] != url:
                raise ValueError('More than one editorial locator for ' + name)
            links[name] = url
    if len(links) != 10 or len(set(links.values())) != 10:
        raise ValueError('The editorial must expose ten separate named locators')
    return links


def report(folder, date):
    texts = {file: (ROOT / file).read_text(encoding='utf-8') for file in (SCOPE, SHAPE_LOCATORS)}
    rows = [row for row in json.loads(texts[SCOPE])['records'] if row['section'] == 'spells' and SOURCE_ID in row['sourceIds']]
    scope = {row['names']['en'].casefold(): row for row in rows}
    if len(rows) != 15 or len(scope) != 15:
        raise ValueError('Expected fifteen separate Wildemount observations')
    shape = only((row for row in json.loads(texts[SHAPE_LOCATORS])['records'] if row['cardUrl'] == SHAPE_WATER),
                 'Shape Water locator from the earlier audit')
    if shape['observationId'] != 'dndsu:spells:414' or set(shape['originalSourceIds']) != {'107', '109'}:
        raise ValueError('Unexpected Shape Water provenance in the existing XGE/EEPC audit')
    raw_index = (folder / 'spells-59-page-1.html').read_bytes()
    listings = PARSERS['SPELL_FILTERS']['parse_page'](raw_index.decode('utf-8'), '59', BOOK, 1, 1)
    if listings != [('Shape Water', SHAPE_WATER)]:
        raise ValueError('The observed Wildemount filter no longer has the same one returned card')

    raw_search = (folder / 'gift-sample.html').read_bytes()
    search_tree = tree_for(raw_search)
    field = only(search_tree.find(lambda n: n.tag == 'input' and n.attrs.get('id') == 'filter-search'), 'name field')
    listing = only(search_tree.find(lambda n: n.tag == 'ul' and n.has('rpgspell-listing')), 'spell name results')
    only(listing.find(lambda n: n.has('no-results')), 'empty search result')
    if field.attrs.get('value') != 'Gift of Alacrity' or any(listing.find(lambda n: n.tag == 'a')):
        raise ValueError('The single Gift of Alacrity name search does not have the recorded empty result')

    raw_toc = (folder / 'toc.html').read_bytes()
    toc = tree_for(raw_toc)
    chapter = only(toc.find(lambda n: n.tag == 'a' and clean(n) == 'Dunamancy Spells' and
                            n.attrs.get('href') == CHAPTER + '#DunamancySpells'), 'dunamancy spells locator')
    chapter_urls = [PUBLISHER + CHAPTER, TOC + '/character-options-subclasses',
                    PUBLISHER + '/marketplace/sourcebooks/' + BOOK]
    raw_article = (folder / 'editorial.html').read_bytes()
    links = editorial(raw_article, scope)
    receipts = json.loads((folder / 'route-receipts.json').read_text(encoding='utf-8-sig'))
    routes = {route['requestedUrl']: route for route in receipts}
    if len(routes) != len(receipts) or routes.keys() != set(links.values()) | set(chapter_urls):
        raise ValueError('Unexpected set of Wildemount receipts')
    if any(route['bodyRead'] is not False for route in receipts):
        raise ValueError('Expected routes without reading the full card or chapter')
    chapter_routes = [routes[url] for url in chapter_urls]
    if [(r['status'], r['redirectUrl']) for r in chapter_routes] != [
        (301, chapter_urls[1]), (307, chapter_urls[2]), (301, MARKETPLACE + '/sourcebooks/' + BOOK),
    ]:
        raise ValueError('Unexpected character options chapter route')

    spells = []
    for key, row in scope.items():
        route = routes[links[key]] if key in links else None
        if route and (route['status'] != 303 or route['redirectUrl'] != MARKETPLACE + '/category/' + BOOK):
            raise ValueError('Unexpected Dunamancy card route: ' + key)
        spells.append({'name': row['names']['en'], 'observationId': row['id'],
                       'editorialCardUrl': links.get(key), 'access': route})
    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014', 'sourceId': SOURCE_ID,
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'baseIndex': {'url': INDEX, 'sha256': digest(raw_index), 'visibleCards': 1, 'onlyCard': shape},
        'nameSearch': {'url': SEARCH, 'sha256': digest(raw_search), 'query': 'Gift of Alacrity', 'visibleCards': 0},
        'toc': {'url': TOC, 'sha256': digest(raw_toc), 'locator': PUBLISHER + chapter.attrs['href'],
                'routes': chapter_routes},
        'editorial': {'url': ARTICLE, 'sha256': digest(raw_article), 'describedSpellCount': 15,
                      'linkedSpells': len(links), 'defaultWizardTraditions': ['graviturgy', 'chronurgy'],
                      'dmMayAllowOtherCasters': True, 'perSpellEligibilityVerified': False},
        'spells': spells, 'fullPublishedTextReviewed': False, 'characterBuilderChecked': False,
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
    print('Fifteen Wildemount observations and ten publisher editorial locators kept apart from search output')


if __name__ == '__main__':
    main()
