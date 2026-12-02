"""Shared source boundaries for the two SRD 5.1 magic-item audits."""
from pathlib import Path
import runpy

common = runpy.run_path(str(Path(__file__).with_name('audit-srd-spell-cards.py')))
ROOT, SHA256, normalize = common['ROOT'], common['SHA256'], common['normalize']
RARITY = r'very rare|uncommon|common|rare|legendary|rarity varies'
MAGIC_ITEM_PAGES = (205, 252)
