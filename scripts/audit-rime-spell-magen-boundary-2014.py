"""Audit two source spells and the distinct Magen creature cards in Icewind Dale."""
import argparse
import json
from pathlib import Path
import re
import runpy

ROOT = Path(__file__).resolve().parents[1]
PARSERS = runpy.run_path(str(ROOT / 'scripts/audit-kwalish-spell-source-boundary-2014.py'))
Tree, only, clean, digest, primary_metadata, spell_row = (
    PARSERS[name] for name in ('Tree', 'only', 'clean', 'digest', 'primary_metadata', 'spell_row')
)
PUBLISHER = PARSERS['PUBLISHER']
METADATA, SCOPE = PARSERS['METADATA'], PARSERS['SCOPE']
SOURCE_ID = '120'
BOOK = 'icewind-dale-rime-of-the-frostmaiden'
TOC = PUBLISHER + '/sources/dnd/idrotf'
OLD_TOC = PUBLISHER + '/sources/idrotf'
INDEX = PUBLISHER + '/spells?filter-source=66'
BESTIARY = PUBLISHER + '/monsters?filter-source=66&filter-search=Magen'
SUPPORT = PUBLISHER + '/forums/d-d-beyond-general/release-issues-support/81555-icewind-dale-rime-of-the-frostmaiden-issues-and?page=2'
MARKETPLACE = 'https://marketplace.dndbeyond.com/category/' + BOOK
SPELLS = {'Create Magen', 'Frost Fingers'}
VARIANTS = {'Demos Magen', 'Galvan Magen', 'Hypnos Magen'}
APPENDICES = {'Appendix C: Creatures': '/appendix-c-creatures', 'Wizard Spells': '/appendix-d-magic#WizardSpells'}


def tree_for(raw):
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    return tree.root


def historic_staff_notice(raw):
    root = tree_for(raw)
    post = only(root.find(lambda n: n.tag == 'li' and n.attrs.get('itemtype') == 'http://schema.org/Comment' and
                          any(n.find(lambda a: a.tag == 'a' and a.attrs.get('href') == '?comment=34' and
                                     a.has('j-comment-link')))), 'publisher support comment 34')
    author = only(post.find(lambda n: n.tag == 'span' and n.has('user-role-d-d-beyond-staff') and
                            n.has('user-is-dev') and clean(n) == 'GPyromania'), 'publisher staff author')
    date = only(post.find(lambda n: n.tag == 'abbr' and n.attrs.get('title') == '09 15 2020 18:51:15 UTC'),
                'staff reply date')
    only(post.find(lambda n: n.tag == 'p' and
                             'if you purchase Create Magen, you will be granted the 3 additional monsters' in clean(n)),
                   'historical bundle notice')
    return {'url': SUPPORT + '#c34', 'sha256': digest(raw), 'date': date.attrs['title'],
            'staffAuthor': clean(author), 'reportedLinkedMonsterEntitlements': 3, 'currentPurchaseVerified': False}


def report(folder, date):
    texts = {file: (ROOT / file).read_text(encoding='utf-8') for file in (SCOPE, METADATA)}
    rows = [row for row in json.loads(texts[SCOPE])['records'] if SOURCE_ID in row['sourceIds'] and
            row['names'].get('en', '').casefold() in {name.casefold() for name in SPELLS | VARIANTS}]
    scope = {row['names']['en'].casefold(): row for row in rows}
    previous = {row['pageId']: row['fields'] for row in json.loads(texts[METADATA])['records'] if SOURCE_ID in row['sourceIds']}
    if len(rows) != 5 or len(scope) != 5 or previous.keys() != {r['id'] for r in rows if r['section'] == 'spells'}:
        raise ValueError('Expected two spell observations and three distinct creature observations')
    raw_spells = (folder / 'spells-66-page-1.html').read_bytes()
    listings = PARSERS['SPELL_FILTERS']['parse_page'](raw_spells.decode('utf-8'), '66', BOOK, 1, 1)
    if {name for name, _ in listings} != SPELLS | {'Blade of Disaster'} or len(listings) != 3:
        raise ValueError('Unexpected public Rime spell listing')
    spell_tree = tree_for(raw_spells)
    raw_monsters = (folder / 'monsters-66-page-1.html').read_bytes()
    monster_tree = tree_for(raw_monsters)
    field = only(monster_tree.find(lambda n: n.tag == 'input' and n.attrs.get('id') == 'filter-search'), 'monster name query')
    only(monster_tree.find(lambda n: n.tag == 'option' and n.attrs.get('id') == 'filter-source-' + BOOK and
                                      n.attrs.get('value') == '66' and 'selected' in n.attrs), 'monster source filter')
    listing = only(monster_tree.find(lambda n: n.tag == 'ul' and n.has('rpgmonster-listing')), 'monster listing')
    links = [(clean(node), node.attrs['href']) for node in listing.find(lambda n: n.tag == 'a' and
             re.fullmatch(r'/monsters/\d+-[a-z-]+-magen', n.attrs.get('href', '')) is not None)]
    if field.attrs.get('value') != 'Magen' or {name for name, _ in links} != VARIANTS or len(links) != 3:
        raise ValueError('Expected three distinct Magen cards in the Rime monster search')

    raw_toc = (folder / 'toc.html').read_bytes()
    toc = tree_for(raw_toc)
    locators = {}
    for label, path in APPENDICES.items():
        anchor = only(toc.find(lambda n: n.tag == 'a' and clean(n) == label and n.attrs.get('href') == OLD_TOC + path),
                      label + ' public TOC entry')
        locators[label] = anchor.attrs['href']
    receipts = json.loads((folder / 'route-receipts.json').read_text(encoding='utf-8-sig'))
    routes = {route['requestedUrl']: route for route in receipts}
    spell_urls = {url for name, url in listings if name in SPELLS}
    creature_urls = {PUBLISHER + path for _, path in links}
    if len(routes) != len(receipts) or routes.keys() != spell_urls | creature_urls | {url.split('#')[0] for url in locators.values()}:
        raise ValueError('Unexpected receipt set for the five cards and two appendices')
    if any(route['bodyRead'] is not False for route in receipts):
        raise ValueError('Expected routes without reading the full card or appendix')
    for url in spell_urls | creature_urls:
        if (routes[url]['status'], routes[url]['redirectUrl']) != (303, MARKETPLACE):
            raise ValueError('Unexpected Rime card route: ' + url)
    for url in locators.values():
        article = url.split('#')[0]
        if (routes[article]['status'], routes[article]['redirectUrl']) != (301, article.replace(OLD_TOC, TOC)):
            raise ValueError('Unexpected Rime appendix first redirect: ' + article)

    spells = []
    for name, url in listings:
        if name not in SPELLS:
            continue
        observed = scope[name.casefold()]
        facts, timing = primary_metadata(spell_row(spell_tree, name, url))
        if observed['section'] != 'spells' or facts != previous[observed['id']]:
            raise ValueError('Rime spell metadata disagrees with the original observation: ' + name)
        spells.append({'name': name, 'observationId': observed['id'], 'cardUrl': url,
                       'indexFields': facts, 'indexTiming': timing, 'access': routes[url]})

    forms = []
    for name, path in links:
        observed = scope[name.casefold()]
        url = PUBLISHER + path
        row = only(listing.find(lambda n: n.has('info') and n.attrs.get('data-type') == 'monsters' and
                   n.attrs.get('data-slug') == path.removeprefix('/monsters/')), name + ' public bestiary row')
        facts = {field: clean(only(row.find(lambda n: n.has(css)), field)) for field, css in
                 [('challenge', 'monster-challenge'), ('type', 'monster-type'), ('size', 'monster-size')]}
        if observed['section'] != 'bestiary' or facts['type'] != 'Construct' or facts['size'] != 'Medium':
            raise ValueError('Unexpected Magen observation or public bestiary fields: ' + name)
        forms.append({'name': name, 'observationId': observed['id'], 'cardUrl': url, 'indexFields': facts,
                      'access': routes[url]})
    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014', 'sourceId': SOURCE_ID,
        'inputSha256': {path: digest(text.encode()) for path, text in texts.items()},
        'spellIndex': {'url': INDEX, 'sha256': digest(raw_spells), 'visibleCards': 3},
        'monsterSearch': {'url': BESTIARY, 'sha256': digest(raw_monsters), 'visibleCards': 3},
        'toc': {'url': TOC, 'sha256': digest(raw_toc), 'locators': locators,
                'firstRedirects': [routes[url.split('#')[0]] for url in locators.values()]},
        'spells': spells, 'magenVariants': forms,
        'oldPublisherEntitlementNote': historic_staff_notice((folder / 'support.html').read_bytes()),
        'fullSpellOrStatBlockReviewed': False, 'bindingBetweenSpellAndCurrentEntitlementsVerified': False,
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
    print('Two Rime spells, three Magen cards and the historical staff note verified')


if __name__ == '__main__':
    main()
