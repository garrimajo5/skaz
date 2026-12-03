"""Reproduce the 2014 giant habitat index from anonymous publisher captures."""
import argparse
from collections import defaultdict
from dataclasses import dataclass, field
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / 'catalog'
REPORT = CATALOG / 'srd51-giant-habitats.json'
PUBLISHER = 'https://www.dndbeyond.com'
LEGACY_CARDS = {
    'ettin': '16860-ettin',
    'cloud-giant': '16827-cloud-giant',
    'fire-giant': '16862-fire-giant',
    'frost-giant': '16867-frost-giant',
    'hill-giant': '16923-hill-giant',
    'stone-giant': '17024-stone-giant',
    'storm-giant': '17026-storm-giant',
    'ogre': '16969-ogre',
    'oni': '16971-oni',
    'troll': '17040-troll',
}
HABITATS = set('arctic coastal desert forest grassland hill mountain swamp underdark underwater urban'.split())
FIELDS = {
    'page-title': 'title',
    'mon-stat-block__name-link': 'card',
    'mon-stat-block__meta': 'meta',
    'mon-stat-block__attribute': 'attributes',
    'mon-stat-block__tidbit': 'tidbits',
    'ability-block__stat': 'abilities',
    'monster-source': 'source',
    'environment-tags': 'habitatGroup',
    'environment-tag': 'habitats',
}
PACKS = ('srd51-giants', 'srd51-giant-kin', 'srd51-encounter-monsters', 'srd51-encounter-threats')


@dataclass
class Field:
    key: str
    tag: str
    href: str | None
    depth: int = 1
    text: list[str] = field(default_factory=list)


class Card(HTMLParser):
    def __init__(self):
        super().__init__()
        self.active = []
        self.fields = defaultdict(list)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        for capture in self.active:
            if capture.tag == tag:
                capture.depth += 1
        for css in attrs.get('class', '').split():
            key = FIELDS.get(css)
            if key == 'habitats' and not any(item.key == 'habitatGroup' for item in self.active):
                continue
            if key:
                self.active.append(Field(key, tag, attrs.get('href')))
        if attrs.get('id') == 'legacy-badge':
            self.active.append(Field('legacy', tag, None))

    def handle_endtag(self, tag):
        for capture in self.active[:]:
            if capture.tag != tag:
                continue
            capture.depth -= 1
            if capture.depth == 0:
                value = ' '.join(''.join(capture.text).split())
                self.fields[capture.key].append((value, capture.href))
                self.active.remove(capture)

    def handle_data(self, data):
        for capture in self.active:
            capture.text.append(data)

    def only(self, key):
        values = self.fields[key]
        if len(values) != 1:
            raise ValueError(f'Expected one publisher field: {key}')
        return values[0]

    def match(self, key, pattern):
        values = [re.fullmatch(pattern, value) for value, _ in self.fields[key]]
        matches = [match for match in values if match]
        if len(matches) != 1:
            raise ValueError(f'Expected one publisher value for {pattern}')
        return matches[0].group(1)


def inspect_card(html, path, entry):
    card = Card()
    card.feed(html)
    card.close()
    if card.active or card.only('legacy')[0] != 'Legacy':
        raise ValueError(f'Incomplete card or missing legacy badge: {path}')
    name = entry['name']['en']
    if card.only('title')[0] != name or card.only('card') != (name, path):
        raise ValueError(f'Publisher title or identity differs: {path}')
    source = re.fullmatch(r'Basic Rules \(2014\), pg\. (\d+)', card.only('source')[0])
    if not source:
        raise ValueError(f'Expected the 2014 Basic Rules source: {path}')
    monster = entry['monster']
    if card.only('meta')[0].split(',', 1)[0].lower() != f"{monster['size']} {monster['type']}":
        raise ValueError(f'Type or size differs: {path}')
    fields = {
        'armorClass': ('attributes', r'Armor Class (\d+).*'),
        'hitPoints': ('attributes', r'Hit Points (\d+).*'),
        'challenge': ('tidbits', r'Challenge ([\d/]+).*'),
    }
    for key, (section, pattern) in fields.items():
        if card.match(section, pattern) != str(monster[key]):
            raise ValueError(f'{key} differs for {name}')
    for ability, value in monster['abilities'].items():
        if card.match('abilities', rf'{ability.upper()} (\d+).*') != str(value):
            raise ValueError(f'{ability} differs for {name}')
    if int(card.match('attributes', r'Speed (\d+) ft\..*')) != monster['speed']['walk']:
        raise ValueError(f'Walking speed differs for {name}')

    if not card.only('habitatGroup')[0].startswith('Habitat:'):
        raise ValueError(f'Publisher habitat heading differs: {path}')
    habitats = [label.lower() for label, _ in card.fields['habitats']]
    if not habitats or len(set(habitats)) != len(habitats) or not set(habitats) <= HABITATS:
        raise ValueError(f'Unknown or ambiguous habitat labels for {name}')
    return int(source.group(1)), habitats


def audit(folder):
    inventory = json.loads((CATALOG / 'srd51-giant-inventory.json').read_bytes())
    indexed = inventory['sections'][0]['entries']
    if set(row['id'].rsplit(':', 1)[1] for row in indexed) != set(LEGACY_CARDS):
        raise ValueError('The evidence must cover the exact giant inventory')
    ids = {row['id'] for row in indexed}
    entries = {}
    for pack in PACKS:
        for entry in json.loads((CATALOG / (pack + '.json')).read_bytes())['entries']:
            if entry['id'] not in ids:
                continue
            if entry['id'] in entries:
                raise ValueError(f"Duplicated SRD card: {entry['id']}")
            entries[entry['id']] = entry
    captures = json.loads((folder / 'capture.json').read_bytes())
    results = {}
    dates = set()
    for row in indexed:
        entry = entries[row['id']]
        if (entry['ruleset'] != '5e-2014' or entry['name']['en'] != row['nameEn'] or
                entry['source']['url'] != f"{inventory['sourceUrl']}#page={row['page']}"):
            raise ValueError(f"Unexpected SRD card provenance: {row['id']}")
        slug = row['id'].rsplit(':', 1)[1]
        filename = slug + '.html'
        path = '/monsters/' + LEGACY_CARDS[slug]
        url = PUBLISHER + path
        raw = (folder / filename).read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        capture = captures[filename]
        if (capture['outcome'] != 'complete' or capture['status'] != 200 or
                capture['requestedUrl'] != url or capture['finalUrl'] != url or
                capture['bodyFile'] != filename or capture['bytes'] != len(raw) or capture['sha256'] != digest):
            raise ValueError(f'Publisher capture differs from the verified receipt: {filename}')
        source_page, habitats = inspect_card(raw.decode('utf-8'), path, entry)
        dates.add(capture['capturedAt'][:10])
        results[row['id']] = {
            'page': row['page'],
            'habitats': habitats,
            'publisher': {'url': url, 'page': source_page, 'sha256': digest, 'bytes': len(raw)},
        }
    if len(dates) != 1:
        raise ValueError('Expected a single dated source batch')
    return {
        'schemaVersion': 1,
        'ruleset': '5e-2014',
        'sourceUrl': inventory['sourceUrl'],
        'scope': 'srd51Giants',
        'checkedOn': dates.pop(),
        'entries': results,
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('evidence', type=Path)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    result = audit(args.evidence)
    if args.check:
        if result != json.loads(REPORT.read_bytes()):
            raise SystemExit('The checked-in habitat index differs')
        print(f"Verified {len(result['entries'])} giant habitat records")
    else:
        print(json.dumps(result, indent=2))
