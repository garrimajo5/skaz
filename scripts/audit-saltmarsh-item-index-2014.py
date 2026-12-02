"""Compare the Saltmarsh item filter with existing names and the organized-play supplement."""
import argparse
import json
from pathlib import Path
import runpy

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
ADVENTURES = runpy.run_path(str(ROOT / 'scripts/audit-adventure-item-indexes-2014.py'))
digest, read_page, Tree, only, clean = (ADVENTURES[k] for k in ('digest', 'read_page', 'Tree', 'only', 'clean'))
MARKET = 'https://marketplace.dndbeyond.com/category/'
ERRATA = 'https://www.dndbeyond.com/sources/dnd/sae/ghosts-of-saltmarsh'
SOURCE_FILES = {
    'scope': 'catalog/scope-register-2014.json',
    'prior': 'catalog/d07-saltmarsh-item-locators-2014.json',
    'imr': 'catalog/d07-adventure-item-index-boundary-2014.json',
    'oota': 'catalog/d07-spell-gem-source-boundary-2014.json',
}


def report(folder, date):
    texts = {name: (ROOT / path).read_text(encoding='utf-8') for name, path in SOURCE_FILES.items()}
    files = {name: json.loads(text) for name, text in texts.items()}
    names = ADVENTURES['observed_names'](files['scope']['records'])
    imr = files['imr']['sources']['161']['rows']
    oota = files['oota']['otherIndexRows']
    index, rows = read_page(folder, '43', 1, 1, 'Ghosts of Saltmarsh', 'ghosts-of-saltmarsh')
    direct = json.loads((folder / 'saltmarsh-route-receipts.json').read_text(encoding='utf-8-sig'))
    new_routes = {row['requestedUrl']: row for row in direct}
    if len(new_routes) != len(direct):
        raise ValueError('Repeated access receipt')

    reused = {}
    for previous, item_id, source in ((imr, '602376', '161'), (imr, '5356', '161'), (oota, '5408', '129')):
        row = only((item for item in previous if item['itemId'] == item_id), 'reused identical card')
        reused[row['cardUrl']] = (row.get('cardAccess') or row.get('access'), source)

    found = set()
    for row in rows:
        name = row['name']
        observation = only(names[ADVENTURES['key'](name)], name + ' reference')
        sources = observation['sourceIds']
        if sources not in (['101'], ['128']):
            raise ValueError(f'Unexpected Saltmarsh item reference source: {name}')
        if row['cardUrl'] in reused:
            receipt, prior_filter_source = reused.pop(row['cardUrl'])
        else:
            receipt, prior_filter_source = new_routes.pop(row['cardUrl']), None
        product = 'SRC-00043' if sources == ['128'] else 'dungeon-masters-guide'
        if receipt['status'] != 303 or receipt['bodyRead'] is not False or receipt['redirectUrl'] != MARKET + product:
            raise ValueError(f'The item route disagrees with Saltmarsh or DMG evidence: {name}')
        row['observation'] = observation
        row['access'] = {key: receipt[key] for key in ('status', 'bodyRead', 'redirectUrl')}
        if prior_filter_source:
            row['access']['reusedFromFilterSourceId'] = prior_filter_source
        if sources == ['128']:
            found.add(observation['id'])
    if new_routes or reused or len(rows) != len({row['itemId'] for row in rows}):
        raise ValueError('Item routes and index rows did not reconcile')
    expected = {row['id'] for row in files['scope']['records'] if row['section'] == 'items' and '128' in row['sourceIds']}
    if found != expected or len(found) != 6:
        raise ValueError('The six original Saltmarsh item observations changed')

    source = files['prior']['adaptation']
    pdf = folder / 'al-adaptation-v2.4.pdf'
    sha = digest(pdf.read_bytes())
    if source['sha256'] != sha or source['page'] != 32:
        raise ValueError('Expected the pinned Adventurers League guide')
    reader = PdfReader(pdf)
    page = ' '.join(reader.pages[source['page'] - 1].extract_text().casefold().split())
    if 'pressure capsule has a duration of one hour' not in page:
        raise ValueError('The organized-play Pressure Capsule note changed')
    for entry in files['prior']['entries']:
        if entry['name'].casefold() not in page:
            raise ValueError(f'Prior guide name was not found: {entry["name"]}')

    raw = (folder / 'saltmarsh-digital-errata.html').read_bytes()
    tree = Tree()
    tree.feed(raw.decode('utf-8'))
    article = only(tree.root.find(lambda n: n.has('p-article-content')), 'publisher errata body')
    body = clean(article).casefold()
    if 'ghosts of saltmarsh' not in body or 'pressure capsule' in body:
        raise ValueError('The publisher errata needs new review')

    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014', 'sourceId': '128', 'index': index,
        'inputSha256': {path: digest(texts[name].encode()) for name, path in SOURCE_FILES.items()},
        'rows': rows, 'confirmedSourceRoutes': len(found),
        'pressureCapsule': {'observationId': 'dndsu:items:2365', 'adventurersLeague': {
            'url': source['url'], 'sha256': sha, 'page': source['page'], 'durationHours': 1, 'scope': 'organized-play',
        }, 'digitallyPublishedErrata': {'url': ERRATA, 'sha256': digest(raw), 'pressureCapsuleMention': False},
            'standardAppendixDuration': 'unverified'},
        'fullAppendixReviewed': False, 'reusePermission': 'not-established', 'approvedDenominator': None,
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
    print(f"{result['confirmedSourceRoutes']} Saltmarsh routes, two DMG routes and one organized-play duration witness")


if __name__ == '__main__':
    main()
