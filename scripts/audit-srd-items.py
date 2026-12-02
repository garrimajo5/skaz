"""Read-only audit of selected item fields and rod/staff headings against the pinned SRD 5.1.

Does not verify translated effect text. Unsupported headers fail explicitly.
Requires pypdf and Node.js; does not download or modify source/catalog files.
"""
import argparse
import hashlib
import json
import re
import runpy
import subprocess
from pathlib import Path

shared = runpy.run_path(str(Path(__file__).with_name('srd51-item-audit-source.py')))
normalize, ROOT, SHA256 = shared['normalize'], shared['ROOT'], shared['SHA256']
wondrous_groups = runpy.run_path(str(Path(__file__).with_name('audit-srd-wondrous-headings.py')))['variant_groups']
RARITY = shared['RARITY']
ROD_STAFF_PAGES = shared['MAGIC_ITEM_PAGES']
ATTUNEMENT_REQUIREMENTS = {
    'by a creature of good alignment': 'Доброе мировоззрение',
    'by a creature of evil alignment': 'Злое мировоззрение',
    'by a spellcaster': 'Заклинатель',
    'by a druid': 'Друид',
    'by a dwarf': 'Дварф',
    'by a paladin': 'Паладин',
    'by a cleric, druid, or paladin': 'Жрец, друид или паладин',
    'outdoors at night': 'На открытом воздухе ночью',
    'by a sorcerer, warlock, or wizard': 'Чародей, колдун или волшебник',
    'by a druid, sorcerer, warlock, or wizard': 'Друид, чародей, колдун или волшебник',
    'by a cleric, druid, or warlock': 'Жрец, друид или колдун',
    'by a bard, cleric, or druid': 'Бард, жрец или друид',
    'by a bard, cleric, druid, sorcerer, warlock, or wizard': 'Бард, жрец, друид, чародей, колдун или волшебник',
}
STAFF_CHARGE_CLAUSES = {
    'Staff of Fire': r'\bThe staff has (\d+) charges\.',
    'Staff of Striking': r'\bThe staff has (\d+) charges\.',
    'Staff of Withering': r'\bThis staff has (\d+) charges and regains\b',
    'Staff of Charming': r'\bexpend 1 of its (\d+) charges\b',
    'Staff of Frost': r'\bThe staff has (\d+) charges\.',
    'Staff of Healing': r'\bThis staff has (\d+) charges\.',
    'Staff of Swarming Insects': r'\bThis staff has (\d+) charges and regains\b',
    'Staff of the Woodlands': r'\bThe staff has (\d+) charges\b',
    'Staff of Power': r'\bThe staff has (\d+) charges\b',
    'Staff of the Magi': r'\bThe staff has (\d+) charges\b',
}
ITEM_CAPACITY_CLAUSES = {
    'Pipes of Haunting': ('Pipes of the Sewers Wondrous item', r'\bThey have (\d+) charges\.'),
    'Pipes of the Sewers': ('Plate Armor of Etherealness Armor', r'\bThe pipes have (\d+) charges\.'),
    'Robe of Stars': ('Robe of the Archmagi Wondrous item', r"\b(Six) stars, located on the robe's upper front portion, are particularly large\."),
    'Talisman of Pure Good': ('Talisman of the Sphere Wondrous item', r'\bThe talisman has (\d+) charges\.'),
    'Talisman of Ultimate Evil': ('Tome of Clear Thought Wondrous item', r'\bThe talisman has (\d+) charges\.'),
    'Necklace of Fireballs': ('Necklace of Prayer Beads Wondrous item', r'^ This necklace has (1d\d+ \+ \d+) beads hanging from it\.'),
    'Robe of Scintillating Colors': ('', r'^ This robe has (\d+) charges, and it regains\b'),
    'Mace of Terror': ('', r'^ This magic weapon has (\d+) charges\.'),
    'Nine Lives Stealer': ('Oathbow Weapon', r'\bThe sword has (1d\d+ \+ \d+) charges\.'),
    'Trident of Fish Command': ('', r'^ This trident is a magic weapon\. It has (\d+) charges\.'),
    'Hammer of Thunderbolts': ('Handy Haversack Wondrous item', r'\bThe hammer also has (\d+) charges\.'),
    # A boundary is required when the capacity follows other paragraphs.
    'Ring of Elemental Command': ('Ring of Air Elemental Command.', r'\bThe ring has (\d+) charges\.'),
    'Luck Blade': ('Mace of Disruption Weapon', r'\bWish\. The sword has (1d\d+ [–−-] \d+) charges\.'),
    'Dust of Dryness': ('', r'^ This small packet contains (1d\d+ \+ \d+) pinches of dust\.'),
    'Chime of Opening': ('Circlet of Blasting Wondrous item', r'\bThe chime can be used (ten) times\.'),
    'Eyes of Charming': ('', r'^ These crystal lenses fit over the eyes\. They have (\d+) charges\.'),
    'Gem of Brightness': ('', r'^ This prism has (\d+) charges\.'),
    'Gem of Seeing': ('', r'^ This gem has (\d+) charges\.'),
    'Helm of Teleportation': ('', r'^ This helm has (\d+) charges\.'),
    'Restorative Ointment': ('', r'^ This glass jar, 3 inches in diameter, contains (1d\d+ \+ \d+) doses\b'),
    'Medallion of Thoughts': ('', r'^ The medallion has (\d+) charges\.'),
    'Cube of Force': ('Cubic Gate Wondrous item', r'\bThe cube starts with (\d+) charges, and it regains\b'),
    'Cubic Gate': ('Dagger of Venom Weapon', r'\bThe cube has (\d+) charges\. Each use of the cube expends 1 charge\.'),
    'Ring of Evasion': ('', r'^ This ring has (\d+) charges, and it regains\b'),
    'Ring of Animal Influence': ('', r'^ This ring has (\d+) charg ?es, and it regains\b'),
    'Ring of the Ram': ('', r'^ This ring has (\d+) charges, and it regains\b'),
    'Ring of Shooting Stars': (
        '',
        r'^ While wearing this ring in dim light or darkness, you can cast dancing lights and light '
        r'from the ring at will\. Casting either spell from the ring requires an action\. '
        r'The ring has (\d+) charges\b'
    ),
    'Ring of Three Wishes': ('', r'^ While wearing this ring, you can use an action to expend 1 of its (\d+) charges\b'),
}
CAPACITY_CONTINUATION = {'Pipes of the Sewers': 1, 'Staff of Power': 1, 'Chime of Opening': 1}
ROD_STAFF_TITLE = r'Immovable Rod|Rod of [A-Z][a-z]+(?: [A-Z][a-z]+)?|Staff of (?:the )?[A-Z][a-z]+(?: (?:and|[A-Z][a-z]+)){0,2}'
ROD_STAFF_HEADER = rf'\b(?P<name>{ROD_STAFF_TITLE}) (?P<kind>Staff|Rod), (?P<rarity>{RARITY})\b'
RING_WAND_TITLE = r'(?:Ring|Wand) of (?:the )?[A-Z][A-Za-z-]+(?: (?:of|the|[A-Z][A-Za-z-]+))*'
WAR_MAGE_GROUP = 'Wand of the War Mage, +1, +2, or +3'
RING_WAND_HEADER = rf'\b(?P<name>{RING_WAND_TITLE}(?:, \+1, \+2, or \+3)?) (?P<kind>Ring|Wand), (?P<rarity>{RARITY})\b'
ARMOR_GROUP = 'Armor, +1, +2, or +3'
SHIELD_GROUP = 'Shield, +1, +2, or +3'
AMMUNITION_GROUP = 'Ammunition, +1, +2, or +3'
WEAPON_GROUP = 'Weapon, +1, +2, or +3'
TIERED_HEADINGS = {
    AMMUNITION_GROUP: ('Ammunition', 'ammunition-plus'),
    WEAPON_GROUP: ('Weapon', 'weapon-plus'),
    WAR_MAGE_GROUP: ('Wand of the War Mage', 'wand-of-the-war-mage'),
    ARMOR_GROUP: ('Armor', 'armor-plus'),
    SHIELD_GROUP: ('Shield', 'shield-plus'),
}
ARMOR_NAMES = ('Adamantine Armor', 'Animated Shield', ARMOR_GROUP, 'Armor of Invulnerability',
               'Armor of Resistance', 'Armor of Vulnerability', 'Arrow-Catching Shield', 'Demon Armor',
               'Dragon Scale Mail', 'Dwarven Plate', 'Elven Chain', 'Glamoured Studded Leather',
               'Mithral Armor', 'Plate Armor of Etherealness', SHIELD_GROUP, 'Shield of Missile Attraction',
               'Spellguard Shield')
ARMOR_TITLE = '|'.join(re.escape(name) for name in ARMOR_NAMES)
ARMOR_TYPE = r'Armor(?: \([^)]*\))?'
ARMOR_HEADER = rf'\b(?P<name>{ARMOR_TITLE}) (?P<kind>Armor) \((?P<base>[^)]*)\), (?P<rarity>{RARITY})\b'
WEAPON_NAMES = (AMMUNITION_GROUP, 'Arrow of Slaying', 'Berserker Axe', 'Dagger of Venom', 'Dancing Sword',
                'Defender', 'Dragon Slayer', 'Dwarven Thrower', 'Flame Tongue', 'Frost Brand',
                'Giant Slayer', 'Hammer of Thunderbolts', 'Holy Avenger', 'Javelin of Lightning',
                'Luck Blade', 'Mace of Disruption', 'Mace of Smiting', 'Mace of Terror',
                'Nine Lives Stealer', 'Oathbow', 'Scimitar of Speed', 'Sun Blade', 'Sword of Life Stealing',
                'Sword of Sharpness', 'Sword of Wounding', 'Trident of Fish Command', 'Vicious Weapon',
                'Vorpal Sword', WEAPON_GROUP)
WEAPON_TITLE = '|'.join(re.escape(name) for name in WEAPON_NAMES)
WEAPON_TYPE = r'Weapon(?: \([^)]*\))?'
WEAPON_HEADER = rf'\b(?P<name>{WEAPON_TITLE}) (?P<kind>Weapon) \([^)]*\), (?P<rarity>{RARITY})\b'
GEAR_TIERS = {
    'Armor': (ARMOR_GROUP, 'armor', 'light, medium, or heavy', ('rare', 'very rare', 'legendary'), 'You have a bonus to AC'),
    'Shield': (SHIELD_GROUP, 'armor', 'shield', ('uncommon', 'rare', 'very rare'), 'While holding this shield'),
    'Ammunition': (AMMUNITION_GROUP, 'weapon', 'any ammunition', ('uncommon', 'rare', 'very rare'), 'You have a bonus to attack and damage'),
    'Weapon': (WEAPON_GROUP, 'weapon', 'any', ('uncommon', 'rare', 'very rare'), 'You have a bonus to attack and damage'),
}
TYPES = {'Wondrous item': 'wondrous', 'Armor': 'armor', 'Weapon': 'weapon',
         'Ring': 'ring', 'Rod': 'rod', 'Staff': 'staff', 'Wand': 'wand',
         'Potion': 'potion', 'Scroll': 'scroll'}


POTION_TITLE = r'(?:(?:Potion|Oil) of [A-Z][A-Za-z]+(?: [A-Z][A-Za-z]+)*|Philter of Love)'
POTION_HEADER = rf'\b(?P<name>{POTION_TITLE}) (?P<kind>Potion), (?P<rarity>{RARITY})\b'
HEALING_POTIONS = ('Healing', 'Greater Healing', 'Superior Healing', 'Supreme Healing')
GIANT_STRENGTH_POTIONS = ('Hill', 'Frost', 'Stone', 'Fire', 'Cloud', 'Storm')


def giant_strength_potion_rarities(text):
    table = re.search(
        r'\bPotion of Giant Strength Potion, rarity varies .*? Type of Giant Strength Rarity '
        r'Hill giant 21 (Uncommon) Frost/stone giant 23 (Rare) Fire giant 25 (Rare) '
        r'Cloud giant 27 (Very rare) Storm giant 29 (Legendary) Potion of Growth Potion, uncommon\b',
        text,
    )
    if not table:
        raise ValueError('Missing bounded Giant Strength table')
    hill, frost_stone, fire, cloud, storm = (rarity.lower().replace(' ', '-') for rarity in table.groups())
    return dict(zip(GIANT_STRENGTH_POTIONS, (hill, frost_stone, frost_stone, fire, cloud, storm)))


SCROLL_RARITY = f'(?:{RARITY}|varies)'
SCROLL_HEADER = rf'\b(?P<name>Spell Scroll) (?P<kind>Scroll), (?P<rarity>{SCROLL_RARITY})\b'
SCROLL_LEVELS = ('Cantrip', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th')
SCROLL_RARITIES_RU = {
    'обычный': 'common', 'необычный': 'uncommon', 'редкий': 'rare',
    'очень редкий': 'very-rare', 'легендарный': 'legendary',
}


def spell_scroll_rows(text):
    section = re.search(
        r'\bSpell Scroll Scroll, varies .*? Spell Scroll Spell Level Rarity Save DC Attack Bonus '
        r'(?P<table>.*?) A wizard spell .*? Spellguard Shield Armor\b', text,
    )
    if not section:
        raise ValueError('Missing bounded Spell Scroll table')
    table = section['table']
    matches = list(re.finditer(rf'(\w+) ({RARITY}) (\d+) \+(\d+)\b', table, re.IGNORECASE))
    if (tuple(row[1] for row in matches) != SCROLL_LEVELS or
            ' '.join(row[0] for row in matches) != table):
        raise ValueError('Incomplete or unexpected Spell Scroll rows')
    return [(level, row[2].lower().replace(' ', '-'), int(row[3]), int(row[4]))
            for level, row in enumerate(matches)]


def spell_scroll_card_rows(text):
    pattern = (r'^(Заговор|[1-9] круг) — '
               rf"({'|'.join(SCROLL_RARITIES_RU)}) · СЛ (\d+) · атака \+(\d+)$")
    return [(0 if label == 'Заговор' else int(label[0]), SCROLL_RARITIES_RU[rarity], int(dc), int(attack))
            for label, rarity, dc, attack in re.findall(pattern, text, re.MULTILINE)]


def item_capacity(name, tail):
    boundary, clause = ITEM_CAPACITY_CLAUSES[name]
    if boundary:
        body, marker, _ = tail.partition(' ' + boundary)
        if not marker:
            raise ValueError('Missing capacity boundary: ' + name)
    else:
        body = tail
    amounts = re.findall(clause, body)
    if len(amounts) != 1:
        raise ValueError('Missing or duplicated item capacity: ' + name)
    amount = amounts[0]
    word_amounts = {'ten': 10, 'six': 6}
    if amount.lower() in word_amounts:
        return word_amounts[amount.lower()]
    if amount.isdecimal():
        return int(amount)
    # The catalog field is a maximum, even when the initial amount is rolled.
    sides, operator, modifier = re.fullmatch(r'1d(\d+) ([+–−-]) (\d+)', amount).groups()
    return int(sides) + int(modifier) if operator == '+' else int(sides) - int(modifier)


def header(text, name):
    text, name = normalize(text), normalize(name)
    # Normalize the attunement token only inside a parenthesized item heading.
    text = re.sub(r'\( *(?:requires|req uires|r equires|require s) (?:attunement|a ttunement|at tunement|attun ement)\b',
                  '(requires attunement', text)
    if name == 'Horn of Valhalla':
        variants = re.search(
            r'\bHorn of Valhalla Wondrous item, rare \(silver or brass\), very rare \(bronze\), '
            r'or legendary \(iron\) You can use an action\b', text)
        if not variants:
            raise ValueError('Missing bounded Horn of Valhalla rarities')
        return {'type': 'wondrous', 'rarity': 'varies', 'attunement': False}
    war_mage = re.fullmatch(r'Wand of the War Mage, \+([123])', name)
    if war_mage:
        heading = re.search(r'Wand of the War Mage, \+1, \+2, or \+3 Wand, (.*?) \(requires attunement by a spellcaster\) While holding this wand,', text)
        if not heading:
            raise ValueError('Missing bounded War Mage header')
        rows = re.fullmatch(r'uncommon \(\+1\), rare \(\+2\), or very rare \(\+3\)', heading[1])
        if not rows:
            raise ValueError('Unsupported War Mage rarities')
        return {'type': 'wand', 'rarity': ['uncommon', 'rare', 'very-rare'][int(war_mage[1])-1],
                'attunement': True, 'requirementEn': 'by a spellcaster'}
    tier = re.fullmatch(r'(Armor|Shield|Ammunition|Weapon), \+([123])', name)
    if tier:
        heading, kind, base, rarities, next_clause = GEAR_TIERS[tier[1]]
        first, second, third = rarities
        tiers = f'{first} (+1), {second} (+2), or {third} (+3)'
        if f'{heading} {kind.title()} ({base}), {tiers} {next_clause}' not in text:
            raise ValueError(f'Missing bounded {kind} variant header: {name}')
        return {'type': kind, 'rarity': rarities[int(tier[2]) - 1].replace(' ', '-'),
                'attunement': False}
    if name == 'Spell Scroll':
        return {'type': 'scroll', 'rarity': 'varies', 'attunement': False,
                'spellScrollRows': spell_scroll_rows(text)}
    giant_strength = re.fullmatch(r'Potion of (Hill|Frost|Stone|Fire|Cloud|Storm) Giant Strength', name)
    if giant_strength:
        rarity = giant_strength_potion_rarities(text)[giant_strength[1]]
        return {'type': 'potion', 'rarity': rarity, 'attunement': False}
    # Four cards share one named heading and a table, not four separate headings.
    healing = re.fullmatch(r'Potion of (Healing|Greater Healing|Superior Healing|Supreme Healing)', name)
    if healing:
        section = re.search(r'Potion of Healing Potion, rarity varies.*?Potions of Healing Potion of … Rarity HP Regained (.*?) Potion of Heroism', text)
        if not section:
            raise ValueError('Missing bounded healing table')
        row = re.search(r'(?:^|(?<=\d) )' + re.escape(healing[1]) + r' (' + RARITY + r') (\d+)d(\d+) \+ (\d+)(?!\d)', section[1], re.I)
        if not row:
            raise ValueError('Missing healing row: ' + name)
        return {'type': 'potion', 'rarity': row[1].lower().replace(' ', '-'), 'attunement': False,
                'healing': dict(zip(['diceCount', 'diceSides', 'bonus'], map(int, row.group(2, 3, 4))))}
    pattern = re.escape(name) + r' (' + '|'.join(TYPES) + r')(?: \([^)]*\))?, (' + RARITY + r')(?![\w-])(?: \(requires attunement([^)]*)\))?'
    match = re.search(pattern, text)
    if not match:
        raise ValueError('Missing or unsupported item heading: ' + name)
    tail = text[match.end():]
    # Avoid accepting half of a compound rarity or an unrecognized requirement.
    if tail.startswith((' or ', ' (')):
        raise ValueError('Unsupported extended item header: ' + name)
    result = {'type': TYPES[match[1]], 'rarity': match[2].replace('rarity varies', 'varies').replace(' ', '-'),
              'attunement': match[3] is not None}
    if match[3]:
        result['requirementEn'] = match[3].strip().replace(' al ignment', ' alignment')
    if name == 'Robe of the Archmagi':
        color = r"The robe's color corresponds to the alignment .*? You can't attune to a robe of the archmagi that doesn't correspond to your alignment\."
        if not re.match(r'^ This elegant garment[^.]*\. ' + color, tail, re.I):
            raise ValueError('Missing Robe of the Archmagi alignment requirement')
        result['matchingAlignment'] = True
    if name in ITEM_CAPACITY_CLAUSES:
        result['chargeMaximum'] = item_capacity(name, tail)
    if name == 'Scarab of Protection':
        section = tail.split('Scimitar of Speed', 1)[0]
        charges = re.search(r'\bThe scarab has (\d+) charges\.', section)
        if not charges:
            raise ValueError('Missing Scarab charge definition')
        result['chargeMaximum'] = int(charges[1])
    if result['type'] == 'wand':
        charges = re.match(r' (?:This|The) wand has (\d+) charges\b', tail)
        if not charges:
            raise ValueError('Unsupported wand charge definition: ' + name)
        result['chargeMaximum'] = int(charges[1])
    if name in STAFF_CHARGE_CLAUSES:
        # Keep the capacity bound to this item, even if the next one has a similar clause.
        next_heading = re.search(ROD_STAFF_HEADER, tail)
        own = tail[:next_heading.start()] if next_heading else tail
        charges = re.findall(STAFF_CHARGE_CLAUSES[name], own)
        if len(charges) != 1:
            raise ValueError('Missing or duplicated staff capacity: ' + name)
        result['chargeMaximum'] = int(charges[0])
    return result


def bag_of_tricks_capacity(text):
    _, heading, tail = normalize(text).partition('Bag of Tricks Wondrous item, uncommon ')
    rules, table, _ = tail.partition('Gray Bag of Tricks d8 Creature')
    limits = re.findall(r'\bOnce three fuzzy objects have been pulled from the bag, '
                        r'the bag can.t be used again until the next dawn\.', rules)
    if not heading or not table or len(limits) != 1:
        raise ValueError('Missing or duplicated Bag of Tricks capacity')
    return 3


def crystal_ball_telepathy_capacity(text):
    _, start, rest = normalize(text).partition('Crystal Ball of Telepathy.')
    body, end, _ = rest.partition('Crystal Ball of True Seeing.')
    limit = re.findall(r'\bOnce used, the suggestion power of the crystal ball can.t be used again until the next dawn\.', body)
    if not start or not end or len(limit) != 1:
        raise ValueError('Missing or duplicated Crystal Ball of Telepathy limit')
    return 1


def ioun_absorption_limits(text, name):
    headings = {
        'Ioun Stone, Absorption': ('Absorption (Very Rare).', 'Agility (Very Rare).'),
        'Ioun Stone, Greater Absorption': ('Greater Absorption (Legendary).', 'Insight (Very Rare).'),
    }
    heading, following = headings[name]
    _, start, rest = normalize(text).partition(heading)
    body, end, _ = rest.partition(following)
    maxima = re.findall(r'\bOnce the stone has canceled (\d+) levels of spells\b', body)
    ceilings = re.findall(r'\ba spell of (\d+)(?:st|nd|rd|th) level or lower\b', body)
    if not start or not end or len(maxima) != 1 or len(ceilings) != 1:
        raise ValueError('Missing or duplicated Ioun Stone absorption rules: ' + name)
    return {'chargeMaximum': int(maxima[0]), 'spellLevelCeiling': int(ceilings[0])}


def table_wondrous_headers(source_pages):
    variants = {}
    for group in wondrous_groups(source_pages.__getitem__):
        family, pages = group['heading'], group['pages']
        if family == 'Crystal Ball':
            heading = 'Crystal Ball Wondrous item, very rare or legendary (requires attunement)'
            if heading not in normalize(source_pages[pages[0]]):
                raise ValueError('Missing Crystal Ball attunement and rarity heading')
            fields = {'type': 'wondrous', 'rarity': 'varies', 'attunement': True}
        else:
            fields = header(source_pages[pages[0]], family)
        if family == 'Bag of Tricks':
            fields['chargeMaximum'] = bag_of_tricks_capacity(' '.join(source_pages[p] for p in pages))
        for variant in group['variants']:
            name = variant['nameEn']
            if fields['rarity'] not in (variant['rarity'], 'varies') or name in variants:
                raise ValueError('Unexpected Wondrous table metadata: ' + name)
            expected = {**fields, 'rarity': variant['rarity']}
            if 'strength' in variant:
                expected['strengthScore'] = variant['strength']
            if name == 'Crystal Ball of Telepathy':
                expected['chargeMaximum'] = crystal_ball_telepathy_capacity(' '.join(source_pages[p] for p in pages))
            if name in ('Ioun Stone, Absorption', 'Ioun Stone, Greater Absorption'):
                expected.update(ioun_absorption_limits(' '.join(source_pages[p] for p in pages), name))
            variants[name] = (variant['id'], pages[0], expected)
    return variants


def item_heading_inventory(pages, pattern, types, type_clause=None, rarity=RARITY):
    sections = {kind: [] for kind in types}
    labels = '|'.join(kind.title() for kind in types)
    type_clause = type_clause or labels
    seen = set()
    for page, source in sorted(pages.items()):
        text = normalize(source)
        matches = list(re.finditer(pattern, text))
        if len(matches) != len(re.findall(rf'\b(?:{type_clause}), (?:{rarity})\b', text)):
            raise ValueError(f'Unrecognized {labels.lower().replace("|", " or ")} heading on page {page}')
        for match in matches:
            name, kind = match['name'], match['kind'].lower()
            if name in seen:
                raise ValueError('Duplicate item heading: ' + name)
            seen.add(name)
            if name in TIERED_HEADINGS:
                title, slug = TIERED_HEADINGS[name]
                variants = [(f'{slug}-{bonus}', f'{title}, +{bonus}') for bonus in range(1, 4)]
            else:
                variants = [(name.lower().replace(' ', '-'), name)]
            base = match.groupdict().get('base')
            for slug, title in variants:
                entry = {'id': 'srd51:2014:item:' + slug, 'nameEn': title, 'page': page}
                if base is not None:
                    entry['subtype'] = 'shield' if base == 'shield' else 'worn'
                sections[kind].append(entry)
    return [{'itemType': kind, 'entries': entries} for kind, entries in sections.items()]


def rod_staff_inventory(pages):
    return item_heading_inventory(pages, ROD_STAFF_HEADER, ('rod', 'staff'))


def ring_wand_inventory(pages):
    return item_heading_inventory(pages, RING_WAND_HEADER, ('ring', 'wand'))


def armor_inventory(pages):
    return item_heading_inventory(pages, ARMOR_HEADER, ('armor',), ARMOR_TYPE)


def weapon_inventory(pages):
    return item_heading_inventory(pages, WEAPON_HEADER, ('weapon',), WEAPON_TYPE)


def potion_inventory(pages):
    section, = item_heading_inventory(pages, POTION_HEADER, ('potion',))
    entries = []
    for row in section['entries']:
        name, page = row['nameEn'], row['page']
        if name == 'Potion of Healing':
            names = ['Potion of ' + variant for variant in HEALING_POTIONS]
            for label in names:
                header(pages[page], label)
        elif name == 'Potion of Giant Strength':
            kinds = giant_strength_potion_rarities(normalize(pages[page]))
            names = [f'Potion of {kind} Giant Strength' for kind in kinds]
        else:
            entries.append(row)
            continue
        entries.extend({'id': 'srd51:2014:item:' + label.lower().replace(' ', '-'),
                        'nameEn': label, 'page': page} for label in names)
    return [{'itemType': 'potion', 'entries': entries}]


def scroll_inventory(pages):
    return item_heading_inventory(pages, SCROLL_HEADER, ('scroll',), rarity=SCROLL_RARITY)


def check_item_inventory(source_pages, manifest, cards, extract):
    if (manifest['sourceSha256'] != SHA256 or manifest['ruleset'] != '5e-2014' or
            manifest['sourcePageRange'] != list(ROD_STAFF_PAGES) or
            manifest['sections'] != extract(source_pages)):
        raise ValueError('Item inventory differs from the pinned source')
    result = {}
    for section in manifest['sections']:
        kind, entries = section['itemType'], section['entries']
        expected = {entry['id']: entry for entry in entries}
        matching = [card for card in cards if card['item']['type'] == kind or card['id'] in expected]
        if len({card['id'] for card in matching}) != len(matching):
            raise ValueError('Duplicate item card: ' + kind)
        for card in matching:
            row = expected.get(card['id'])
            if (not row or card['item']['type'] != kind or card['name']['en'] != row['nameEn'] or
                    not card['source']['url'].endswith('#page=' + str(row['page']))):
                raise ValueError('Unexpected or mismatched item card: ' + card['id'])
        result[kind] = {'expected': len(entries), 'prepared': len(matching),
                        'missing': sorted(expected.keys() - {card['id'] for card in matching})}
    return result


def check_rod_staff_inventory(source_pages, manifest, cards):
    return check_item_inventory(source_pages, manifest, cards, rod_staff_inventory)


def differences(card, expected):
    item = card['item']
    metadata = ('requirementEn', 'chargeMaximum', 'matchingAlignment', 'spellScrollRows', 'strengthScore', 'spellLevelCeiling')
    errors = [key for key, value in expected.items() if key not in metadata and item.get(key) != value]
    requirement = expected.get('requirementEn')
    if requirement and requirement not in ATTUNEMENT_REQUIREMENTS:
        errors.append('unsupported attunement requirement: ' + requirement)
    else:
        translated = ATTUNEMENT_REQUIREMENTS.get(requirement)
        if translated and expected.get('matchingAlignment'):
            translated += '. Цвет мантии соответствует мировоззрению'
        actual = item.get('attunementRequirement')
        if isinstance(actual, str):
            actual = actual.removesuffix('.')
        if actual != translated:
            errors.append('attunementRequirement')
    if 'healing' in item and 'healing' not in expected:
        errors.append('unexpected healing')
    if 'chargeMaximum' in expected:
        if item.get('charges', {}).get('max') != expected['chargeMaximum']:
            errors.append('chargeMaximum')
    elif 'charges' in item:
        errors.append('unsupported charges')
    if 'spellScrollRows' in expected and spell_scroll_card_rows(card['text']) != expected['spellScrollRows']:
        errors.append('spellScrollRows')
    if 'strengthScore' in expected:
        scores = re.findall(r'\bСилы становится (\d+)\b', card.get('text', ''))
        if scores != [str(expected['strengthScore'])]:
            errors.append('strengthScore')
    if 'spellLevelCeiling' in expected:
        ceilings = re.findall(r'\bотменить заклинание (\d+) круга или ниже\b', card.get('text', ''))
        if ceilings != [str(expected['spellLevelCeiling'])]:
            errors.append('spellLevelCeiling')
    return errors


def wonder_ranges(text):
    """Read only table row starts; nested animal rolls must not become main rows."""
    rows = []
    for line in text.splitlines():
        match = re.match(r'^(\d{2})[–-](100|\d{2})(?=\s|:|$)', normalize(line))
        if match:
            low, high = map(int, match.groups())
            rows.append([low, high or 100])
    cursor = 1
    for low, high in rows:
        if low != cursor or high < low or high > 100:
            raise ValueError('Noncontiguous Wonder table')
        cursor = high + 1
    if cursor != 101:
        raise ValueError('Incomplete Wonder table')
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path)
    parser.add_argument('--item-type', action='append', choices=tuple(TYPES.values()),
                        help='Limit field checks to one or more item types.')
    args = parser.parse_args()
    if hashlib.sha256(args.pdf.read_bytes()).hexdigest() != SHA256:
        raise SystemExit('Source hash differs; only the pinned SRD 5.1 is supported.')
    from pypdf import PdfReader
    reader = PdfReader(args.pdf)
    code = "import{bundledCatalog}from'./server/bundled-catalog.mjs';process.stdout.write(JSON.stringify(bundledCatalog().bundle.entries.filter(e=>e.kind==='item')))"
    cards = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', code], cwd=ROOT, encoding='utf-8'))
    first, last = ROD_STAFF_PAGES
    source_pages = {page: reader.pages[page-1].extract_text() for page in range(first, last+1)}
    table_variants = table_wondrous_headers(source_pages)
    rod_staff = json.loads((ROOT / 'catalog/srd51-rod-staff-inventory.json').read_text(encoding='utf-8'))
    ring_wand = json.loads((ROOT / 'catalog/srd51-ring-wand-inventory.json').read_text(encoding='utf-8'))
    armor = json.loads((ROOT / 'catalog/srd51-armor-inventory.json').read_text(encoding='utf-8'))
    armor_coverage = check_item_inventory(source_pages, armor, cards, armor_inventory)
    all_shields = {row['id'] for row in armor['sections'][0]['entries'] if row['subtype'] == 'shield'}
    missing_shields = sorted(all_shields.intersection(armor_coverage['armor']['missing']))
    armor_coverage['shield'] = {'expected': len(all_shields), 'prepared': len(all_shields) - len(missing_shields),
                                'missing': missing_shields}
    weapons = json.loads((ROOT / 'catalog/srd51-weapon-inventory.json').read_text(encoding='utf-8'))
    weapon_coverage = check_item_inventory(source_pages, weapons, cards, weapon_inventory)
    potions = json.loads((ROOT / 'catalog/srd51-potion-inventory.json').read_text(encoding='utf-8'))
    potion_coverage = check_item_inventory(source_pages, potions, cards, potion_inventory)
    scrolls = json.loads((ROOT / 'catalog/srd51-scroll-inventory.json').read_text(encoding='utf-8'))
    scroll_coverage = check_item_inventory(source_pages, scrolls, cards, scroll_inventory)
    coverage = check_rod_staff_inventory(source_pages, rod_staff, cards)
    ring_wand_coverage = check_item_inventory(source_pages, ring_wand, cards, ring_wand_inventory)
    if args.item_type:
        cards = [card for card in cards if card['item']['type'] in args.item_type]
    pages, failures = {}, []
    for card in cards:
        page = int(card['source']['url'].rsplit('#page=', 1)[1])
        name = card['name']['en']
        # These headings start on the preceding page. The next item still
        # bounds the relevant clauses in header().
        last_page = page + CAPACITY_CONTINUATION.get(name, 0)
        for number in range(page, last_page + 1):
            if number not in pages:
                pages[number] = reader.pages[number-1].extract_text()
        try:
            variant = table_variants.get(name)
            if variant is None:
                expected = header(' '.join(pages[number] for number in range(page, last_page + 1)), name)
            else:
                expected_id, expected_page, expected = variant
                if (card['id'], page) != (expected_id, expected_page):
                    raise ValueError('Wrong ID or page for Wondrous table variant: ' + name)
            errors = differences(card, expected)
            if card['name']['en'] == 'Wand of Wonder':
                source_table = reader.pages[249].extract_text().split('d100', 1)[1].split('Weapon, +1', 1)[0]
                if wonder_ranges(card['text']) != wonder_ranges(source_table):
                    errors.append('wonder table ranges')
            if errors:
                failures.append({'id': card['id'], 'fields': errors, 'source': expected})
        except ValueError as error:
            failures.append({'id': card['id'], 'error': str(error)})
    print(json.dumps({'checked': len(cards), 'rodStaffCoverage': coverage, 'ringWandCoverage': ring_wand_coverage,
                      'armorCoverage': armor_coverage, 'weaponCoverage': weapon_coverage, 'potionCoverage': potion_coverage,
                      'scrollCoverage': scroll_coverage,
                      'failures': failures,
                      'scope': 'Type, rarity, attunement, healing formulas, wand and selected item capacities, Wonder table ranges, Spell Scroll levels, Giant Strength belt scores and Ioun absorption spell ceilings only; effects and recharge need manual review.'}, ensure_ascii=False, indent=2))
    if failures:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
