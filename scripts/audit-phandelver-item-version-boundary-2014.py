"""Compare the five legacy Phandelver item cards with their separate later listings."""
import argparse
import json
from pathlib import Path
import runpy

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
ADVENTURES = runpy.run_path(str(ROOT / 'scripts/audit-adventure-item-indexes-2014.py'))
Tree, only, clean, digest, read_page = (ADVENTURES[name] for name in ('Tree', 'only', 'clean', 'digest', 'read_page'))
PUBLISHER = 'https://www.dndbeyond.com'
MARKET = 'https://marketplace.dndbeyond.com/category/'
LEGACY_TARGET = PUBLISHER + '/claim/source/lost-mine-of-phandelver'
STAFF_PATH = '/forums/d-d-beyond-general/release-issues-support/179868-phandelver-and-below-the-shattered-obelisk-issues'
EDITIONS = {
    '110': ('8', 'Lost Mine of Phandelver', 'lost-mine-of-phandelver', 1),
    '202': ('113', 'Phandelver and Below: The Shattered Obelisk', 'phandelver-and-below-the-shattered-obelisk', 2),
}
STAFF_CLASS_DISPLAY = 'Bard, Sorcerer, Warlock, or Wizard'
INPUTS = {
    'scope': 'catalog/scope-register-2014.json',
    'guide': 'catalog/d07-saltmarsh-item-locators-2014.json',
    'oota': 'catalog/d07-spell-gem-source-boundary-2014.json',
    'qftis': 'catalog/d07-powered-armor-source-boundary-2014.json',
}


def html_root(filename):
    data = filename.read_bytes()
    tree = Tree()
    tree.feed(data.decode('utf-8'))
    return tree.root, digest(data)


def rows_with_display(folder, spec):
    filter_id, book, slug, last_page = spec
    snapshots, results = [], []
    for page in range(1, last_page + 1):
        snapshot, rows = read_page(folder, filter_id, page, last_page, book, slug)
        snapshots.append(snapshot)
        root, _ = html_root(folder / f'{filter_id}-page-{page}.html')
        for row in rows:
            path = row['cardUrl'].removeprefix(PUBLISHER)
            matches = root.find(lambda n: n.has('info') and n.attrs.get('data-type') == 'magic-items' and
                                any(n.find(lambda a: a.tag == 'a' and a.attrs.get('href') == path)))
            listing = only(matches, row['name'] + ' display row')
            link = only(listing.find(lambda n: n.tag == 'a' and n.attrs.get('href') == path), 'item display link')
            notes = clean(only(listing.find(lambda n: n.has('notes')), 'listing notes'))
            row['legacyBadge'] = link.attrs.get('aria-describedby') == 'legacy-badge'
            row['casterClassNoteDisplayed'] = STAFF_CLASS_DISPLAY in notes
        results.extend(rows)
    return snapshots, results


def release_note(folder):
    root, sha = html_root(folder / 'pbtso-staff-thread.html')
    first = only(root.find(lambda n: n.attrs.get('id') == 'c1' and n.has('user-role-d-d-beyond-staff')), 'opening staff release note')
    timestamp = only(first.find(lambda n: n.attrs.get('itemprop') == 'dateCreated'), 'publisher post date').attrs['datetime']
    body = only(first.find(lambda n: n.attrs.get('id') == 'forum-post-body-1'), 'opening reply body')
    headings = {clean(n) for n in body.find(lambda n: n.tag in ('h3', 'h4'))}
    if not timestamp.startswith('2023-09-05T') or not {'Legacy Content', 'Magic Items:'}.issubset(headings):
        raise ValueError('The publisher release note changed')
    anchors = {PUBLISHER + n.attrs['href'] for n in body.find(
        lambda n: n.tag == 'a' and n.attrs.get('href', '').startswith('/magic-items/'))}
    return {'url': PUBLISHER + STAFF_PATH + '#c1', 'sha256': sha, 'publishedOn': '2023-09-05'}, anchors


def report(folder, date):
    texts = {name: (ROOT / path).read_text(encoding='utf-8') for name, path in INPUTS.items()}
    files = {name: json.loads(text) for name, text in texts.items()}
    names = ADVENTURES['observed_names'](files['scope']['records'])
    sources = {}
    for source_id, spec in EDITIONS.items():
        snapshots, rows = rows_with_display(folder, spec)
        sources[source_id] = {'filterId': spec[0], 'title': spec[1], 'pages': snapshots, 'rows': rows}
    old, new = (sources[code]['rows'] for code in ('110', '202'))
    all_rows = [*old, *new]
    if (len(old), len(new), len({row['cardUrl'] for row in all_rows})) != (5, 21, 26):
        raise ValueError('The source filter rows changed')

    staff_note, old_links = release_note(folder)
    if {row['cardUrl'] for row in old} != old_links or any(not row['legacyBadge'] for row in old):
        raise ValueError('The launch note no longer marks exactly the old five')
    staff_note['legacyItemLinks'] = sorted(old_links)
    for row in all_rows:
        row['exactNameObservations'] = names[ADVENTURES['key'](row['name'])]

    receipts = {}
    for fname in ('route-receipts.json', 'additional-route-receipts.json'):
        for receipt in json.loads((folder / fname).read_text(encoding='utf-8-sig')):
            url = receipt['requestedUrl']
            if url in receipts or receipt['status'] != 303 or receipt['bodyRead'] is not False:
                raise ValueError(f'Unexpected captured route: {url}')
            receipts[url] = receipt['redirectUrl']
    for row in all_rows:
        target = receipts.pop(row['cardUrl'], None)
        if target:
            row['cardAccess'] = {'status': 303, 'redirectUrl': target, 'bodyRead': False}
    if receipts:
        raise ValueError('Direct route without a listing row')

    pairs = []
    for before in old:
        after = only((row for row in new if row['name'] == before['name']), before['name'] + ' later edition')
        if (before['cardAccess']['redirectUrl'] != LEGACY_TARGET or after['legacyBadge']
                or after['cardAccess']['redirectUrl'] != MARKET + 'phandelver-and-below'):
            raise ValueError(f'Published edition evidence changed: {before["name"]}')
        pairs.append({'name': before['name'], 'legacyId': before['itemId'], 'laterId': after['itemId'],
                      'canonicalAliasAccepted': False, 'fullRulesCompared': False, 'reusePermission': 'not-established'})

    haversack = only((row for row in files['oota']['otherIndexRows'] if row['itemId'] == '5353'), 'DMG haversack')
    ointment = only((row for row in files['qftis']['magicIndex']['rows'] if row['itemId'] == '5355'), 'DMG ointment')
    for prior, access_key in ((haversack, 'access'), (ointment, 'access')):
        row = only((entry for entry in new if entry['cardUrl'] == prior['cardUrl']), 'previously checked DMG card')
        row['cardAccess'] = prior[access_key]
    for item_id in ('5346', '5353', '5355'):
        row = only((entry for entry in new if entry['itemId'] == item_id), 'expected DMG row')
        access = row['cardAccess']
        if access['status'] != 303 or access['redirectUrl'] != MARKET + 'dungeon-masters-guide' or access['bodyRead'] is not False:
            raise ValueError(f'The other-book route changed: {row["name"]}')
    potion = only((row for row in new if row['itemId'] == '5358'), 'potion of invulnerability')
    potion_html, potion_sha = html_root(folder / 'invulnerability-card.html')
    canonical = only(potion_html.find(lambda n: n.tag == 'link' and n.attrs.get('rel') == 'canonical'), 'potion canonical link')
    title = only(potion_html.find(lambda n: n.tag == 'h1' and n.has('page-title')), 'potion card heading')
    source = clean(only(potion_html.find(lambda n: n.has('item-source')), 'potion source label'))
    if canonical.attrs['href'] != potion['cardUrl'] or clean(title) != potion['name'] or source != "Dungeon Master’s Guide, pg. 188":
        raise ValueError('The other-book potion card or source label changed')
    potion['otherSourceWitness'] = {'url': potion['cardUrl'], 'sha256': potion_sha, 'sourceLabel': source}

    supplements = [row for row in new if not row['exactNameObservations']]
    if {row['itemId'] for row in supplements} != {'7247085', '7247090'} or any(
        row['cardAccess']['redirectUrl'] != MARKET + 'phandelver-and-below' for row in supplements
    ):
        raise ValueError('The unobserved Phandelver card routes changed')

    guide = files['guide']['adaptation']
    pdf = folder / 'al-adaptation-v2.4.pdf'
    sha = digest(pdf.read_bytes())
    text = ' '.join(PdfReader(pdf).pages[42].extract_text().casefold().split())
    if sha != guide['sha256'] or 'most recent version of lost mine of phandelver' not in text or 'first published in the 2014' not in text:
        raise ValueError('The publisher adaptation guide edition evidence changed')

    return {
        'schemaVersion': 1, 'checkedOn': date, 'rulesetCandidate': '5e-2014',
        'inputSha256': {path: digest(texts[key].encode()) for key, path in INPUTS.items()},
        'sources': sources, 'pairs': pairs, 'launchNote': staff_note,
        'adventurersLeague': {'url': guide['url'], 'sha256': sha, 'page': 43, 'starterSetYear': 2014,
                              'publishedAdventureRevisionWitness': True},
        'acceptedCanonicalUnits': 0, 'approvedDenominator': None, 'fullRulesReviewed': False,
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
    print(f"{len(result['pairs'])} separate legacy item pairs across 26 digital rows")


if __name__ == '__main__':
    main()
