"""Audit publisher surfaces for the remaining empty spell filters from #77."""
import argparse
from collections import Counter
import hashlib
from html.parser import HTMLParser
from io import BytesIO
import json
from pathlib import Path
import re
import runpy
from urllib.parse import urljoin, urlsplit

ROOT = Path(__file__).resolve().parents[1]
ADVENTURE_AUDIT = 'scripts/audit-unindexed-adventure-spells-2014.py'
FILTER_AUDIT = 'scripts/audit-publisher-spell-filters-2014.py'
FILTERS = 'catalog/publisher-spell-filter-coverage-2014.json'
PRIOR = 'catalog/unindexed-adventure-spells-2014.json'
LIBRARY = 'catalog/publisher-library-observations-2026-11-21.json'
SRD = 'catalog/srd51-spells.index.json'
PREVIOUS = runpy.run_path(str(ROOT / ADVENTURE_AUDIT))
FILTER_PARSER = runpy.run_path(str(ROOT / FILTER_AUDIT))
Toc = PREVIOUS['Toc']
Article = PREVIOUS['Article']
IdentityParser = PREVIOUS['IdentityParser']
clean = PREVIOUS['clean']
name_key = PREVIOUS['name_key']
PUBLISHER = PREVIOUS['PUBLISHER']
MARKET = 'marketplace.dndbeyond.com'
MATERIAL = PREVIOUS['SELECTED_LABEL']
COS_PDF = 'https://media.wizards.com/2016/downloads/DND/CoS_Character_Options.pdf'
MCV1_ARTICLE = PUBLISHER + '/sources/dnd/mcv1/spelljammer-creatures'
EXPLICIT_SUPPLEMENT = {
    15: 'vgtm', 33: 'mtof', 85: 'motm', 89: 'mcv1', 91: 'tvd', 101: 'mcv2',
    104: 'tg', 110: 'gotg', 121: 'gotsf', 124: 'mcv4', 125: 'aatm', 135: 'vnee', 136: 'dilct',
}
FINAL_A = (26, 28, 34, 37, 47, 54, 55, 57, 60, 93)
FINAL_B = (102, 105, 112, 115, 116, 122, 126, 128, 129)
CLAIM_SLUGS = {
    91: 'the-vecna-dossier', 101: 'mcv2', 105: 'prisoner-13',
    115: 'minecraft-creatures-monstrous-compendium', 121: 'giants-of-the-star-forge',
    122: 'baldurs-gate-gazetteer', 126: 'lightning-keep', 136: 'descent-into-tsojcanth',
}
FOLLOWUPS = {
    'rick-and-morty-spells': (54, '/sources/ddvram/spellcasting', 'delisting-notice'),
    'rrakkma-appendices': (34, '/sources/ddia-mord/appendices', 'legacy-notice'),
    'locathah-statistics': (55, '/sources/lr/creature-statistics', 'unavailable'),
    'academy-orientation': (93, '/sources/sja/orientation', 'claim-page'),
    'academy-trial': (93, '/sources/sja/trial-by-fire', 'claim-page'),
    'academy-test': (93, '/sources/sja/realmspace-sortie', 'claim-page'),
    'academy-behold': (93, '/sources/sja/behold-hcatha', 'claim-page'),
    'bigby-creation': (110, '/sources/gotg/character-creation', 'unavailable'),
    'cos-haunted-one': (26, '/backgrounds/34-haunted-one', 'character-background'),
    'rick-and-morty-update': (54, '/old-changelog/1365-update-on-d-d-vs-rick-and-morty', 'delisting-notice'),
    'heroes-feast-article': (129, '/posts/1623-heroes-feast-the-joys-of-running-high-level', 'editorial-article'),
}
PACKS = tuple(path for path in PREVIOUS['SUMMARY_FILES'] if path not in PREVIOUS['SRD_FILES']) + (
    'catalog/phb-2014-low-circle-summaries.json',
)
VOID_TAGS = frozenset('area base br col embed hr img input link meta param source track wbr'.split())
SPELL_LINK = re.compile(r'/spells/[0-9]+-[a-z0-9-]+')
SPELL_APPENDIX_LINKS = (
    ('Ch. 4: Spellcasting', '/sources/ddvram/spellcasting'),
    ('Spell Lists', '/sources/ddvram/spellcasting#SpellLists'),
    ('Spells', '/sources/ddvram/spellcasting#Spells'),
)
CANDIDATE_CLAUSES = (
    ('EldritchLich', '/spells/2174-magic-circle', 'creature-revival',
     ('died inside a magic circle', 'contain undead', 'otyugh')),
    ('Fractine', '/spells/2239-scrying', 'substitute-focus',
     ('substitute focus', 'within 5 feet')),
    ('Fractine', '/spells/2206-plane-shift', 'creature-demiplane',
     ('demiplane', 'plane shift')),
    ('Yggdrasti', '/spells/2260-speak-with-plants', 'possible-negotiation',
     ('might be able to convince', 'break off its attack')),
)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def public_url(url):
    address = urlsplit(url)
    return (address.scheme == 'https' and address.netloc in {'www.dndbeyond.com', MARKET, 'media.wizards.com'}
            and address.username is None and not address.fragment)


class CaptureSet:
    def __init__(self, path):
        self.path = Path(path)
        self.receipts = read_json(self.path / 'capture.json')

    def resource(self, name, request_url):
        row = self.receipts[name]
        body = self.path / name
        final_url = row['finalUrl']
        if (row['requestedUrl'] != request_url or not public_url(request_url)
                or row['retried'] is not False or (final_url and not public_url(final_url))):
            raise ValueError(f'Unexpected publisher receipt for {name}')
        common = {key: row.get(key) for key in ('requestedUrl', 'finalUrl', 'status', 'outcome', 'capturedAt')}
        if row['outcome'] == 'complete':
            raw = body.read_bytes()
            if (not final_url or row['status'] != 200 or row['bodyFile'] != name
                    or row['bytes'] != len(raw) or row['sha256'] != sha(raw)):
                raise ValueError(f'Invalid publisher body for {name}')
            return raw, {**common, 'bytes': len(raw), 'sha256': row['sha256']}
        if (row['outcome'] not in {'capture-error', 'http-error'} or body.exists()
                or any(row[key] is not None for key in ('bodyFile', 'bytes', 'sha256'))):
            raise ValueError(f'Invalid failure receipt for {name}')
        return None, {**common, 'errorType': row['errorType']}


class CreatureSpellLinks(HTMLParser):
    """Retain the link, heading and whether its paragraph belongs to a stat block."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tags = []
        self.heading = None
        self.links = []
        self.paragraph = None
        self.active_link = None

    def handle_starttag(self, tag, raw_attrs):
        attrs = dict(raw_attrs)
        css = set(attrs.get('class', '').split())
        if tag not in VOID_TAGS:
            self.tags.append((tag, css))
        if not any('p-article-content' in c for _, c in self.tags):
            return
        if tag in {'h2', 'h3'} and attrs.get('id'):
            self.heading = attrs['id']
        if tag == 'p':
            if self.paragraph is not None:
                raise ValueError('Nested paragraph in audited article')
            self.paragraph = {'text': [], 'links': []}
        if tag == 'a' and attrs.get('href'):
            parsed = urlsplit(urljoin(PUBLISHER, attrs['href']))
            if not parsed.path.startswith('/spells/'):
                return
            if (parsed.scheme != 'https' or parsed.netloc != 'www.dndbeyond.com' or parsed.query
                    or parsed.fragment or not SPELL_LINK.fullmatch(parsed.path) or not self.heading
                    or self.active_link is not None):
                raise ValueError('Unresolved spell link in creature article')
            self.active_link = {
                'href': parsed.path, 'heading': self.heading, 'label': [],
                'statBlock': any('stat-block-finder' in c for _, c in self.tags),
            }

    def handle_data(self, data):
        if self.paragraph is not None:
            self.paragraph['text'].append(data)
        if self.active_link is not None:
            self.active_link['label'].append(data)

    def handle_endtag(self, tag):
        if tag == 'a' and self.active_link is not None:
            link, self.active_link = self.active_link, None
            link['label'] = clean(''.join(link['label']))
            if self.paragraph is None:
                raise ValueError('Spell link outside a paragraph')
            self.paragraph['links'].append(link)
        if tag == 'p' and self.paragraph is not None:
            text = clean(''.join(self.paragraph['text']))
            for link in self.paragraph['links']:
                self.links.append({**link, 'clauseText': text})
            self.paragraph = None
        for index in range(len(self.tags) - 1, -1, -1):
            if self.tags[index][0] == tag:
                self.tags = self.tags[:index]
                break


def identify_legacy_spell(href, label, sources, card_by_name):
    url = urljoin(PUBLISHER, href)
    pid = FILTER_PARSER['publisher_id'](url)
    name = name_key(label)
    observed = [fid for fid, cards in sources.items() if name_key(cards.get(pid, '')) == name]
    card = card_by_name.get(name)
    if not observed or not card:
        raise ValueError(f'Missing exact legacy edition or playable name for {url}')
    if 'publisherUrl' in card and card['publisherUrl'] != url:
        raise ValueError(f'Changed official non-SRD spell card {url}')
    return {'url': url, 'publisherCardId': int(pid), 'level': card['level'],
            'localSpellId': card['id'], 'editionFilters': observed}


def spelljammer_evidence(html, sources, card_by_name):
    identity = IdentityParser()
    identity.feed(html)
    identity.close()
    if (identity.canonical != [MCV1_ARTICLE] or 'Spelljammer Creatures' not in identity.titles):
        raise ValueError('Wrong Spelljammer Creatures body')
    container = Article('div', 'p-article-content')
    container.feed(html)
    container.close()
    if container.containers != 1 or container.depth:
        raise ValueError('Ambiguous Spelljammer Creatures article body')
    parser = CreatureSpellLinks()
    parser.feed(html)
    parser.close()
    links = {}
    for link in parser.links:
        card = identify_legacy_spell(link['href'], link['label'], sources, card_by_name)
        item = links.setdefault(card['url'], {**card, 'contexts': []})
        context = {'heading': link['heading'], 'area': 'stat-block' if link['statBlock'] else 'creature-description'}
        if context not in item['contexts']:
            item['contexts'].append(context)
    if len(links) != 13:
        raise ValueError('Expected exactly 13 distinct legacy links in the captured creature article')
    clauses = []
    for heading, href, kind, markers in CANDIDATE_CLAUSES:
        matches = [link for link in parser.links if link['heading'] == heading
                   and link['href'] == href and all(marker in name_key(link['clauseText']) for marker in markers)]
        if len(matches) != 1:
            raise ValueError(f'Changed creature-only spell use: {heading}/{kind}')
        clauses.append({'heading': heading, 'kind': kind, 'spellId': links[PUBLISHER + href]['localSpellId'],
                        'paragraphSha256': sha(matches[0]['clauseText'].encode()),
                        'scope': 'creature-only'})
    return {'chapterUrl': MCV1_ARTICLE, 'linkedSpells': sorted(links.values(), key=lambda row: row['publisherCardId']),
            'creatureOnlyClauses': clauses, 'unlinkedReferencesExhaustive': False}


def cos_character_options(raw):
    from pypdf import PdfReader

    pages = [name_key(page.extract_text()) for page in PdfReader(BytesIO(raw)).pages]
    if (len(pages) != 2 or not all(heading in pages[0] for heading in
                                  ('curse of strahd: character options', 'haunted one', 'heart of darkness'))
            or 'gothic trinkets' not in pages[1]):
        raise ValueError('Wrong or incomplete Curse of Strahd: Character Options PDF')
    spell_definition_markers = re.compile(r'casting time\s*:|spell lists|spell descriptions', re.I)
    return {'pages': len(pages), 'observedContent': ['background', 'gothic-trinket-table'],
            'spellDefinitionMarkers': [i for i, page in enumerate(pages, 1) if spell_definition_markers.search(page)]}


def inspect_publication(raw, snap, filter_id, title):
    final_url = snap['finalUrl']
    if raw is None:
        kind = 'unavailable'
        if final_url and urlsplit(final_url).netloc == MARKET:
            kind = 'store-body-unavailable'
        return {'surface': kind}
    if filter_id == 26 and final_url == COS_PDF:
        return {'surface': 'open-publisher-pdf', **cos_character_options(raw)}
    html = raw.decode('utf-8')
    path = urlsplit(final_url).path
    if path.startswith('/claim/source/'):
        expected = PUBLISHER + '/claim/source/' + CLAIM_SLUGS.get(filter_id, '')
        parser = IdentityParser()
        parser.feed(html)
        parser.close()
        if final_url != expected or not any(name_key(h).startswith('claim ') for h in parser.titles):
            raise ValueError(f'Unexpected claim page for {title}')
        return {'surface': 'claim-page'}
    if filter_id == 89 and final_url == MCV1_ARTICLE:
        return {'surface': 'open-creature-chapter'}
    if final_url != snap['requestedUrl']:
        raise ValueError(f'Unexpected publisher surface for {title}')
    parser = Toc()
    parser.feed(html)
    parser.close()
    if (not 1 <= parser.roots <= 4 or not parser.h1 or set(map(clean, parser.h1)) != {clean(title)}
            or not parser.links):
        raise ValueError(f'Wrong title or missing contents for {title}')
    relevant = sorted({(clean(row['label']), urljoin(PUBLISHER, row['href']))
                       for row in parser.links if row['href'] and MATERIAL.search(row['label'])})
    if any(urlsplit(url).netloc != 'www.dndbeyond.com' or urlsplit(url).scheme != 'https'
           for _, url in relevant):
        raise ValueError(f'Foreign table-of-contents link for {title}')
    return {'surface': 'table-of-contents', 'scopedLinkCount': len(parser.links),
            'spellRelatedHeadings': [{'label': label, 'url': url} for label, url in relevant]}


def editorial_proof(html):
    article = Article('section', 'p-article-content').finish(html, 'Update on D&D vs. Rick and Morty')
    matching = [p for p in article.paragraphs if 'adult swim' in name_key(p['text'])]
    if not matching or not any('no longer be available for purchase' in name_key(p['text']) for p in article.paragraphs):
        raise ValueError('Missing licensing-expiry and purchase notice')
    return {'publisherNotesLicensingExpiry': True, 'publisherNotesDelisting': True}


def feast_editorial_proof(html, sources, card_by_name):
    article = Article('section', 'p-article-content').finish(
        html, "Heroes' Feast: The Joys of Running High-Level Adventures")
    level_evidence = any('saving the children' in name_key(p['text']) and '10th-level' in name_key(p['text'])
                         for p in article.paragraphs)
    spell_evidence = [p for p in article.paragraphs if '10th level' in name_key(p['text'])
                      and '5th-level spells' in name_key(p['text'])]
    if not level_evidence or len(spell_evidence) != 1:
        raise ValueError('Missing adventure-level spell reference')
    linked = [identify_legacy_spell(a['href'], a['text'], sources, card_by_name)
              for a in spell_evidence[0]['links'] if a['href'] and a['href'].startswith('/spells/')]
    if {card['localSpellId'] for card in linked} != {'srd51:2014:spell:raise-dead', 'srd51:2014:spell:dominate-person'}:
        raise ValueError('Unexpected named spell examples in the editorial article')
    return {'levelReferenced': 10, 'spellLevelReferenced': 5, 'linkedExamples': linked,
            'scope': 'editorial-examples'}


def followup_evidence(captures, sources, card_by_name):
    rows = []
    for label, (filter_id, path, expected) in FOLLOWUPS.items():
        raw, snapshot = captures.resource(label + '.html', PUBLISHER + path)
        final_url = snapshot['finalUrl']
        if expected == 'unavailable':
            correct = raw is None
        elif expected == 'claim-page':
            correct = raw is not None and final_url == PUBLISHER + '/claim/source/spelljammer-academy'
        elif expected == 'legacy-notice':
            correct = raw is not None and final_url == PUBLISHER + '/legacy'
        elif expected == 'delisting-notice':
            correct = raw is not None and final_url == PUBLISHER + FOLLOWUPS['rick-and-morty-update'][1]
        else:
            correct = raw is not None and final_url == PUBLISHER + path
        if not correct:
            raise ValueError(f'Changed chapter or access result for {label}')
        row = {'filterValue': filter_id, 'label': label, 'surface': expected, 'snapshot': snapshot}
        if expected == 'delisting-notice':
            row.update(editorial_proof(raw.decode('utf-8')))
        if expected == 'editorial-article':
            row.update(feast_editorial_proof(raw.decode('utf-8'), sources, card_by_name))
        rows.append(row)
    return rows


def build(supplements, final_a, final_b, chapters, filter_capture, root=ROOT):
    input_files = (FILTERS, PRIOR, LIBRARY, SRD, ADVENTURE_AUDIT, FILTER_AUDIT, *PACKS)
    inputs = {path: (root / path).read_bytes().replace(b'\r\n', b'\n') for path in input_files}
    source_report, prior, library, srd = [json.loads(inputs[p]) for p in (FILTERS, PRIOR, LIBRARY, SRD)]
    library_by_id = {row['providerSourceId']: row for row in library['records']}
    empty = {row['filterValue']: row for row in source_report['sourceFilters'] if row['rows'] == 0}
    prior_numbers = {row['filter']['filterValue'] for row in prior['books']} | {prior['frozenSick']['filter']['filterValue']}
    selected = set(EXPLICIT_SUPPLEMENT) | set(FINAL_A) | set(FINAL_B)
    if len(prior_numbers) != 27 or len(empty) != 59 or prior_numbers & selected or prior_numbers | selected != empty.keys():
        raise ValueError('Empty filter reconciliation changed')
    if len(srd['entries']) != 319:
        raise ValueError('SRD 5.1 spell index changed')
    cards = {name_key(row['nameEn']): {'id': row['id'], 'level': row['level']} for row in srd['entries']}
    for path in PACKS:
        for entry in json.loads(inputs[path])['entries']:
            key = name_key(entry['name']['en'])
            if key in cards or entry['kind'] != 'spell' or entry['ruleset'] != '5e-2014' or not entry['text'].strip():
                raise ValueError(f'Ambiguous playable name {key}')
            cards[key] = {'id': entry['id'], 'level': entry['spell']['level'], 'publisherUrl': entry['source']['url']}
    if len(cards) != 524:
        raise ValueError('Pinned playable spell composition changed')

    edition_filters = {}
    for fid in (1, 2):
        metadata, links = FILTER_PARSER['read_book'](Path(filter_capture), fid)
        if metadata != next(row for row in source_report['sourceFilters'] if row['filterValue'] == fid):
            raise ValueError(f'Hash or selected legacy filter changed: {fid}')
        edition_filters[fid] = links

    rows = []
    creature_chapter = None
    capture_groups = (
        (CaptureSet(supplements), {fid: slug + '.html' for fid, slug in EXPLICIT_SUPPLEMENT.items()}),
        (CaptureSet(final_a), {fid: ('source-26.pdf' if fid == 26 else f'source-{fid}.html') for fid in FINAL_A}),
        (CaptureSet(final_b), {fid: f'source-{fid}.html' for fid in FINAL_B}),
    )
    for capture, files in capture_groups:
        for filter_id, filename in files.items():
            entry = empty[filter_id]
            url = COS_PDF if filter_id == 26 else library_by_id[filter_id]['sourceUrl']
            raw, snapshot = capture.resource(filename, url)
            surface = inspect_publication(raw, snapshot, filter_id, entry['selectedTitle'])
            rows.append({'filterValue': filter_id, 'filterUrl': entry['url'], 'title': entry['selectedTitle'],
                         'snapshot': snapshot, **surface})
            if surface['surface'] == 'open-creature-chapter':
                creature_chapter = spelljammer_evidence(raw.decode('utf-8'), edition_filters, cards)
    if creature_chapter is None:
        raise ValueError('Missing audited creature chapter')
    rick = next(row for row in rows if row['filterValue'] == 54)
    links = {(row['label'], row['url']) for row in rick['spellRelatedHeadings']}
    if not all((label, PUBLISHER + url) in links for label, url in SPELL_APPENDIX_LINKS):
        raise ValueError('Missing the indexed book spell headings')

    return {
        'schemaVersion': 1,
        'scope': 'remaining-source-surfaces-for-selected-empty-spell-filters',
        'approvedDenominator': None,
        'fullPublicationContentVerified': False,
        'previousReportFilterValues': sorted(prior_numbers),
        'remainingFilters': sorted(rows, key=lambda row: row['filterValue']),
        'surfaceCounts': dict(sorted(Counter(row['surface'] for row in rows).items())),
        'followups': followup_evidence(CaptureSet(chapters), edition_filters, cards),
        'spelljammerCreatures': creature_chapter,
        'inputSha256': {path: sha(raw) for path, raw in inputs.items()},
        'generatorSha256': sha(Path(__file__).read_bytes().replace(b'\r\n', b'\n')),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('supplements', 'final_a', 'final_b', 'chapters', 'filter_capture'):
        parser.add_argument(name, type=Path)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    report = build(args.supplements, args.final_a, args.final_b, args.chapters, args.filter_capture)
    if args.output:
        args.output.write_bytes((json.dumps(report, ensure_ascii=False, indent=2) + '\n').encode())
    print(json.dumps({'filterSurfaces': len(report['remainingFilters']), 'surfaceCounts': report['surfaceCounts'],
                      'linkedSpells': len(report['spelljammerCreatures']['linkedSpells'])}))


if __name__ == '__main__':
    main()
