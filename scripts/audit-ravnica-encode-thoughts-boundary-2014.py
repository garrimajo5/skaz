"""Audit Ravnica's cantrip index separately from a historical builder notice."""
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
SOURCE = '112'
BOOK = 'guildmasters-guide-to-ravnica'
INDEX = PUBLISHER + '/spells?filter-source=38'
TOC = PUBLISHER + '/sources/dnd/ggtr'
CHAPTER = PUBLISHER + '/compendium/rules/ggtr/house-dimir'
MARKET = 'https://marketplace.dndbeyond.com'
CHAOS_INDEX = 'catalog/xge-eepc-spell-locators-2014.json'
ENCODE = ('Encode Thoughts', PUBLISHER + '/spells/83532-encode-thoughts')
CHAOS = ('Chaos Bolt', PUBLISHER + '/spells/14761-chaos-bolt')
SUPPORT = PUBLISHER + '/forums/d-d-beyond-general/bugs-support/63598-dimir-operative-spells#c9'


def listing(path):
    raw = path.read_bytes()
    text = raw.decode('utf-8')
    return PARSERS['SPELL_FILTERS']['parse_page'](text, '38', BOOK, 1, 1), tree_for(raw), digest(raw)


def tree_for(raw):
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    return tree.root


def wizard_index(folder, file, value, edition, facts, timing):
    visible, root, sha = listing(folder / file)
    selection = only(root.find(lambda n: n.tag == 'select' and n.attrs.get('id') == 'filter-class'), 'class selector')
    group = only(selection.find(lambda n: n.tag == 'optgroup' and n.attrs.get('label') == edition), 'class edition')
    option = only(selection.find(lambda n: n.tag == 'option' and 'selected' in n.attrs), 'one selected class')
    if option.attrs.get('value') != value or clean(option) != 'Wizard' or not any(group.find(lambda n: n is option)):
        raise ValueError('The selected Wizard filter is in the wrong edition')
    if visible != [ENCODE] or primary_metadata(spell_row(root, *ENCODE)) != (facts, timing):
        raise ValueError('The Wizard filter no longer shows the same cantrip')
    return {'url': INDEX + '&filter-class=' + value, 'sha256': sha, 'classId': value, 'editionGroup': edition,
            'visibleCard': ENCODE[1]}


def historic_notice(raw):
    root = tree_for(raw)
    post = only(root.find(lambda n: n.tag == 'div' and n.attrs.get('id') == 'c9' and
                          n.has('user-role-d-d-beyond-staff') and n.has('user-is-dev')), 'publisher staff reply 9')
    author = only(post.find(lambda n: n.tag == 'span' and n.attrs.get('itemprop') == 'name' and
                            clean(n) == 'Halfwing'), 'staff author')
    date = only(post.find(lambda n: n.tag == 'abbr' and n.attrs.get('title') == '09 16 2021 12:41:40 UTC'),
                'staff reply date')
    only(post.find(lambda n: n.tag == 'p' and
                   "the Dimir Operative background only adds the spell to your spellcasting classes' spell lists" in clean(n) and
                   'you still need to choose to learn the spell' in clean(n)), 'historical learn-choice explanation')
    return {'url': SUPPORT, 'sha256': digest(raw), 'date': date.attrs['title'], 'staffAuthor': clean(author),
            'reportedBackground': 'Dimir Operative', 'reportedSeparateLearningChoice': True,
            'currentCharacterBuilderChecked': False}


def report(folder, date):
    texts = {file: (ROOT / file).read_text(encoding='utf-8') for file in (SCOPE, METADATA, CHAOS_INDEX)}
    rows = json.loads(texts[SCOPE])['records']
    scope = only((row for row in rows if row['section'] == 'spells' and SOURCE in row['sourceIds']), 'one Ravnica spell')
    if scope['names']['en'].casefold() != ENCODE[0].casefold():
        raise ValueError('Expected the Encode Thoughts observation')
    previous = only((row for row in json.loads(texts[METADATA])['records'] if SOURCE in row['sourceIds']),
                    'one Ravnica metadata observation')
    visible, root, sha = listing(folder / 'spells-38-page-1.html')
    if visible != [CHAOS, ENCODE]:
        raise ValueError('The source filter no longer has the recorded two cards')
    facts, timing = primary_metadata(spell_row(root, *ENCODE))
    if previous['pageId'] != scope['id'] or facts != previous['fields']:
        raise ValueError('Encode Thoughts facts disagree with the original observation')
    older = only((row for row in json.loads(texts[CHAOS_INDEX])['records'] if row['cardUrl'] == CHAOS[1]),
                 'earlier Chaos Bolt locator')
    if older['observationId'] != 'dndsu:spells:464' or older['originalSourceIds'] != ['109']:
        raise ValueError('Expected the pre-existing XGE Chaos Bolt observation')

    raw_toc = (folder / 'toc.html').read_bytes()
    toc = tree_for(raw_toc)
    titles = {'Background: Dimir Operative': 'BackgroundDimirOperative', 'Dimir Guild Spells': 'DimirGuildSpells'}
    locators = {}
    for label, fragment in titles.items():
        anchor = only(toc.find(lambda n: n.tag == 'a' and clean(n) == label and n.attrs.get('href') == CHAPTER + '#' + fragment),
                      'contents locator for ' + label)
        locators[label] = anchor.attrs['href']
    chapter_urls = [CHAPTER, PUBLISHER + '/sources/ggtr/house-dimir', TOC + '/house-dimir',
                    PUBLISHER + '/marketplace/sourcebooks/' + BOOK]
    receipts = json.loads((folder / 'route-receipts.json').read_text(encoding='utf-8-sig'))
    routes = {route['requestedUrl']: route for route in receipts}
    if len(routes) != len(receipts) or routes.keys() != {ENCODE[1], CHAOS[1]} | set(chapter_urls):
        raise ValueError('Unexpected Ravnica receipt set')
    if any(route['bodyRead'] is not False for route in receipts):
        raise ValueError('Expected routes without reading the full card or chapter')
    chapter_routes = [routes[url] for url in chapter_urls]
    if [(r['status'], r['redirectUrl']) for r in chapter_routes] != [
        (301, chapter_urls[1]), (301, chapter_urls[2]), (307, chapter_urls[3]), (301, MARKET + '/sourcebooks/' + BOOK),
    ]:
        raise ValueError('Unexpected House Dimir chapter route')
    for card, target in [(ENCODE, BOOK), (CHAOS, 'xanathars-guide-to-everything')]:
        route = routes[card[1]]
        if (route['status'], route['redirectUrl']) != (303, MARKET + '/category/' + target):
            raise ValueError('Unexpected public spell route: ' + card[0])
    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014', 'sourceId': SOURCE,
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'baseIndex': {'url': INDEX, 'sha256': sha, 'rowCount': len(visible)},
        'spell': {'name': ENCODE[0], 'cardUrl': ENCODE[1], 'observationId': scope['id'],
                  'indexFields': facts, 'indexTiming': timing, 'access': routes[ENCODE[1]]},
        'crossIndexedChaosBolt': {**older, 'access': routes[CHAOS[1]]},
        'wizardFilters': [wizard_index(folder, 'wizard-5e.html', '8', '5e Core Rules', facts, timing),
                          wizard_index(folder, 'wizard-5-5e.html', '2190886', '5.5e Core Rules', facts, timing)],
        'toc': {'url': TOC, 'sha256': digest(raw_toc), 'locators': locators, 'routes': chapter_routes},
        'historicStaffNote': historic_notice((folder / 'support.html').read_bytes()),
        'printedVersionEstablished': False, 'fullSpellOrBackgroundTextReviewed': False,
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
    print('Encode Thoughts, two Wizard views and the historical learning choice verified')


if __name__ == '__main__':
    main()
