"""Compare QftIS equipment and magic item indexes while preserving Powered Armor source versions."""
import argparse
import json
from pathlib import Path
import re
import runpy

ROOT = Path(__file__).resolve().parents[1]
ADVENTURES = runpy.run_path(str(ROOT / 'scripts/audit-adventure-item-indexes-2014.py'))
Tree, only, clean, digest, read_page = (ADVENTURES[k] for k in ('Tree', 'only', 'clean', 'digest', 'read_page'))
PUBLISHER = 'https://www.dndbeyond.com'
MARKET = 'https://marketplace.dndbeyond.com/category/'
QFTIS = 'Quests from the Infinite Staircase'
FILTER_ID = '137'
FILTER_SLUG = 'quests-from-the-infinite-staircase'
STAFF_PATH = '/forums/d-d-beyond-general/release-issues-support/201008-quests-from-the-infinite-staircase-issues-and'
APPENDIX_PATH = '/sources/qftis/magic-items-and-technology#PoweredArmor'
ARMOR_PATH = '/equipment/21-powered-armor'
INPUTS = {
    'scope': 'catalog/scope-register-2014.json',
    'prior': 'catalog/item-publication-attribution-proposals-2014.json',
    'kwalish': 'catalog/d07-adventure-item-index-boundary-2014.json',
}


def load_html(folder, filename):
    raw = (folder / filename).read_bytes()
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    return tree.root, digest(raw)


def equipment_rows(root):
    listing = only(root.find(lambda n: n.tag == 'ul' and n.has('igear-listing')), 'equipment index')
    for row in listing.find(lambda n: n.has('list-row-equipment')):
        link = only(row.find(lambda n: n.tag == 'a' and n.attrs.get('href', '').startswith('/equipment/')), 'equipment link')
        path = link.attrs['href']
        match = re.fullmatch(r'/equipment/(\d+)-[a-z0-9-]+', path)
        if not match:
            raise ValueError(f'Unexpected equipment link: {path}')
        yield {
            'name': clean(link), 'itemId': match[1], 'cardUrl': PUBLISHER + path,
            'type': clean(only(row.find(lambda n: n.has('list-row-name-secondary-text')), 'equipment type')),
            'indexAttributes': clean(only(row.find(lambda n: n.has('list-row-damage-primary-text')), 'visible traits')),
            'indexNotes': clean(only(row.find(lambda n: n.has('list-row-notes')), 'equipment notes')),
        }


def require_route(folder, filename, card_url, product):
    receipt = json.loads((folder / filename).read_text(encoding='utf-8-sig'))
    if (receipt['requestedUrl'] != card_url or receipt['status'] != 303 or receipt['bodyRead'] is not False
            or receipt['redirectUrl'] != MARKET + product):
        raise ValueError(f'Unexpected redirect or body status: {card_url}')
    return receipt


def report(folder, date):
    texts = {name: (ROOT / path).read_text(encoding='utf-8') for name, path in INPUTS.items()}
    files = {name: json.loads(text) for name, text in texts.items()}
    names = ADVENTURES['observed_names'](files['scope']['records'])
    magic_index, magic_rows = read_page(folder, FILTER_ID, 1, 1, QFTIS, FILTER_SLUG)

    equipment, equipment_sha = load_html(folder, 'equipment-137.html')
    selector = only(equipment.find(lambda n: n.tag == 'select' and n.attrs.get('id') == 'filter-source'), 'equipment source filter')
    selected = only(selector.find(lambda n: n.tag == 'option' and 'selected' in n.attrs), 'selected equipment publication')
    if selected.attrs.get('value') != FILTER_ID or selected.attrs.get('id') != 'filter-source-' + FILTER_SLUG or clean(selected) != QFTIS:
        raise ValueError('The selected equipment publication changed')
    if any(equipment.find(lambda n: n.tag == 'a' and (n.attrs.get('rel') == 'next' or clean(n) == 'Next'))):
        raise ValueError('The equipment filter has further pages')
    gear = list(equipment_rows(equipment))
    if len(gear) != 7 or len(magic_rows) != 4 or len({row['cardUrl'] for row in [*magic_rows, *gear]}) != 11:
        raise ValueError('The public indexes changed')
    if any(row['name'] == 'Powered Armor' for row in magic_rows):
        raise ValueError('Powered Armor appeared in the magic item filter')

    qftis_armor = only((row for row in gear if row['name'] == 'Powered Armor'), 'QftIS equipment Powered Armor')
    all_equipment, broad_sha = load_html(folder, 'equipment-28.html')
    broad_armor = only((row for row in equipment_rows(all_equipment) if row['name'] == 'Powered Armor'), 'general equipment Powered Armor')
    if qftis_armor != broad_armor or qftis_armor['cardUrl'] != PUBLISHER + ARMOR_PATH:
        raise ValueError('Equipment indexes disagree on the Powered Armor card')
    qftis_route = require_route(folder, 'equipment-route.json', qftis_armor['cardUrl'], FILTER_SLUG)

    toc, toc_sha = load_html(folder, 'qftis-contents.html')
    heading = only(toc.find(lambda n: n.tag == 'a' and clean(n) == 'Powered Armor'), 'Powered Armor appendix heading')
    if heading.attrs['href'] != APPENDIX_PATH:
        raise ValueError('QftIS appendix locator changed')
    group = only((row for row in files['prior']['groups'] if row['name'] == 'powered armor'), 'prior item observations')
    earlier_qftis = only((row for row in group['observations'] if row['sourceIds'] == ['218']), 'earlier QftIS observation')
    witness = earlier_qftis['publicationWitness']
    if witness['targetUrl'] != PUBLISHER + APPENDIX_PATH:
        raise ValueError('The prior appendix locator is inconsistent')

    staff, staff_sha = load_html(folder, 'qftis-staff-thread.html')
    opening = only(staff.find(lambda n: n.attrs.get('id') == 'c1' and n.has('user-role-d-d-beyond-staff')), 'opening publisher staff reply')
    staff_body = only(opening.find(lambda n: n.attrs.get('id') == 'forum-post-body-1'), 'opening reply body')
    launch_date = only(opening.find(lambda n: n.attrs.get('itemprop') == 'dateCreated'), 'publisher post date').attrs['datetime']
    if not launch_date.startswith('2024-07-09T'):
        raise ValueError('The publisher launch witness date changed')
    headings = {clean(n) for n in staff_body.find(lambda n: n.tag in ('h3', 'h4'))}
    official_note = clean(staff_body).casefold()
    if not {'Powered Armor', 'CHARACTER OPTIONS: EQUIPMENT'}.issubset(headings) or not all(
        phrase in official_note for phrase in ("none of the powered armor's active abilities are supported", 'add and equip it')
    ):
        raise ValueError('The publisher equipment release note changed')

    source_observations = set()
    for row in [*magic_rows, *gear]:
        matched = names[ADVENTURES['key'](row['name'])]
        if row['cardUrl'] == PUBLISHER + '/magic-items/5355-keoghtoms-ointment':
            observation = only((o for o in matched if o['sourceIds'] == ['101']), 'Keoghtom DMG observation')
            row['access'] = require_route(folder, 'ointment-route.json', row['cardUrl'], 'dungeon-masters-guide')
        else:
            observation = only((o for o in matched if o['sourceIds'] == ['218']), row['name'] + ' QftIS observation')
            source_observations.add(observation['id'])
        row['observation'] = observation

    expected = {o['id'] for o in files['scope']['records'] if o['section'] == 'items' and '218' in o['sourceIds']}
    if source_observations != expected or len(source_observations) != 10:
        raise ValueError('The set of QftIS reference observations changed')
    kwalish = only((row for row in files['kwalish']['sources']['153']['rows']
                    if row['name'] == 'Powered Armor'), 'Kwalish card')
    older_observation = only((row for row in kwalish['exactNameObservations'] if row['sourceIds'] == ['153']), 'Kwalish observation')
    if earlier_qftis['observationId'] != qftis_armor['observation']['id'] or kwalish['itemId'] == qftis_armor['itemId']:
        raise ValueError('Published equipment and wonder records must stay distinct')

    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014',
        'inputSha256': {path: digest(texts[key].encode()) for key, path in INPUTS.items()},
        'equipmentIndex': {'url': PUBLISHER + '/equipment?filter-source=137', 'sha256': equipment_sha, 'rows': gear},
        'magicIndex': {**magic_index, 'rows': magic_rows},
        'publishedObservationCount': len(source_observations),
        'poweredArmor': {
            'kwalish': {'observation': older_observation, 'itemId': kwalish['itemId'], 'category': 'magic-items',
                        'rarity': kwalish['rarity'], 'type': kwalish['type'], 'access': kwalish['cardAccess']},
            'qftis': {'observation': qftis_armor['observation'], 'itemId': qftis_armor['itemId'], 'category': 'equipment',
                      'type': qftis_armor['type'], 'indexAttributes': qftis_armor['indexAttributes'], 'access': qftis_route,
                      'toc': {'url': PUBLISHER + '/sources/dnd/qftis', 'sha256': toc_sha, 'itemUrl': PUBLISHER + APPENDIX_PATH},
                      'equipmentCrossCheck': {'url': PUBLISHER + '/equipment?page=28', 'sha256': broad_sha},
                      'launchNote': {'url': PUBLISHER + STAFF_PATH + '#c1', 'sha256': staff_sha,
                                     'publishedOn': launch_date.split('T', 1)[0], 'category': 'equipment',
                                     'equipSupportedAtLaunch': True, 'activeAbilitiesSupportedAtLaunch': False}},
            'printEquivalence': 'unverified', 'fullRulesReviewed': False, 'reusePermission': 'not-established',
            'mergeObservations': False, 'canonicalId': None,
        },
        'approvedDenominator': None,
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
    print(f"{result['publishedObservationCount']} QftIS names, 11 rows across two indexes, two Powered Armor digital records")


if __name__ == '__main__':
    main()
