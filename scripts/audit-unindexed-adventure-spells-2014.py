"""Reproduce the narrow spell-content audit for selected empty publisher filters."""
import argparse
import hashlib
from io import BytesIO
import json
from pathlib import Path
import re
import runpy
from urllib.parse import urljoin, urlsplit

ROOT = Path(__file__).resolve().parents[1]
PUBLISHER = 'https://www.dndbeyond.com'
TOC_HELPER = 'scripts/audit-class-multisource-toc-2014.py'
ARTICLE_HELPER = 'scripts/audit-prisoner13-component-2014.py'
FROZEN_HELPER = 'scripts/audit-frozen-sick-component-2014.py'
Toc = runpy.run_path(str(ROOT / TOC_HELPER))['Toc']
Article = runpy.run_path(str(ROOT / ARTICLE_HELPER))['ScopedMetadataParser']
frozen_helper = runpy.run_path(str(ROOT / FROZEN_HELPER))
inspect_frozen_identity = frozen_helper['inspect_child_identity']
IdentityParser = frozen_helper['IdentityParser']
FILTERS = 'catalog/publisher-spell-filter-coverage-2014.json'
EEPC = 'catalog/eepc-spell-inventory-2014.json'
POTA = 'catalog/pota-spell-errata-locators-2014.json'
SKT = 'catalog/skt-selected-errata-comparison-2014.json'

# Provider filter IDs are in the publisher namespace, independent of DnD.su IDs.
EARLY_BOOKS = dict(cos=6, lmop=8, oota=9, pota=10, skt=12, tftyp=14, toa=25,
                   wdh=35, wdotmm=36, doip=41, gos=43, bgdia=48)
LATER_BOOKS = dict(slw=50, sdw=51, dc=52, cm=68, vrgtr=69, twbtw=79, cotn=83,
                   jttrc=87, dosi=94, sotdq=95, kftgv=103, pbtso=113, veor=132, erftlw=49)
TOC_LABELS = {
    'pota': {
        'Appendix B: Spells': ('/sources/pota/appendix-b-spells', 'standalone-spell-appendix'),
        'Spell Lists': ('/sources/pota/appendix-b-spells#SpellLists', 'spell-list'),
        'Spell Descriptions': ('/sources/pota/appendix-b-spells#SpellDescriptionsAF', 'spell-descriptions'),
    },
    'oota': {'Halls of Sacred Spells': ('/compendium/adventures/oota/gracklstugh#HallsofSacredSpells', 'location')},
    'skt': {'Sidebar: Tribal Spells': ('/sources/skt/creatures#UthgardtShamanTribalSpells', 'creature-trait')},
    'wdotmm': {'Magic of Wyllowwood': ('/compendium/adventures/wdotmm/wyllowwood#MagicofWyllowwood', 'location-rules')},
    'erftlw': {'Living Spells': ('/sources/dnd/erftlw/friends-and-foes#LivingSpells', 'creature-section')},
    'vrgtr': {'Magic and Metaphysics': ('/sources/vrgtr/domains-of-ravenloft#MagicandMetaphysics', 'setting-rules')},
    'cm': {"Alkazaar's Appendix": ('/sources/cm/alkazaars-appendix', 'chapter-title')},
    'sdw': {"Appendix C: Necromancer's Journal": ('/sources/sdw/necromancers-journal', 'journal-appendix')},
    'kftgv': {
        "Magic Item: Constantori's Portrait": ('/sources/kftgv/masterpiece-imbroglio#ConstantorisPortrait', 'magic-item'),
        'Magic Item: Shard of Xeluan': ('/sources/kftgv/shard-of-the-accursed#ShardofXeluan', 'magic-item'),
        'Magic Item: Shard Solitaire': ('/sources/kftgv/party-at-paliset-hall#ShardSolitaire', 'magic-item'),
    },
}
CHAPTERS = {
    'pota-spells': ('/sources/pota/appendix-b-spells', '/adventures/SRC-00010'),
    'oota-gracklstugh': ('/compendium/adventures/oota/gracklstugh', '/adventures/SRC-00009'),
    'skt-creatures': ('/sources/skt/creatures', '/adventures/storm-kings-thunder'),
    'wdotmm-wyllowwood': ('/compendium/adventures/wdotmm/wyllowwood', '/adventures/waterdeep-dungeon-of-the-mad-mage'),
}
SPELL_CARDS = {
    'comprehend-languages': (2035, 'Comprehend Languages', 224),
    'continual-flame': (2048, 'Continual Flame', 227),
    'detect-magic': (2065, 'Detect Magic', 231),
}
PUBLISHER_ERRATA = {
    'cos': ('https://media.wizards.com/2020/dnd/downloads/CoS-Errata.pdf',
            '42fa2f4037d662d7f6ac2091c06c4196b1495d70b158d8e25fc291d7b6f388b4'),
    'pota': ('https://media.wizards.com/2016/downloads/DND/PotA-Errata.pdf',
             'bb61b0aa9eb57e35938dba0cb629dd2986f1c7dcef8e956d983631beecca4dd2'),
    'skt': ('https://media.wizards.com/2020/dnd/downloads/SKT-Errata.pdf',
            '7be9a8709571785f9db1bec87a921afcac11712e9f8a85009f3c1229c983c61d'),
    'toa': ('https://media.wizards.com/2020/dnd/downloads/ToA-Errata.pdf',
            'cf4203736f243c3e757794366a7a2317f94e2dbbee43a8fdb14dd1729786a1be'),
}
PUBLIC_ERRATA = {
    'sotdq': ('dragonlance-shadow-of-the-dragon-queen', ('Lunar Boons (p. 34)',)),
    'gos': ('ghosts-of-saltmarsh', ()),
    'oota': ('out-of-the-abyss', ()),
    'tftyp': ('tales-from-the-yawning-portal', ()),
}
FROZEN_URL = f'{PUBLISHER}/sources/dnd/wa/frozen-sick'
DRAGONLANCE_PDF = 'https://media.dndbeyond.com/compendium-images/errata/DSotDQ/DSotDQ-errata.pdf'
SELECTED_LABEL = re.compile(r'\bspells?\b|\bspellcasting\b|\bspellbooks?\b|magic of wyllowwood|magic and metaphysics', re.I)
CIRCLES = ('cantrip', 'first-circle', 'second-circle', 'third-circle', 'fourth-circle',
           'fifth-circle', 'sixth-circle', 'seventh-circle', 'upper-circle')
SRD_FILES = [
    'catalog/srd51-cantrips.json', 'catalog/srd51-utility-spells.json', 'catalog/srd51-level-one-support.json',
    'catalog/srd51-level-two.json', 'catalog/srd51-level-four.json', 'catalog/srd51-level-five-support.json',
    'catalog/srd51-level-five.json', 'catalog/srd51-level-six.json', 'catalog/srd51-level-seven.json',
    'catalog/srd51-level-eight.json',
]
SUMMARY_FILES = [
    *SRD_FILES, 'catalog/eepc-2014-spell-summaries.json', 'catalog/eepc-2014-spell-summaries-2-5.json',
    'catalog/eepc-2014-low-circle-summaries.json',
    'catalog/phb-2014-spell-summaries-2-5.json',
    *(f'catalog/legacy-2014-{circle}-summaries.json' for circle in CIRCLES),
]


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def clean(text):
    return ' '.join(text.replace('\u2019', "'").split())


def name_key(text):
    return clean(text).casefold()


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


class Captures:
    def __init__(self, path):
        self.path = Path(path)
        self.receipts = read_json(self.path / 'capture.json')

    def complete(self, name, url, expected_sha=None):
        receipt = self.receipts[name]
        raw = (self.path / name).read_bytes()
        if (receipt['requestedUrl'] != url or receipt['finalUrl'] != url or receipt['status'] != 200
                or receipt['outcome'] != 'complete' or receipt['retried'] is not False
                or receipt['bodyFile'] != name or receipt['bytes'] != len(raw) or receipt['sha256'] != sha(raw)
                or (expected_sha is not None and receipt['sha256'] != expected_sha)):
            raise ValueError(f'URL/status/bytes/SHA mismatch: {name}')
        return raw, {key: receipt[key] for key in
                     ('requestedUrl', 'finalUrl', 'status', 'bytes', 'sha256', 'capturedAt')}

    def unavailable(self, name, url):
        receipt = self.receipts[name]
        if (receipt['requestedUrl'] != url or receipt['outcome'] != 'capture-error'
                or receipt['retried'] is not False or receipt['errorType'] != 'TimeoutError'
                or any(receipt[key] is not None for key in ('bodyFile', 'bytes', 'sha256'))
                or (self.path / name).exists()):
            raise ValueError(f'Unexpected partial-capture result: {name}')
        return {key: receipt[key] for key in
                ('requestedUrl', 'finalUrl', 'status', 'outcome', 'errorType', 'capturedAt')}


class SpellDetail(Article):
    def __init__(self):
        super().__init__('section', 'detail-content')

    def handle_starttag(self, tag, attrs):
        super().handle_starttag(tag, attrs)
        if tag == 'p' and self.depth and self.para is not None:
            self.para['isSpellSource'] = 'spell-source' in dict(attrs).get('class', '').split()


def inspect_toc(html, slug, title):
    parser = Toc()
    parser.feed(html)
    parser.close()
    if (parser.roots not in (1, 2) or not parser.h1 or set(map(clean, parser.h1)) != {title}
            or not parser.links):
        raise ValueError(f'Wrong title or missing publisher contents: {slug}')
    expected = TOC_LABELS.get(slug, {})
    selected = {}
    for link in parser.links:
        label, href = clean(link['label']), link['href']
        if label not in expected and not SELECTED_LABEL.search(label):
            continue
        if not href:
            raise ValueError(f'Heading without a visible link: {slug}: {label}')
        url = urljoin(PUBLISHER, href)
        if urlsplit(url).netloc != 'www.dndbeyond.com' or urlsplit(url).scheme != 'https':
            raise ValueError(f'Foreign chapter: {slug}: {label}')
        if label in expected and url != PUBLISHER + expected[label][0]:
            raise ValueError(f'Changed selected chapter: {slug}: {label}')
        item = {'label': label, 'url': url, 'kind': expected.get(label, (None, 'unclassified-heading'))[1]}
        if label in selected and selected[label] != item:
            raise ValueError(f'Ambiguous heading: {slug}: {label}')
        selected[label] = item
    if not expected.keys() <= selected.keys():
        raise ValueError(f'Missing selected heading: {slug}')
    return {'scopedLinkCount': len(parser.links), 'selectedHeadings': list(selected.values()),
            'fullBookBodyCompared': False}


def confirmed_empty(filters, provider_id):
    rows = [row for row in filters['sourceFilters'] if row['filterValue'] == provider_id]
    if len(rows) != 1 or rows[0]['rows'] != 0:
        raise ValueError(f'Expected an explicit empty filter: {provider_id}')
    row = rows[0]
    return {key: row[key] for key in ('filterValue', 'selectedTitle', 'url', 'rows')}


def inspect_frozen(html):
    identity = inspect_frozen_identity(html)
    article = Article('div', 'p-article-content').finish(html, 'Frozen Sick')
    links = {}
    for anchor in article.links:
        href = anchor['href']
        if not href:
            continue
        url = urljoin(FROZEN_URL, href)
        parts = urlsplit(url)
        if not parts.path.startswith('/spells/'):
            continue
        if (parts.scheme != 'https' or parts.netloc != 'www.dndbeyond.com' or parts.query or parts.fragment
                or not re.fullmatch(r'/spells/\d+-[a-z-]+', parts.path)):
            raise ValueError(f'Unresolved rule link in Frozen Sick: {href}')
        display_name = name_key(anchor['text'])
        links.setdefault(url, set()).add(display_name)
    expected = {f'{PUBLISHER}/spells/{pid}-{slug}': {name_key(name)}
                for slug, (pid, name, _) in SPELL_CARDS.items()}
    if expected != links:
        raise ValueError('Frozen Sick spell links changed or need review')
    disease = [row for row in article.paragraphs if 'frigid woe is a special disease' in name_key(row['text'])]
    if (len(disease) != 1 or
            not all(phrase in name_key(disease[0]['text']) for phrase in
                    ('cannot be cured by conventional treatment or magic', 'manufactured antidote'))):
        raise ValueError('Frozen Sick disease exception needs review')
    return {'canonicalUrl': identity['canonicalUrl'], 'articleBodyAvailable': True,
            'officialLinkedSpells': sorted(links),
            'frigidWoe': {'kind': 'adventure-disease', 'requiresSpecificAntidote': True,
                          'changeToSharedHealingSpells': False},
            'bookChapterCompared': False, 'unlinkedReferencesExhaustive': False}


def inspect_spell_card(html, spell_slug):
    provider_id, name, page = SPELL_CARDS[spell_slug]
    url = f'{PUBLISHER}/spells/{provider_id}-{spell_slug}'
    identity_parser = IdentityParser()
    identity_parser.feed(html)
    identity_parser.close()
    detail = SpellDetail()
    detail.feed(html)
    detail.close()
    if (identity_parser.canonical != [url] or set(identity_parser.titles) != {name}
            or detail.containers != 1 or detail.depth != 0):
        raise ValueError(f'Spell card identity mismatch: {spell_slug}')
    source = f'Basic Rules (2014), pg. {page}'
    matched = [paragraph for paragraph in detail.paragraphs
               if paragraph.get('isSpellSource') and paragraph['text'] == source]
    if len(matched) != 1:
        raise ValueError(f'Missing explicit 2014 source for {spell_slug}')
    return {'providerCardId': provider_id, 'name': name, 'sourceLabel': source}


def installed_spell(entries, name, *, srd=False, level=None):
    rows = [row for row in entries if row['kind'] == 'spell' and row['ruleset'] == '5e-2014'
            and name_key(row['name']['en']) == name_key(name)]
    if (len(rows) != 1 or rows[0]['source']['usage'] not in {'cc-by-4.0','original-summary'}
            or not rows[0].get('text', '').strip() or (srd and not rows[0]['id'].startswith('srd51:2014:spell:'))
            or (level is not None and rows[0]['spell']['level'] != level)):
        raise ValueError(f'Expected a unique playable 2014 record: {name}')
    return rows[0]['id']


def verify_pdf_errata(early, pota_report, skt_report, entries):
    from pypdf import PdfReader

    pages = {}
    evidence = {}
    for slug, (url, digest) in PUBLISHER_ERRATA.items():
        raw, evidence[slug] = early.complete(f'{slug}-errata.pdf', url, digest)
        pages[slug] = [name_key(page.extract_text().replace('\u0092', "'")) for page in PdfReader(BytesIO(raw)).pages]
    if (evidence['pota']['sha256'] != pota_report['publisherSource']['sha256']
            or 'appendix b' not in pages['pota'][1]
            or evidence['skt']['sha256'] != skt_report['primaryEvidence']['sha256']):
        raise ValueError('PotA/SKT evidence differs from the publication-version audits')
    contextual = []
    for actor, location, spells in (
        ('Victor', 'workroom (p. 110)', ['Acid Splash', 'Mending']),
        ('Kasimir', 'hovel (p. 121)', ['Ray of Frost']),
    ):
        if not re.search(rf"{actor.lower()}'s {re.escape(location)}.{{1,145}}removed", pages['cos'][0]) or \
                not all(name_key(spell) in pages['cos'][0] for spell in spells):
            raise ValueError(f'Changed Curse of Strahd spellbook correction: {actor}')
        contextual.append({'source': 'cos', 'scope': 'npc-spellbook', 'actor': actor, 'pdfPage': 1,
                           'baseSpellIds': [installed_spell(entries, spell, srd=True) for spell in spells]})
    for row in skt_report['records']:
        actor = row['observedName']
        spells = row['selectedMatches']['oneActionSpells']
        if not spells:
            continue
        page = row['primaryLocator']['pdfPage']
        if not all(name_key(spell) in pages['skt'][page - 1] for spell in spells):
            raise ValueError(f'Changed SKT spellcasting correction: {actor}')
        contextual.append({'source': 'skt', 'scope': 'npc-spellcasting-action', 'actor': actor, 'pdfPage': page,
                           'baseSpellIds': [installed_spell(entries, spell, srd=True) for spell in spells]})
    if 'wailing winds' not in pages['toa'][0]:
        raise ValueError('Changed Tomb of Annihilation trap correction')
    contextual.append({'source': 'toa', 'scope': 'trap', 'name': 'Wailing Winds', 'pdfPage': 1})
    return evidence, contextual


def audit(early, later, chapters, follow_up, companion, root=ROOT):
    all_inputs = [FILTERS, EEPC, POTA, SKT, TOC_HELPER, ARTICLE_HELPER, FROZEN_HELPER, *SUMMARY_FILES]
    inputs = {path: (root / path).read_bytes().replace(b'\r\n', b'\n') for path in all_inputs}
    filters, eepc, pota_report, skt_report = (json.loads(inputs[path]) for path in (FILTERS, EEPC, POTA, SKT))
    entries = [row for path in SUMMARY_FILES for row in json.loads(inputs[path])['entries']]
    early, later, chapters, follow_up = map(Captures, (early, later, chapters, follow_up))

    books = []
    for group, captures in ((EARLY_BOOKS, early), (LATER_BOOKS, later)):
        for slug, provider_id in group.items():
            observation = confirmed_empty(filters, provider_id)
            raw, snapshot = captures.complete(f'{slug}.html', f'{PUBLISHER}/sources/dnd/{slug}')
            contents = inspect_toc(raw.decode('utf-8'), slug, clean(observation['selectedTitle']))
            books.append({'slug': slug, 'filter': observation, 'contents': contents, 'snapshot': snapshot})

    frozen_raw, frozen_snapshot = later.complete('frozen-sick.html', FROZEN_URL)
    frozen = inspect_frozen(frozen_raw.decode('utf-8'))
    resolved = []
    for slug, (provider_id, name, _) in SPELL_CARDS.items():
        raw, snapshot = follow_up.complete(f'{slug}.html', f'{PUBLISHER}/spells/{provider_id}-{slug}')
        card = inspect_spell_card(raw.decode('utf-8'), slug)
        resolved.append({**card, 'localSpellId': installed_spell(entries, name, srd=True), 'snapshot': snapshot})
    frozen.update(filter=confirmed_empty(filters, 62), snapshot=frozen_snapshot, resolvedSpellLinks=resolved)

    chapter_attempts = {}
    for label, (path, redirect) in CHAPTERS.items():
        receipt = chapters.unavailable(f'{label}.html', PUBLISHER + path)
        if receipt['finalUrl'] != 'https://marketplace.dndbeyond.com' + redirect or receipt['status'] != 200:
            raise ValueError(f'Unexpected chapter redirect: {label}')
        chapter_attempts[label] = receipt

    pdf_snapshots, contextual = verify_pdf_errata(early, pota_report, skt_report, entries)
    html_errata = {}
    for slug, (route, headings) in PUBLIC_ERRATA.items():
        url = f'{PUBLISHER}/sources/dnd/sae/{route}'
        raw, snapshot = follow_up.complete(f'{slug}-errata.html', url)
        title = next(row['filter']['selectedTitle'] for row in books if row['slug'] == slug)
        article = Article('div', 'p-article-content').finish(raw.decode('utf-8'), title)
        if not set(headings) <= {clean(h['text']) for h in article.headings}:
            raise ValueError(f'Missing errata headings: {slug}')
        html_errata[slug] = {'selectedHeadings': list(headings), 'snapshot': snapshot}

    eepc_cards = [{'observationId': row['observationId'],
                   'localSpellId': installed_spell(entries, row['observedName'], level=row['level'])}
                  for row in eepc['records']]
    if len(eepc_cards) != 43 or len({row['localSpellId'] for row in eepc_cards}) != 43:
        raise ValueError('EEPC inventory must map to 43 distinct playable records')
    companion_source = next(row for row in eepc['publisherSources'] if row['id'] == 'ee2016')
    companion_raw, companion_snapshot = Captures(companion).complete(
        'ee2016.pdf', companion_source['url'], companion_source['sha256'])
    from pypdf import PdfReader
    preface = name_key(PdfReader(BytesIO(companion_raw)).pages[1].extract_text())
    if 'all of the spells in chapter 2 appear in the appendices of princes of the apocalypse' not in preface:
        raise ValueError('Missing explicit companion relation to the adventure')

    return {
        'schemaVersion': 1,
        'scope': 'selected-empty-publisher-filters-spell-evidence',
        'approvedDenominator': None,
        'fullBookTextsChecked': False,
        'runtimeRulesChanged': False,
        'generatorSha256': sha(Path(__file__).read_bytes().replace(b'\r\n', b'\n')),
        'inputsSha256': {path: sha(raw) for path, raw in inputs.items()},
        'books': books,
        'standaloneAppendix': {
            'filterValue': 10, 'book': 'pota', 'companion': companion_source, 'companionSnapshot': companion_snapshot,
            'companionIntroPdfPage': 2, 'companionPlayableCards': eepc_cards,
            'allBookPrintingsCompared': False,
        },
        'frozenSick': frozen,
        'errata': {
            'pdf': pdf_snapshots, 'html': html_errata, 'selectedContextualCorrections': contextual,
            'dragonlancePdfAttempt': later.unavailable('sotdq-errata.pdf', DRAGONLANCE_PDF),
        },
        'bookBodyAttempts': chapter_attempts,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('early', 'later', 'chapters', 'follow_up', 'companion'):
        parser.add_argument(name, metavar=name.replace('_', '-'), type=Path)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    report = audit(args.early, args.later, args.chapters, args.follow_up, args.companion)
    if args.output:
        args.output.write_bytes((json.dumps(report, ensure_ascii=False, indent=2) + '\n').encode())
    print(json.dumps({'bookContents': len(report['books']),
                      'eePlayable': len(report['standaloneAppendix']['companionPlayableCards']),
                      'frozenSickLegacyLinks': len(report['frozenSick']['resolvedSpellLinks']),
                      'approvedDenominator': report['approvedDenominator']}))


if __name__ == '__main__':
    main()
