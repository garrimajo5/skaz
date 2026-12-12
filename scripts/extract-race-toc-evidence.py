"""Retain only selected publication headings and links, never rule bodies."""
import argparse
import hashlib
import json
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse

BOOKS = {
    'twbtw': ('151', 'The Wild Beyond the Witchlight', {'Fairy': 'fairy', 'Harengon': 'harengon'}),
    'ggtr': ('112', "Guildmasters' Guide to Ravnica", {'Centaur': 'centaur', 'Minotaur': 'minotaur'}),
    'pota': ('107', 'Princes of the Apocalypse', {'Appendix A: Genasi': 'genasi'}),
}

SETTING_BOOKS = {
    'ggtr': ('112', "Guildmasters' Guide to Ravnica", {
        'Human': 'human', 'Elf': 'elf', 'Centaur': 'centaur', 'Goblin': 'goblin',
        'Loxodon': 'loxodon', 'Minotaur': 'minotaur', 'Simic Hybrid': 'simic-hybrid',
        'Vedalken': 'vedalken',
    }),
    'moot': ('121', 'Mythic Odysseys of Theros', {
        'Human': 'human', 'Centaur': 'centaur', 'Leonin': 'leonin',
        'Minotaur': 'minotaur', 'Satyr': 'satyr', 'Triton': 'triton',
    }),
}
SETTING_BOUNDARIES = {
    'ggtr': ('Chapter 1: Character Creation', 'Classes by Guild', 'ClassesbyGuild'),
    'moot': ('Ch. 1: Character Creation', 'Subclass Options', 'SubclassOptions'),
}

class Toc(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.anchor = None
        self.h1 = None
        self.headings = []
        self.links = []
    def handle_starttag(self, tag, attrs):
        if tag == 'a':
            self.anchor = [dict(attrs).get('href', ''), '']
        if tag == 'h1':
            self.h1 = ''
    def handle_data(self, data):
        if self.anchor is not None:
            self.anchor[1] += data
        if self.h1 is not None:
            self.h1 += data
    def handle_endtag(self, tag):
        if tag == 'a' and self.anchor is not None:
            self.links.append((self.anchor[0], ' '.join(self.anchor[1].split())))
            self.anchor = None
        if tag == 'h1' and self.h1 is not None:
            self.headings.append(' '.join(self.h1.split()))
            self.h1 = None

def publication_url(href, book):
    url = urlparse(urljoin('https://www.dndbeyond.com', href))
    if url.scheme != 'https' or url.netloc != 'www.dndbeyond.com' or url.query or not any(
        url.path.startswith(prefix + book + '/') for prefix in ['/sources/', '/sources/dnd/', '/compendium/rules/']
    ):
        raise ValueError('Selected heading points outside its publication')
    return url


def one_link(links, label):
    matches = [href for href, text in links if text == label]
    if len(matches) != 1:
        raise ValueError('Missing or ambiguous selected heading')
    return matches[0]


def setting_scope(links, book, selected):
    chapter_label, next_label, next_anchor = SETTING_BOUNDARIES[book]
    chapter = publication_url(one_link(links, chapter_label), book)
    if chapter.fragment or not chapter.path.endswith('/character-creation'):
        raise ValueError('Unexpected character creation chapter')

    def boundary(label, fragment):
        matches = [i for i, (href, text) in enumerate(links)
                   if text == label and urlparse(urljoin(chapter.geturl(), href)) == chapter._replace(fragment=fragment)]
        if len(matches) != 1:
            raise ValueError('Missing or ambiguous race-section boundary')
        return matches[0]

    start, stop = boundary('Races', 'Races'), boundary(next_label, next_anchor)
    scope = links[start + 1:stop]
    if [text for _, text in scope] != list(selected):
        raise ValueError('Race-section headings differ from the checked edition')
    for href, text in scope:
        anchor = text.replace(' ', '')
        if publication_url(href, book) != chapter._replace(fragment=anchor):
            raise ValueError('Selected race points outside its chapter or anchor')
    repeats = []
    for href, name in links[stop:]:
        if name in selected:
            other = urlparse(urljoin(chapter.geturl(), href))
            if other.path.endswith('/friends-and-foes'):
                repeats.append({'heading': name, 'targetUrl': publication_url(href, book).geturl()})
    return scope, {
        'chapterUrl': chapter.geturl(), 'sectionUrl': chapter._replace(fragment='Races').geturl(),
        'sameNamesInFriendsAndFoes': repeats,
    }


def extract(raw, book, *, settings=False):
    source_id, title, selected = (SETTING_BOOKS if settings else BOOKS)[book]
    parser = Toc()
    parser.feed(raw.decode('utf-8'))
    parser.close()
    if title not in parser.headings:
        raise ValueError('Missing exact publication heading')
    links, metadata = setting_scope(parser.links, book, selected) if settings else (parser.links, {})
    records = []
    for label, name in selected.items():
        url = publication_url(one_link(links, label), book)
        records.append({'name': name, 'heading': label, 'targetUrl': url.geturl()})
    return {'sourceId': source_id, 'book': book, 'title': title,
        'url': 'https://www.dndbeyond.com/sources/dnd/'+book,
        'htmlSha256': hashlib.sha256(raw).hexdigest(), **metadata, 'records': records}

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--directory', required=True)
    parser.add_argument('--output', required=True)
    parser.add_argument('--ravnica-theros', action='store_true')
    args = parser.parse_args()
    books = SETTING_BOOKS if args.ravnica_theros else BOOKS
    access = ('The character creation chapters require publisher access.' if args.ravnica_theros
              else 'Witchlight chapter links redirect to the marketplace; full text was not read.')
    result = {'schemaVersion': 1, 'checkedOn': '2026-12-13' if args.ravnica_theros else '2026-11-20',
        'status': 'selected-publication-headings-not-full-rules',
        'sources': [extract((Path(args.directory)/(book+'.html')).read_bytes(), book,
                            settings=args.ravnica_theros) for book in books],
        'limitations': ['Contents headings establish publication attribution only.',
            access,
            'An absent heading is unresolved evidence, not proof a book lacks the race.']}
    Path(args.output).write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    print(json.dumps({'sources': len(result['sources']), 'headings': sum(len(s['records']) for s in result['sources'])}))
