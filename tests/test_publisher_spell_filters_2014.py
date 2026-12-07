import runpy
import tempfile
import unittest
from pathlib import Path

AUDIT = runpy.run_path(
    str(Path(__file__).resolve().parents[1] / "scripts/audit-publisher-spell-filters-2014.py")
)
CARD = '<a href="/spells/24-current-card" class="link">More than a name</a>'
EMPTY = '<li class="alert no-results"></li>'


def sample(listing, source=1, title="Example Book", pagination=""):
    return (
        '<select id="filter-source">'
        f'<option value="{source}" id="filter-source-example-book" selected="selected">{title}</option>'
        f'</select>{pagination}'
        '<ul class="listing listing-rpgspell rpgspell-listing">'
        f'{listing}</ul><div class="listing-footer">{CARD}</div>'
    )


class PublisherSpellFiltersTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def capture(self, text, page=1):
        (self.folder / f"1-{page}.html").write_text(text, encoding="utf-8")

    def test_explicit_empty_is_a_valid_filtered_result(self):
        self.capture(sample(EMPTY))
        record, cards = AUDIT["read_book"](self.folder, 1)
        self.assertEqual(record["rows"], 0)
        self.assertEqual(record["selectedTitle"], "Example Book")
        self.assertEqual(cards, {})

    def test_empty_pagination_mismatch_and_reset_are_not_accepted(self):
        for text, error in [
            (sample(""), "Inconsistent spell listing"),
            (sample(CARD + EMPTY), "Inconsistent spell listing"),
            (sample(CARD, source=2), "Unexpected selected source"),
            (sample(CARD, pagination='<a href="/spells?filter-source=2&amp;page=2" rel="next">Next</a>'),
             "Pagination"),
        ]:
            with self.subTest(error=error), self.assertRaisesRegex(ValueError, error):
                self.capture(text)
                AUDIT["read_book"](self.folder, 1)

    def test_multiple_pages_preserve_label_and_report_duplicate_ids(self):
        next_url = '<a href="/spells?filter-source=1&amp;page=2" rel="next">Next</a>'
        state = '<span class="b-pagination-item s-active active">{}</span>'
        self.capture(sample(CARD, pagination=state.format(1) + next_url))
        self.capture(sample(CARD, pagination=state.format(2)), 2)
        with self.assertRaisesRegex(ValueError, "Repeated publisher ID"):
            AUDIT["read_book"](self.folder, 1)
        self.capture(sample(CARD.replace("/24-", "/25-"), title="Another Book", pagination=state.format(2)), 2)
        with self.assertRaisesRegex(ValueError, "Source label changed"):
            AUDIT["read_book"](self.folder, 1)
        self.capture(sample(CARD.replace("/24-", "/25-"), pagination=state.format(2)), 2)
        record, cards = AUDIT["read_book"](self.folder, 1)
        self.assertEqual(set(cards), {"24", "25"})
        self.assertEqual([page["number"] for page in record["pages"]], [1, 2])

    def test_exact_identity_beats_repeated_titles_and_keeps_generic_variant_separate(self):
        known = "dndsu:spells:1"
        not_listed = "dndsu:spells:2"
        build_url = lambda number: AUDIT["ORIGIN"] + f"/spells/{number}-same-name"
        receipts = {
            AUDIT["PINNED"]: {"records": [
                {"pageId": known, "fields": {"level": 1}, "sourceIds": ["102"]},
                {"pageId": not_listed, "fields": {"level": 6}, "sourceIds": ["116"]},
            ]},
            AUDIT["PHB"]: {
                "matchedObservationCards": {known: build_url(24)},
                "additionalDigitalRows": [{
                    "genericCard": {"cardUrl": build_url(26)},
                    "namedCard": {"cardUrl": build_url(24)},
                    "namedObservationId": known,
                    "rulesIdentityEstablished": False,
                }],
            },
            AUDIT["GAPS"]: {"missing": []},
            AUDIT["XGE"]: {"records": []},
        }
        report = AUDIT["reconcile"]([(1, {"24": "Same name", "25": "Same name"}),
                                     (2, {"24": "Same name", "26": "Generic"})], receipts)
        self.assertEqual(report["uniquePublisherCards"], 3)
        self.assertEqual(report["exactPublisherCards"], 1)
        self.assertEqual(report["exactPinnedObservations"], 1)
        self.assertEqual(report["exactPinnedObservationsThroughFifth"], 1)
        self.assertEqual(report["unresolvedPublisherCards"][0]["publisherId"], "25")
        self.assertEqual(report["pinnedWithoutExactListing"][0]["observationId"], not_listed)
        self.assertFalse(report["pairedGenericPublisherCards"][0]["rulesIdentityEstablished"])


if __name__ == "__main__":
    unittest.main()
