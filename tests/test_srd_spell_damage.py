import json
import runpy
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = runpy.run_path(str(ROOT / 'scripts/audit-srd-spell-damage.py'))
classify = SCRIPT['classify']
description = SCRIPT['description']


class SpellDamageTests(unittest.TestCase):
    def test_scoped_spell_text_stops_at_the_next_real_heading(self):
        acid = {'nameEn': 'Acid Splash', 'level': 0, 'school': 'conjuration'}
        aid = {'nameEn': 'Aid', 'level': 2, 'school': 'abjuration'}
        section = (
            'Acid Splash Conjuration cantrip Casting Time: 1 action. '
            'The target takes 1d6 acid damage. Aid may be useful. '
            'Aid 2nd-\u00ad\u2010\u2011level abjuration Casting Time: 1 action. It deals 1d8 fire damage.'
        )
        self.assertEqual(classify(description(section, acid, aid)), {'kind': 'direct', 'types': ['acid']})
        with self.assertRaises(ValueError):
            description(section.split('Aid 2nd')[0], acid, aid)

    def test_damage_is_distinct_from_a_sound_repair_or_weapon_change(self):
        for text in ('You create a rumble of thunder.', 'You mend it, leaving no trace of the former damage.'):
            with self.subTest(text=text):
                self.assertEqual(classify(text), {'kind': 'none'})
        self.assertEqual(classify("The weapon's damage die becomes a d8."), {'kind': 'weapon-modifier'})
        with self.assertRaises(ValueError):
            classify('The target takes damage as specified above.')

    def test_manifest_lists_each_cantrip_on_its_pinned_page(self):
        index = json.loads((ROOT / 'catalog/srd51-spells.index.json').read_text(encoding='utf-8'))
        manifest = json.loads((ROOT / 'catalog/srd51-cantrip-damage.json').read_text(encoding='utf-8'))
        self.assertEqual(manifest['sourceSha256'], index['sourceSha256'])
        self.assertEqual(manifest['sourceUrl'], index['sourceUrl'])
        self.assertEqual(manifest['counts'], {'direct': 10, 'none': 13, 'weapon-modifier': 1})
        expected = {spell['id']: spell['page'] for spell in index['entries'] if spell['level'] == 0}
        self.assertEqual({key: record['page'] for key, record in manifest['entries'].items()}, expected)
        direct = {
            'acid-splash': 'acid', 'chill-touch': 'necrotic', 'eldritch-blast': 'force',
            'fire-bolt': 'fire', 'poison-spray': 'poison', 'produce-flame': 'fire',
            'ray-of-frost': 'cold', 'sacred-flame': 'radiant', 'shocking-grasp': 'lightning',
            'vicious-mockery': 'psychic',
        }
        self.assertEqual({key.rsplit(':', 1)[1]: row['damage']['types']
                          for key, row in manifest['entries'].items() if row['damage']['kind'] == 'direct'},
                         {name: [damage_type] for name, damage_type in direct.items()})
        self.assertEqual(manifest['entries']['srd51:2014:spell:shillelagh']['damage'], {'kind': 'weapon-modifier'})

    def test_explicit_reaction_and_weapon_additions_keep_distinct_damage_semantics(self):
        fire = ('1 reaction, which you take in response to being damaged by a creature within 60 feet. '
                'It takes 2d10 fire damage on a failed save.')
        self.assertEqual(classify(fire),
                         {'kind': 'direct', 'types': ['fire'], 'trigger': 'response-to-damage'})
        self.assertEqual(classify('A dart deals 1d4 + 1 force damage to its target.'),
                         {'kind': 'direct', 'types': ['force']})
        self.assertEqual(classify('Your weapon attacks deal an extra 1d4 radiant damage on a hit.'),
                         {'kind': 'weapon-modifier', 'types': ['radiant']})
        self.assertEqual(classify('You deal an extra 1d6 damage to the target whenever you hit it with a weapon attack.'),
                         {'kind': 'weapon-modifier'})
        for text in ('It takes no falling damage and can land on its feet.',
                     'It takes damage, the target can make another Wisdom saving throw.',
                     'The sleeper takes damage, or someone uses an action to wake it.'):
            with self.subTest(text=text):
                self.assertEqual(classify(text), {'kind': 'none'})

    def test_manifest_lists_each_first_level_spell_with_its_source_page(self):
        index = json.loads((ROOT / 'catalog/srd51-spells.index.json').read_text(encoding='utf-8'))
        manifest = json.loads((ROOT / 'catalog/srd51-level-one-spell-damage.json').read_text(encoding='utf-8'))
        self.assertEqual(manifest['sourceSha256'], index['sourceSha256'])
        self.assertEqual(manifest['counts'], {'direct': 6, 'none': 41, 'weapon-modifier': 2})
        expected = {spell['id']: spell['page'] for spell in index['entries'] if spell['level'] == 1}
        self.assertEqual({key: record['page'] for key, record in manifest['entries'].items()}, expected)
        damage = {key.rsplit(':', 1)[1]: row['damage'] for key, row in manifest['entries'].items()}
        self.assertEqual({name: row['types'] for name, row in damage.items() if row['kind'] == 'direct'},
                         {'burning-hands': ['fire'], 'guiding-bolt': ['radiant'], 'hellish-rebuke': ['fire'],
                          'inflict-wounds': ['necrotic'], 'magic-missile': ['force'], 'thunderwave': ['thunder']})
        self.assertEqual(damage['hellish-rebuke']['trigger'], 'response-to-damage')
        self.assertEqual(damage['divine-favor'], {'kind': 'weapon-modifier', 'types': ['radiant']})
        self.assertEqual(damage['hunters-mark'], {'kind': 'weapon-modifier'})
        for name in ('shield', 'hideous-laughter', 'find-familiar', 'sleep'):
            self.assertEqual(damage[name], {'kind': 'none'})

    def test_second_level_conditions_and_indirect_damage_stay_distinct(self):
        self.assertEqual(classify('The target takes force damage equal to 1d8 + your ability modifier.'),
                         {'kind': 'direct', 'types': ['force']})
        self.assertEqual(classify('Webs exposed to fire burns away in 1 round, dealing 2d4 fire damage.'),
                         {'kind': 'direct', 'types': ['fire'], 'trigger': 'ignited-web'})
        self.assertEqual(classify('When it moves into or within the area, it takes 2d4 piercing damage.'),
                         {'kind': 'direct', 'types': ['piercing'], 'trigger': 'movement-in-area'})
        self.assertEqual(classify('Each time it takes damage, you take the same amount of damage.'),
                         {'kind': 'transferred'})
        self.assertEqual(classify('Your unarmed strikes deal 1d6 bludgeoning, piercing, or slashing damage.'),
                         {'kind': 'weapon-modifier', 'types': ['bludgeoning', 'piercing', 'slashing'],
                          'typeSelection': 'natural-weapon'})
        self.assertEqual(classify('It is immune to thunder damage.'), {'kind': 'none'})

    def test_second_level_manifest_includes_all_locators_and_the_final_spell(self):
        index = json.loads((ROOT / 'catalog/srd51-spells.index.json').read_text(encoding='utf-8'))
        manifest = json.loads((ROOT / 'catalog/srd51-level-two-spell-damage.json').read_text(encoding='utf-8'))
        self.assertEqual(manifest['sourceSha256'], index['sourceSha256'])
        self.assertEqual(manifest['counts'], {'direct': 10, 'none': 39, 'transferred': 1, 'weapon-modifier': 4})
        expected = {spell['id']: spell['page'] for spell in index['entries'] if spell['level'] == 2}
        self.assertEqual({key: record['page'] for key, record in manifest['entries'].items()}, expected)
        damage = {key.rsplit(':', 1)[1]: row['damage'] for key, row in manifest['entries'].items()}
        self.assertEqual({name: row['types'] for name, row in damage.items() if row['kind'] == 'direct'},
                         {'acid-arrow': ['acid'], 'flame-blade': ['fire'], 'flaming-sphere': ['fire'],
                          'heat-metal': ['fire'], 'moonbeam': ['radiant'], 'scorching-ray': ['fire'],
                          'shatter': ['thunder'], 'spike-growth': ['piercing'],
                          'spiritual-weapon': ['force'], 'web': ['fire']})
        self.assertEqual(damage['branding-smite'], {'kind': 'weapon-modifier', 'types': ['radiant']})
        self.assertEqual(damage['warding-bond'], {'kind': 'transferred'})
        for name in ('silence', 'protection-from-poison', 'find-steed', 'zone-of-truth'):
            self.assertEqual(damage[name], {'kind': 'none'})

    def test_third_circle_alternatives_and_indirect_effects_remain_separate(self):
        glyph = ('A creature takes 5d8 acid, cold, fire, lightning, or thunder damage '
                 'on a failed saving throw (your choice when you create the glyph).')
        self.assertEqual(classify(glyph),
                         {'kind': 'direct', 'types': ['acid', 'cold', 'fire', 'lightning', 'thunder'],
                          'typeSelection': 'chosen-runes'})
        spirits = ('It takes 3d8 radiant damage (if you are good or neutral) '
                   'or 3d8 necrotic damage (if you are evil).')
        self.assertEqual(classify(spirits),
                         {'kind': 'direct', 'types': ['necrotic', 'radiant'], 'typeSelection': 'caster-alignment'})
        self.assertEqual(classify('Your attacks and spells deal an extra 1d8 necrotic damage to the target.'),
                         {'kind': 'attack-modifier', 'types': ['necrotic']})
        self.assertEqual(classify('The stone expels you and deals 50 bludgeoning damage to you.'),
                         {'kind': 'self-hazard', 'types': ['bludgeoning']})
        for text in (
            'The spell ends if the steed takes any damage.',
            'It has resistance to one damage type of your choice: acid, cold, fire, lightning, or thunder.',
            'You cannot create a sound loud enough to deal thunder damage or deafen a creature.',
            'Creatures crossing molten lava can still take damage from the heat.',
        ):
            with self.subTest(text=text):
                self.assertEqual(classify(text), {'kind': 'none'})

    def test_third_circle_manifest_is_complete_and_preserves_choice_context(self):
        index = json.loads((ROOT / 'catalog/srd51-spells.index.json').read_text(encoding='utf-8'))
        manifest = json.loads((ROOT / 'catalog/srd51-level-three-spell-damage.json').read_text(encoding='utf-8'))
        self.assertEqual(manifest['sourceSha256'], index['sourceSha256'])
        self.assertEqual(manifest['counts'], {'attack-modifier': 1, 'direct': 7, 'none': 33, 'self-hazard': 1})
        expected = {spell['id']: spell['page'] for spell in index['entries'] if spell['level'] == 3}
        self.assertEqual({key: record['page'] for key, record in manifest['entries'].items()}, expected)
        damage = {key.rsplit(':', 1)[1]: row['damage'] for key, row in manifest['entries'].items()}
        self.assertEqual({name: row['types'] for name, row in damage.items() if row['kind'] == 'direct'},
                         {'call-lightning': ['lightning'], 'fireball': ['fire'],
                          'glyph-of-warding': ['acid', 'cold', 'fire', 'lightning', 'thunder'],
                          'lightning-bolt': ['lightning'], 'spirit-guardians': ['necrotic', 'radiant'],
                          'vampiric-touch': ['necrotic'], 'wind-wall': ['bludgeoning']})
        self.assertEqual(damage['glyph-of-warding']['typeSelection'], 'chosen-runes')
        self.assertEqual(damage['spirit-guardians']['typeSelection'], 'caster-alignment')
        for name in ('conjure-animals', 'animate-dead', 'protection-from-energy', 'stinking-cloud'):
            self.assertEqual(damage[name], {'kind': 'none'})

    def test_fourth_circle_flat_damage_and_multi_type_conditions(self):
        shield = ('Whenever a creature within 5 feet of you hits you with a melee attack, the shield erupts '
                  'with flame. The attacker takes 2d8 fire damage from a warm shield, or 2d8 cold damage '
                  'from a cold shield.')
        self.assertEqual(classify(shield), {'kind': 'direct', 'types': ['cold', 'fire'],
                                            'trigger': 'melee-hit', 'typeSelection': 'shield-variant'})
        self.assertEqual(classify('The creature takes 20 radiant damage on a failed save, or half as much damage.'),
                         {'kind': 'direct', 'types': ['radiant']})
        self.assertEqual(classify('Takes 2d8 bludgeoning damage and 4d6 cold damage.'),
                         {'kind': 'direct', 'types': ['bludgeoning', 'cold']})
        door = ('You and any creature traveling with you each take 4d6 force damage, '
                'and the spell fails to teleport you.')
        self.assertEqual(classify(door),
                         {'kind': 'self-hazard', 'types': ['force'], 'trigger': 'occupied-destination'})
        self.assertEqual(classify('The target takes damage, it makes a new Wisdom saving throw.'),
                         {'kind': 'none'})

    def test_fourth_circle_manifest_distinguishes_direct_spells_and_protection(self):
        index = json.loads((ROOT / 'catalog/srd51-spells.index.json').read_text(encoding='utf-8'))
        manifest = json.loads((ROOT / 'catalog/srd51-level-four-spell-damage.json').read_text(encoding='utf-8'))
        self.assertEqual(manifest['sourceSha256'], index['sourceSha256'])
        self.assertEqual(manifest['counts'], {'direct': 9, 'none': 21, 'self-hazard': 1})
        expected = {spell['id']: spell['page'] for spell in index['entries'] if spell['level'] == 4}
        self.assertEqual({key: record['page'] for key, record in manifest['entries'].items()}, expected)
        damage = {key.rsplit(':', 1)[1]: row['damage'] for key, row in manifest['entries'].items()}
        self.assertEqual({name: row['types'] for name, row in damage.items() if row['kind'] == 'direct'},
                         {'black-tentacles': ['bludgeoning'], 'blight': ['necrotic'],
                          'control-water': ['bludgeoning'], 'faithful-hound': ['piercing'],
                          'fire-shield': ['cold', 'fire'], 'guardian-of-faith': ['radiant'],
                          'ice-storm': ['bludgeoning', 'cold'], 'phantasmal-killer': ['psychic'],
                          'wall-of-fire': ['fire']})
        self.assertEqual(damage['control-water']['typeSelection'], 'whirlpool-option')
        self.assertEqual(damage['fire-shield']['typeSelection'], 'shield-variant')
        for name in ('conjure-minor-elementals', 'conjure-woodland-beings', 'dominate-beast', 'stoneskin'):
            self.assertEqual(damage[name], {'kind': 'none'})

    def test_fifth_circle_hazard_and_object_attacks_do_not_impersonate_direct_damage(self):
        contact = 'On a failure, you take 6d6 psychic damage and are insane until you finish a long rest.'
        self.assertEqual(classify(contact),
                         {'kind': 'self-hazard', 'types': ['psychic'], 'trigger': 'failed-planar-contact'})
        objects = ('It makes a slam attack with an attack bonus and bludgeoning damage determined by its size. '
                   'The GM might rule that a specific object inflicts slashing or piercing damage based on its form.')
        self.assertEqual(classify(objects), {'kind': 'granted-attacks', 'types': ['bludgeoning'],
                                             'refereeOptions': ['piercing', 'slashing']})
        self.assertEqual(classify('When the target wakes up, it takes 3d6 psychic damage.'),
                         {'kind': 'direct', 'types': ['psychic'], 'trigger': 'target-wakes'})
        self.assertEqual(classify('If it takes any damage or is targeted by another spell, this spell ends.'),
                         {'kind': 'none'})

    def test_fifth_circle_manifest_keeps_competing_effects_and_protective_rules_apart(self):
        index = json.loads((ROOT / 'catalog/srd51-spells.index.json').read_text(encoding='utf-8'))
        manifest = json.loads((ROOT / 'catalog/srd51-level-five-spell-damage.json').read_text(encoding='utf-8'))
        self.assertEqual(manifest['sourceSha256'], index['sourceSha256'])
        self.assertEqual(manifest['counts'], {'direct': 7, 'granted-attacks': 1, 'none': 28, 'self-hazard': 1})
        expected = {spell['id']: spell['page'] for spell in index['entries'] if spell['level'] == 5}
        self.assertEqual({key: record['page'] for key, record in manifest['entries'].items()}, expected)
        damage = {key.rsplit(':', 1)[1]: row['damage'] for key,row in manifest['entries'].items()}
        self.assertEqual({name: row['types'] for name,row in damage.items() if row['kind'] == 'direct'},
                         {'arcane-hand': ['bludgeoning', 'force'], 'cloudkill': ['poison'],
                          'cone-of-cold': ['cold'], 'dream': ['psychic'],
                          'flame-strike': ['fire', 'radiant'], 'geas': ['psychic'],
                          'insect-plague': ['piercing']})
        self.assertEqual(damage['arcane-hand']['typeSelection'], 'hand-option')
        self.assertEqual(damage['geas']['trigger'], 'disobeys-instructions')
        for name in ('conjure-elemental', 'hallow', 'contagion', 'wall-of-force'):
            self.assertEqual(damage[name], {'kind': 'none'})

    def test_sixth_circle_distinguishes_selectable_damage_from_vulnerability_and_waking(self):
        ward = ('The creature takes 5d10 radiant or necrotic damage '
                '(your choice when you cast this spell).')
        self.assertEqual(classify(ward),
                         {'kind': 'direct', 'types': ['necrotic', 'radiant'],
                          'typeSelection': 'ward-damage-choice'})
        wall = ('The creature takes 10d6 cold damage. It is vulnerable to fire damage. '
                'At Higher Levels, the damage the wall deals when it appears increases by 2d6, '
                'and the damage from passing through the sheet of frigid air increases by 1d6.')
        self.assertEqual(classify(wall), {'kind': 'direct', 'types': ['cold']})
        waking = ('It wakes if it takes any damage or if another creature uses its action '
                  'to shake the sleeper awake.')
        self.assertEqual(classify(waking), {'kind': 'none'})

    def test_sixth_circle_manifest_covers_all_ids_and_preserves_distinct_wall_types(self):
        index = json.loads((ROOT / 'catalog/srd51-spells.index.json').read_text(encoding='utf-8'))
        manifest = json.loads((ROOT / 'catalog/srd51-level-six-spell-damage.json').read_text(encoding='utf-8'))
        self.assertEqual(manifest['sourceSha256'], index['sourceSha256'])
        self.assertEqual(manifest['counts'], {'direct': 10, 'none': 21})
        expected = {spell['id']: spell['page'] for spell in index['entries'] if spell['level'] == 6}
        self.assertEqual({key: record['page'] for key, record in manifest['entries'].items()}, expected)
        damage = {key.rsplit(':', 1)[1]: row['damage'] for key, row in manifest['entries'].items()}
        self.assertEqual({name: row['types'] for name, row in damage.items() if row['kind'] == 'direct'},
                         {'blade-barrier': ['slashing'], 'chain-lightning': ['lightning'],
                          'circle-of-death': ['necrotic'], 'disintegrate': ['force'],
                          'forbiddance': ['necrotic', 'radiant'], 'freezing-sphere': ['cold'],
                          'harm': ['necrotic'], 'sunbeam': ['radiant'], 'wall-of-ice': ['cold'],
                          'wall-of-thorns': ['piercing', 'slashing']})
        self.assertEqual(damage['wall-of-thorns']['typeSelection'], 'thorn-wall-contact')
        for name in ('conjure-fey', 'create-undead', 'eyebite', 'guards-and-wards', 'magic-jar'):
            self.assertEqual(damage[name], {'kind': 'none'})

    def test_higher_circle_external_damage_and_conditional_direct_damage(self):
        wall = ("A creature passes one layer at a time through all the wall's layers. "
                'The creature takes 10d6 lightning damage. This layer can be destroyed '
                'by dealing at least 60 force damage to it.')
        self.assertEqual(classify(wall), {'kind': 'direct', 'types': ['lightning'], 'typeSelection': 'wall-layers'})
        blast = 'A creature takes fire damage equal to the total accumulated damage on a failed save.'
        self.assertEqual(classify(blast), {'kind': 'direct', 'types': ['fire'], 'trigger': 'bead-detonates'})
        symbol = ('Death. Each target must make a Constitution saving throw, taking 10d10 necrotic damage. '
                  'A creature awakens if it takes damage or if someone uses an action to shake or slap it awake.')
        self.assertEqual(classify(symbol), {'kind': 'direct', 'types': ['necrotic'], 'typeSelection': 'chosen-symbol'})

    def test_higher_circle_manifests_track_all_ids_and_distinguish_hazards(self):
        index = json.loads((ROOT / 'catalog/srd51-spells.index.json').read_text(encoding='utf-8'))
        rays = ['acid', 'cold', 'fire', 'lightning', 'poison']
        scopes = {
            7: ('seven', {'arcane-sword': ['force'], 'delayed-blast-fireball': ['fire'],
                          'finger-of-death': ['necrotic'], 'fire-storm': ['fire'],
                          'prismatic-spray': rays, 'symbol': ['necrotic']},
                {'etherealness': ('force', 'occupied-return'), 'teleport': ('force', 'teleport-mishap')}),
            8: ('eight', {'earthquake': ['bludgeoning'], 'feeblemind': ['psychic'],
                          'incendiary-cloud': ['fire'], 'sunburst': ['radiant']}, {}),
            9: ('nine', {'meteor-swarm': ['bludgeoning', 'fire'], 'prismatic-wall': rays,
                         'storm-of-vengeance': ['acid', 'bludgeoning', 'cold', 'lightning', 'thunder'],
                         'weird': ['psychic']}, {'wish': ('necrotic', 'wish-stress')}),
        }
        options = {
            'prismatic-spray': 'random-rays',
            'prismatic-wall': 'wall-layers',
            'symbol': 'chosen-symbol',
        }
        for level, (word, direct, hazards) in scopes.items():
            with self.subTest(level=level):
                path = ROOT / f'catalog/srd51-level-{word}-spell-damage.json'
                manifest = json.loads(path.read_text(encoding='utf-8'))
                expected = {spell['id']: spell['page'] for spell in index['entries'] if spell['level'] == level}
                self.assertEqual(manifest['sourceSha256'], index['sourceSha256'])
                self.assertEqual({key: record['page'] for key, record in manifest['entries'].items()}, expected)
                damage = {key.rsplit(':', 1)[1]: row['damage'] for key, row in manifest['entries'].items()}
                self.assertEqual({name: row['types'] for name, row in damage.items() if row['kind'] == 'direct'},
                                 direct)
                self.assertEqual({name: (row['types'][0], row['trigger']) for name, row in damage.items()
                                  if row['kind'] == 'self-hazard'}, hazards)
                self.assertEqual({name: row['typeSelection'] for name, row in damage.items()
                                  if 'typeSelection' in row},
                                 {name: option for name, option in options.items() if name in damage})
                for name in set(damage) - set(direct) - set(hazards):
                    self.assertEqual(damage[name], {'kind': 'none'})
