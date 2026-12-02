"""Audit the publisher's two item filters without treating their rows as source grants."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import re
import runpy

ROOT = Path(__file__).resolve().parents[1]
PUBLISHER = 'https://www.dndbeyond.com'
MARKET = 'https://marketplace.dndbeyond.com/category/'
SHARED = runpy.run_path(str(ROOT / 'scripts/audit-fiendish-folio-index.py'))
Tree, only, clean = (SHARED[k] for k in ('Tree', 'only', 'clean'))

FILTERS = {
    '40': ('153', 'Lost Laboratory of Kwalish', 'lost-laboratory-of-kwalish', 1),
    '56': ('161', 'Infernal Machine Rebuild', 'infernal-machine-rebuild', 2),
}
OTHER_ROUTES = {
    '5344': 'dungeon-masters-guide',
    '5580': 'SRC-00010',
    '602376': 'SRC-00043',
    '5356': 'dungeon-masters-guide',
    '254337': 'waterdeep-dragon-heist',
    '27113': '3710000',
}
SPELL_GEM_ROUTE_SAMPLES = ('5536', '5542', '5544')
IMR_ROUTES = ('1144990', '1145000', '1146257', '1145872', '1144419', '1143978', '1147023', '1146940')


def key(name):
    return ' '.join(name.casefold().replace('’', "'").split())


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_page(folder, filter_id, page, last_page, title, option_slug):
    url = f'/magic-items?filter-source={filter_id}'
    raw = (folder / f'{filter_id}-page-{page}.html').read_bytes()
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    root = tree.root
    selector = only(root.find(lambda n: n.tag == 'select' and n.attrs.get('id') == 'filter-source'), 'source filter')
    selected = only(selector.find(lambda n: n.tag == 'option' and 'selected' in n.attrs), 'selected source')
    if selected.attrs.get('value') != filter_id or selected.attrs.get('id') != 'filter-source-' + option_slug or clean(selected) != title:
        raise ValueError(f'Incorrect selected source: {filter_id}')
    next_links = {n.attrs['href'] for n in root.find(lambda n: n.tag == 'a' and
                  (n.attrs.get('rel') == 'next' or clean(n) == 'Next'))}
    expected = {f'{url}&page={page + 1}'} if page < last_page else set()
    if next_links != expected:
        raise ValueError(f'Pagination changed: {filter_id} page {page}')

    listing = only(root.find(lambda n: n.tag == 'ul' and n.has('rpgmagic-item-listing')), 'item results')
    rows = []
    for row in listing.find(lambda n: n.has('info') and n.attrs.get('data-type') == 'magic-items'):
        name_cell = only(row.find(lambda n: n.has('item-name')), 'item name')
        anchor = only(name_cell.find(lambda n: n.tag == 'a' and n.attrs.get('href', '').startswith('/magic-items/')), 'item link')
        path = anchor.attrs['href']
        match = re.fullmatch(r'/magic-items/(\d+)-[a-z0-9-]+', path)
        if not match:
            raise ValueError(f'Unrecognized publisher item URL: {path}')
        rows.append({
            'name': clean(anchor), 'itemId': match[1], 'cardUrl': PUBLISHER + path,
            'rarity': clean(only(name_cell.find(lambda n: n.has('rarity')), 'rarity')),
            'type': clean(only(row.find(lambda n: n.has('item-type')), 'item type')),
            'indexAttunement': clean(only(row.find(lambda n: n.has('requires-attunement')), 'attunement')),
        })
    return {'url': PUBLISHER + url + (f'&page={page}' if page > 1 else ''),
            'page': page, 'nextPage': page + 1 if next_links else None, 'bytes': len(raw), 'sha256': digest(raw),
            'rowCount': len(rows)}, rows


def observed_names(scope_rows):
    names = defaultdict(list)
    for row in scope_rows:
        if row['section'] == 'items':
            names[key(row['names']['en'])].append({'id': row['id'], 'sourceIds': row['sourceIds']})
    return names


def report(folder, checked_on):
    scope_path = 'catalog/scope-register-2014.json'
    ioun_path = 'catalog/d07-ioun-source-boundary-2014.json'
    inputs = {path: (ROOT / path).read_text(encoding='utf-8') for path in (scope_path, ioun_path)}
    scope = json.loads(inputs[scope_path])
    ioun = json.loads(inputs[ioun_path])
    names = observed_names(scope['records'])
    ioun_refs = {v['itemId']: v for v in ioun['variants']}
    gem_reference = only(names['spell gem'], 'Spell Gem reference')
    if gem_reference != {'id': 'dndsu:items:2373', 'sourceIds': ['129']}:
        raise ValueError('Spell Gem reference changed')

    receipts = {}
    for filename in ('route-receipts.json', 'cross-route-receipts.json'):
        for row in json.loads((folder / filename).read_text(encoding='utf-8-sig')):
            url = row['requestedUrl']
            if url in receipts or row['status'] != 303 or row.get('bodyRead') is not False:
                raise ValueError(f'Invalid access receipt: {url}')
            receipts[url] = {'status': row['status'], 'redirectUrl': row['redirectUrl'], 'bodyRead': False}
    for v in ioun_refs.values():
        card = v['cardAccess']
        receipts[card['requestedUrl']] = {'redirectUrl': card['finalUrl'], 'bodyRead': card['bodyRead'],
                                          'detail': 'see Ioun Stone access evidence'}

    result = {}
    item_ids = set()
    routes_used = set()
    for filter_id, (source_id, title, option_slug, page_count) in FILTERS.items():
        pages, data = [], []
        for page in range(1, page_count + 1):
            evidence, rows = read_page(folder, filter_id, page, page_count, title, option_slug)
            pages.append(evidence)
            data.extend(rows)

        group_counts = Counter()
        for row in data:
            item_id = row['itemId']
            if item_id in item_ids:
                raise ValueError(f'Overlapping or repeated publisher identifier: {item_id}')
            item_ids.add(item_id)

            exact_observations = names[key(row['name'])]
            if item_id in ioun_refs:
                variant = ioun_refs[item_id]
                if variant['sourceId'] != source_id or variant['name'] != row['name'] or exact_observations:
                    raise ValueError('Ioun variant and grouping evidence disagree')
                category = 'ioun-stone-family'
                row['familyObservation'] = ioun['referenceObservation']
            elif row['name'] == 'Spell Gem' or re.fullmatch(r'Spell Gem \([A-Za-z ]+\)', row['name']):
                if source_id != '161':
                    raise ValueError('Spell gem in unexpected source filter')
                category = 'spell-gem-family'
                row['familyObservation'] = gem_reference['id']
            elif any(source_id in o['sourceIds'] for o in exact_observations):
                category = 'exact-name-same-source-observation'
            elif exact_observations:
                category = 'exact-name-other-source-observation'
            else:
                category = 'name-absent-from-reference'
            row['relationship'] = category
            if exact_observations:
                row['exactNameObservations'] = exact_observations
            group_counts[category] += 1
            if row['cardUrl'] in receipts:
                row['cardAccess'] = receipts[row['cardUrl']]
                routes_used.add(row['cardUrl'])

            target = row.get('cardAccess', {}).get('redirectUrl')
            if item_id in IMR_ROUTES and target != MARKET + 'SRC-00056':
                raise ValueError(f'Infernal Machine marketplace route changed: {item_id}')
            if item_id in SPELL_GEM_ROUTE_SAMPLES and target != MARKET + 'SRC-00009':
                raise ValueError(f'Spell Gem marketplace route changed: {item_id}')
            if item_id in OTHER_ROUTES and target != MARKET + OTHER_ROUTES[item_id]:
                raise ValueError(f'Other marketplace route changed: {item_id}')
        result[source_id] = {'filterId': filter_id, 'title': title, 'pages': pages,
                             'countsByRelationship': dict(group_counts), 'rows': data}

    if routes_used != set(receipts):
        raise ValueError('Access receipt without a filter row')
    return {
        'schemaVersion': 1, 'checkedOn': checked_on, 'rulesetCandidate': '5e-2014',
        'inputSha256': {path: digest(text.encode()) for path, text in inputs.items()},
        'sources': result, 'acceptedCanonicalUnits': 0, 'approvedDenominator': None,
        'fullAppendicesReviewed': False, 'reusePermission': 'not-established-for-these-source-claims',
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture_directory', type=Path)
    parser.add_argument('--checked-on', required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if args.output.resolve().is_relative_to(args.capture_directory.resolve()):
        parser.error('Output must stay separate from the captured files')
    evidence = report(args.capture_directory, args.checked_on)
    args.output.write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
    print(json.dumps({source: s['countsByRelationship'] for source, s in evidence['sources'].items()}))


if __name__ == '__main__':
    main()
