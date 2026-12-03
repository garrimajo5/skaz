"""Audit damage evidence for all 319 spells in the pinned SRD 5.1 PDF.
"""
import argparse
import hashlib
import json
import re
from collections import Counter
from functools import lru_cache
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SOURCE_SHA256 = '2504d2a0abb0a4d491a939be4f17910a2dde0312570ab8d208080225ccf0a1f0'
SOURCE_URL = 'https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf'
DAMAGE_TYPES = (
    'acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic',
    'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder',
)
ROLL = r'\d+d\d+(?:\s*\+\s*\d+)?'
TYPE = '|'.join(DAMAGE_TYPES)
AMOUNT = r'(?:' + ROLL + r'|\d+)'
TYPED_DAMAGE = re.compile(r'\b' + AMOUNT + r'\s+(' + TYPE + r')\s+damage\b', re.I)
TYPE_BEFORE_ROLL = re.compile(r'\b(' + TYPE + r') damage equal to ' + ROLL, re.I)
ACCUMULATED_BLAST = re.compile(r'\b(fire) damage equal to the total accumulated damage\b', re.I)
LAYER_DESTRUCTION = re.compile(
    r'\b(?:the|this) layer can be destroyed by dealing at least \d+ (?:' + TYPE + r') damage to it\b', re.I,
)
ALTERNATIVES = re.compile(
    r'\b' + ROLL + r'\s+((?:(?:' + TYPE + r'),\s*)*(?:' + TYPE + r'),?\s+or (?:' + TYPE + r'))\s+damage\b', re.I,
)
CONTEXTUAL_ATTACK_BONUS = re.compile(
    r'\byour attacks and spells deal an extra ' + ROLL + r'\s+(' + TYPE + r')\s+damage to the target\b', re.I,
)
SELF_HAZARD = re.compile(
    r'\bexpels you and deals ' + AMOUNT + r' (' + TYPE + r') damage to you\b', re.I,
)
HAZARD_CONDITIONS = {
    'occupied-destination': re.compile(
        r'\byou and any creature traveling with you each take ' + ROLL
        + r' (' + TYPE + r') damage, and the spell fails to teleport you\b', re.I,
    ),
    'failed-planar-contact': re.compile(
        r'\bon a failure, you take ' + ROLL + r' (' + TYPE + r') damage and are insane\b', re.I,
    ),
    'occupied-return': re.compile(
        r'\byou are immediately shunted to the nearest unoccupied space that you can occupy and take '
        r'(' + TYPE + r') damage equal to twice the number of feet you are moved\b', re.I,
    ),
    'teleport-mishap': re.compile(
        r'\beach teleporting creature \(or the target object\) takes ' + ROLL
        + r' (' + TYPE + r') damage, and the GM rerolls\b', re.I,
    ),
    'wish-stress': re.compile(
        r'\bafter enduring that stress, each time you cast a spell until you finish a long rest, '
        r'you take ' + ROLL + r' (' + TYPE + r') damage per level of that spell\b', re.I,
    ),
}
ANIMATED_ATTACKS = re.compile(
    r'\bslam attack with an attack bonus and bludgeoning damage determined by its size\b', re.I,
)
ANIMATED_ALTERNATIVES = re.compile(r'\binflicts slashing or piercing damage based on its form\b', re.I)
UNTYPED_CLAUSE = re.compile(r'\b(?:takes?|deals?)\s[^.!?]*\bdamage\b[^.!?]*', re.I)
NON_DAMAGE_CLAUSES = re.compile(
    r'\b(?:takes?|deals?) no (?:falling )?damage\b|'
    r'\btakes? damage, (?:the target can make|or someone uses)\b|'
    r"\bdoesn't take damage from falling 20 feet or less\b|"
    r'\bdeals only half damage with weapon attacks that use Strength\b|'
    r'\btakes any damage(?: or if someone else uses an action| or is targeted by another spell|(?=\.))|'
    r'\ba sound loud enough to deal thunder damage or deafen a creature\b|'
    r'\bcan still take damage from the heat\b|'
    r'\btakes damage, it makes a new Wisdom saving throw\b|'
    r'\btakes damage, it is stunned until the end of its next turn\b|'
    r'\btakes any damage or if another creature uses its action to shake the sleeper awake\b|'
    r'\bdeals when it appears increases by 2d6, and the damage from passing through the sheet of frigid air increases by 1d6\b|'
    r'\bthe illusion takes any damage, it disappears\b|'
    r'\btakes damage or if someone uses an action to shake or slap it awake\b',
    re.I,
)
REPEATED_DAMAGE = re.compile(
    r'\btakes? (?:half(?: as much)?|the(?: same)?) damage\b|\bdeals maximum damage\b', re.I,
)
WEAPON_CHANGE = re.compile(
    r"\bweapon's damage die becomes a d8\b|"
    r'\battacks with them deal 1d4 (?:extra|less) damage\b|'
    r'\bweapon becomes a magic weapon with a \+1 bonus to attack rolls and damage rolls\b',
    re.I,
)
NATURAL_WEAPON = re.compile(
    r'\bunarmed strikes deal 1d6 bludgeoning, piercing, or slashing damage\b', re.I,
)
TRANSFERRED_DAMAGE = re.compile(r'\bit takes damage, you take the same amount of damage\b', re.I)
WEAPON_ADDITION = re.compile(
    r'\b(?:your weapon attacks deal|you deal) an extra ' + ROLL
    + r'(?:\s+(' + TYPE + r'))?\s+damage'
    + r'\s+(?:on a hit\b|to the target whenever you hit it with a weapon attack\b)|'
    r'\bthe attack deals an extra ' + ROLL + r'\s+(' + TYPE + r') damage to the target\b',
    re.I,
)
DAMAGE_TRIGGERS = {
    'response-to-damage': re.compile(r'^1 reaction, which you take in response to being damaged by a creature\b', re.I),
    'ignited-web': re.compile(r'\bwebs exposed to fire burns away in 1 round\b', re.I),
    'movement-in-area': re.compile(r'\bmoves into or within the area, it takes 2d4 piercing damage\b', re.I),
    'melee-hit': re.compile(r'\ba creature within 5 feet of you hits you with a melee attack, the shield erupts\b', re.I),
    'disobeys-instructions': re.compile(r'\bacts in a manner directly counter to your instructions\b', re.I),
    'target-wakes': re.compile(r'\bwhen the target wakes up, it takes 3d6 psychic damage\b', re.I),
    'bead-detonates': ACCUMULATED_BLAST,
}
CONTEXTS = {
    'caster-alignment': re.compile(r'\bradiant damage \(if you are good or neutral\) or 3d8 necrotic damage \(if you are evil\)', re.I),
    'chosen-runes': re.compile(r'\byour choice when you create the glyph\b', re.I),
    'shield-variant': re.compile(r'\bfire damage from a warm shield, or 2d8 cold damage from a cold shield\b', re.I),
    'whirlpool-option': re.compile(r'\btakes 2d8 bludgeoning damage and is caught in the vortex\b', re.I),
    'hand-option': re.compile(r'\bthe damage from the clenched fist option increases\b', re.I),
    'ward-damage-choice': re.compile(r'\bradiant or necrotic damage \(your choice when you cast this spell\)', re.I),
    'thorn-wall-contact': re.compile(r'\bboth types of damage increase by 1d8\b', re.I),
    'random-rays': re.compile(r'\bfor each target, roll a d8 to determine which color ray affects it\b', re.I),
    'wall-layers': re.compile(r"\bone layer at a time through all the wall's layers\b", re.I),
    'chosen-symbol': re.compile(
        r'\bdeath\. each target must make a Constitution saving throw, taking 10d10 necrotic damage\b', re.I,
    ),
}
SCOPES = {
    0: ('srd51-cantrips', 24), 1: ('srd51-level-one', 49),
    2: ('srd51-level-two', 54), 3: ('srd51-level-three', 42),
    4: ('srd51-level-four', 31), 5: ('srd51-level-five', 37),
    6: ('srd51-level-six', 31), 7: ('srd51-level-seven', 20),
    8: ('srd51-level-eight', 16), 9: ('srd51-level-nine', 15),
}


def normalize(text):
    text = re.sub(r'System\s+Reference\s+Document\s+5\.1\s+\d+', ' ', text)
    uniform = re.sub(r'\s+', ' ', text).replace('’', "'").strip()
    for split, word in [
        ('transmutatio n', 'transmutation'), ('at tacks', 'attacks'),
        ('tak es', 'takes'), ('take s', 'takes'),
        ('dam age', 'damage'), ('necromanc y', 'necromancy'), ('slash ing', 'slashing'),
        ('radian t', 'radiant'), ('light ning', 'lightning'), ('poi son', 'poison'),
        ('n earest', 'nearest'), ('3 d10', '3d10'),
    ]:
        uniform = re.sub(r'\b' + split + r'\b', word, uniform)
    return uniform


def spell_header(row):
    name = re.escape(normalize(row['nameEn']))
    school = re.escape(row['school'])
    level = row['level']
    if level == 0:
        subtitle = school + r'\s+cantrip'
    else:
        suffix = {1: 'st', 2: 'nd', 3: 'rd'}.get(level, 'th')
        subtitle = str(level) + suffix + r'\W*level\s+' + school
    return re.compile(name + r'\s+' + subtitle + r'\s*(?:\(ritual\))?\s*Casting Time:', re.I)


def description(text, row, following):
    start = spell_header(row).search(text)
    if start is None:
        raise ValueError(f"Missing spell header: {row['nameEn']}")
    if following is None:
        return text[start.end():].strip()
    next_start = spell_header(following).search(text, start.end())
    if next_start is None:
        raise ValueError(f"Missing following spell header: {following['nameEn']}")
    return text[start.end():next_start.start()].strip()


def classify(text):
    weapon_bonus = WEAPON_ADDITION.search(text)
    weapon_change = WEAPON_CHANGE.search(text)
    natural_weapon = NATURAL_WEAPON.search(text)
    transfer = TRANSFERRED_DAMAGE.search(text)
    attack_bonus = CONTEXTUAL_ATTACK_BONUS.search(text)
    animated_attacks = ANIMATED_ATTACKS.search(text)
    hazards = [(name, pattern.search(text)) for name,pattern in HAZARD_CONDITIONS.items()]
    self_hazard = SELF_HAZARD.findall(text) + [match.group(1) for _,match in hazards if match]
    direct_text = text
    for pattern in (
        WEAPON_ADDITION, WEAPON_CHANGE, NATURAL_WEAPON, TRANSFERRED_DAMAGE,
        CONTEXTUAL_ATTACK_BONUS, SELF_HAZARD, LAYER_DESTRUCTION, *HAZARD_CONDITIONS.values(),
    ):
        direct_text = pattern.sub('', direct_text)
    direct_patterns = (TYPED_DAMAGE, TYPE_BEFORE_ROLL, ALTERNATIVES, ACCUMULATED_BLAST)
    groups = [match.lower() for pattern in direct_patterns for match in pattern.findall(direct_text)]
    types = sorted({kind for group in groups for kind in re.findall(TYPE, group)})
    candidates = NON_DAMAGE_CLAUSES.sub('', direct_text)
    if types:
        candidates = REPEATED_DAMAGE.sub('', candidates)
    if any(not any(pattern.search(clause) for pattern in direct_patterns)
           for clause in UNTYPED_CLAUSE.findall(candidates)):
        raise ValueError('Damage clause needs source review')
    weapon = weapon_bonus or weapon_change or natural_weapon
    if sum(bool(value) for value in (weapon, types, transfer, attack_bonus, self_hazard, animated_attacks)) > 1:
        raise ValueError('Mixed kinds of damage need source review')
    if weapon:
        damage = {'kind': 'weapon-modifier'}
        if natural_weapon:
            damage.update(types=['bludgeoning', 'piercing', 'slashing'], typeSelection='natural-weapon')
        elif weapon_bonus:
            weapon_type = weapon_bonus.group(1) or weapon_bonus.group(2)
            if weapon_type:
                damage['types'] = [weapon_type.lower()]
        return damage
    if transfer:
        return {'kind': 'transferred'}
    if attack_bonus:
        return {'kind': 'attack-modifier', 'types': [attack_bonus.group(1).lower()]}
    if self_hazard:
        hazard = {'kind': 'self-hazard', 'types': sorted({kind.lower() for kind in self_hazard})}
        trigger = next((name for name,match in hazards if match), None)
        if trigger:
            hazard['trigger'] = trigger
        return hazard
    if animated_attacks:
        damage = {'kind': 'granted-attacks', 'types': ['bludgeoning']}
        if ANIMATED_ALTERNATIVES.search(text):
            damage['refereeOptions'] = ['piercing', 'slashing']
        return damage
    if types:
        damage = {'kind': 'direct', 'types': types}
        trigger = next((name for name, pattern in DAMAGE_TRIGGERS.items() if pattern.search(text)), None)
        if trigger:
            damage['trigger'] = trigger
        selection = next((name for name, pattern in CONTEXTS.items() if pattern.search(text)), None)
        if selection:
            damage['typeSelection'] = selection
        return damage
    return {'kind': 'none'}


def audit(pdf, level):
    from pypdf import PdfReader

    if hashlib.sha256(pdf.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise ValueError('PDF hash differs from the pinned SRD 5.1')
    index = json.loads((ROOT / 'catalog/srd51-spells.index.json').read_text(encoding='utf-8'))
    if index['sourceSha256'] != SOURCE_SHA256 or index['sourceUrl'] != SOURCE_URL:
        raise ValueError('Spell index is from another source')
    scope, expected_count = SCOPES[level]
    reader = PdfReader(pdf)

    @lru_cache(maxsize=None)
    def page_text(page):
        return normalize(reader.pages[page - 1].extract_text())

    entries = {}
    spells = index['entries']
    for i, row in enumerate(spells):
        if row['level'] != level:
            continue
        page = row['page']
        following = spells[i + 1] if i + 1 < len(spells) else None
        if following is None and (row['id'] != 'srd51:2014:spell:zone-of-truth' or page != 193):
            raise ValueError('Unexpected final spell in the pinned PDF')
        # Zone of Truth ends on page 194. Page 195 starts the traps chapter.
        stop_page = following['page'] if following else 194
        text = ' '.join(page_text(n) for n in range(page, stop_page + 1))
        try:
            damage = classify(description(text, row, following))
        except ValueError as error:
            raise ValueError(f"{row['nameEn']} (page {page}): {error}") from error
        entries[row['id']] = {'page': page, 'damage': damage}
    if len(entries) != expected_count:
        raise ValueError(f'Expected {expected_count} reviewed spells in {scope}, found {len(entries)}')
    return {
        'schemaVersion': 1,
        'ruleset': '5e-2014',
        'sourceUrl': SOURCE_URL,
        'sourceSha256': SOURCE_SHA256,
        'usage': 'cc-by-4.0',
        'scope': scope,
        'counts': dict(sorted(Counter(row['damage']['kind'] for row in entries.values()).items())),
        'entries': entries,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path)
    parser.add_argument('--level', type=int, choices=SCOPES, default=0)
    output = parser.add_mutually_exclusive_group()
    output.add_argument('--check', type=Path)
    output.add_argument('--output', type=Path)
    args = parser.parse_args()
    result = audit(args.pdf, args.level)
    if args.check:
        if result != json.loads(args.check.read_text(encoding='utf-8')):
            raise SystemExit('Recorded damage evidence differs from the pinned PDF')
        print(f"Verified {len(result['entries'])} spells: {result['counts']}")
    else:
        payload = json.dumps(result, indent=2) + '\n'
        if args.output:
            args.output.write_text(payload, encoding='utf-8', newline='\n')
        else:
            print(payload, end='')


if __name__ == '__main__':
    main()
