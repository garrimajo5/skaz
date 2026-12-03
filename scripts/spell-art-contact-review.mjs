import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createArtLibrary} from '../server/art-library.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const base = fileURLToPath(new URL('../', import.meta.url));
const perPage = 30;
const comparisons = [
  'healing-word', 'cure-wounds', 'mass-healing-word', 'mass-cure-wounds',
  'ray-of-frost', 'fire-bolt', 'acid-splash', 'magic-missile',
  'shield', 'shield-of-faith', 'mage-armor', 'protection-from-energy',
  'hold-person', 'hold-monster', 'dominate-person', 'dominate-monster',
  'wall-of-fire', 'wall-of-ice', 'wall-of-thorns', 'prismatic-wall',
  'jump', 'expeditious-retreat', 'longstrider', 'water-walk',
  'darkvision', 'see-invisibility', 'detect-magic', 'true-seeing',
  'nondetection', 'invisibility', 'greater-invisibility',
  'faerie-fire', 'hunters-mark', 'find-steed', 'true-strike', 'sending',
];
const backgrounds = [
  ['polar', 'Полярис'], ['coal', 'Уголь'], ['atlas', 'Атлас'], ['gray', 'Серый круг'],
];
const escape = text => String(text).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const css = readFileSync(new URL('../client/style.css', import.meta.url), 'utf8');
const surfaces = Object.fromEntries(backgrounds.slice(0, 3).map(([theme]) => {
  const selector = theme === 'coal' ? ':root' : 'body\\[data-theme=' + theme + '\\]';
  const pattern = new RegExp(selector + '\\s*\\{[^}]*--raised:(#[0-9a-f]{6})', 'i');
  const match = css.match(pattern);
  if (!match) throw new Error('Review background missing for ' + theme);
  return [theme, match[1]];
}));

function samples(illustration) {
  const sizes = [32, 40];
  return '<figure data-art-id="' + escape(illustration.id) + '"><section class="samples">'
    + backgrounds.map(([theme, title]) => '<div class="sample ' + theme + '" aria-label="' + title + '">'
      + sizes.map(size => '<span class="frame"><img src="' + illustration.thumbnail + '" width="' + size
        + '" height="' + size + '" alt=""></span>').join('') + '</div>').join('')
    + '</section><figcaption>' + escape(illustration.name.ru) + '<small>' + escape(illustration.name.en)
    + '</small></figcaption></figure>';
}

function page(contents, linkTargets, heading) {
  return '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
    + '<title>Листы иллюстраций · СКАЗ</title><style>'
    + 'body{margin:18px;background:#141a20;color:#e1e9ed;font:15px system-ui}'
    + 'h1{font-size:22px;margin:12px 0}nav{display:flex;gap:7px;flex-wrap:wrap}'
    + 'a{color:inherit;border:1px solid #6b797e;border-radius:6px;min-height:44px;padding:0 10px;display:inline-grid;place-items:center}'
    + 'a[aria-current]{background:#285461;text-decoration-thickness:2px}'
    + 'main{display:grid;grid-template-columns:repeat(auto-fill,minmax(178px,1fr));gap:7px}'
    + 'figure{margin:0;padding:5px;min-width:0;background:#212a32;border-radius:6px}'
    + '.samples{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px}'
    + '.sample{display:flex;align-items:center;justify-content:center;gap:3px;min-height:42px;border-radius:3px}'
    + '.sample img{object-fit:contain;display:block}.frame{display:block}'
    + '.polar{background:' + surfaces.polar + '}.coal{background:' + surfaces.coal + '}.atlas{background:' + surfaces.atlas + '}'
    + '.gray{background:#374049}.gray .frame{border-radius:50%;overflow:hidden;background:#657078}.gray img{filter:grayscale(1)}'
    + 'figcaption{font-size:13px;margin:4px 2px 0}small{font-size:11px;display:block;color:#aab8c0}'
    + '</style><nav aria-label="Листы иллюстраций">' + linkTargets.join('') + '</nav><h1>' + escape(heading)
    + '</h1><p>На каждой подложке слева 32 px, справа 40 px. Подложки сверху Полярис и Уголь, снизу Атлас и серый круг.</p>'
    + '<main>' + contents.map(samples).join('') + '</main></html>';
}

export function createSpellArtReviewServer() {
  const load = url => JSON.parse(readFileSync(new URL(url, import.meta.url), 'utf8'));
  const library = createArtLibrary(load('../catalog/art-manifest.json'), {base});
  const illustrations = new Map(library.index().entries.map(entry => [entry.id, entry]));
  const names = new Map(bundledCatalog().bundle.entries
    .map(entry => [entry.id, entry.name]));
  const index = load('../catalog/srd51-spells.index.json').entries.map(({id, level}) => {
    const name = names.get(id);
    const thumbnail = illustrations.get(id)?.files.thumbnail.url;
    if (!name || !thumbnail) throw new Error('Need accepted spell art and name for ' + id);
    return {id, level, name, thumbnail};
  });
  const pilot = load('../docs/design/pilot-v1/candidates.json').entries.map(({id}) => {
    const name = names.get(id);
    const thumbnail = illustrations.get(id)?.files.thumbnail.url;
    if (!name || !thumbnail) throw new Error('Need accepted pilot art and name for ' + id);
    return {id, name, thumbnail};
  });
  const imageUrls = new Set([...index, ...pilot].map(entry => entry.thumbnail));
  const spellById = new Map(index.map(entry => [entry.id, entry]));
  const sheets = new Map();
  for (let level = 0; level <= 9; level++) {
    const items = index.filter(entry => entry.level === level);
    for (let offset = 0; offset < items.length; offset += perPage) {
      const part = Math.floor(offset / perPage) + 1;
      const title = level === 0 ? 'Заговоры' : level + ' круг';
      const key = level + '-' + part;
      sheets.set(key, {title, part, short: items.length > perPage ? level + ' · ' + part : String(level),
        entries: items.slice(offset, offset + perPage)});
    }
  }
  const comparisonEntries = comparisons.map(slug => {
    const entry = spellById.get('srd51:2014:spell:' + slug);
    if (!entry) throw new Error('Review comparison missing for ' + slug);
    return entry;
  });
  sheets.set('compare', {title: 'Сходные эффекты', short: 'Сравнить', part: 0, entries: comparisonEntries});
  sheets.set('pilot', {title: 'Принятые иллюстрации пилота', short: 'Пилот', part: 0, entries: pilot});

  return createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1:4337');
    if (request.method === 'GET' && url.pathname === '/') {
      const key = url.searchParams.get('sheet') ?? '0-1';
      const sheet = sheets.get(key);
      if (sheet) {
        const links = Array.from(sheets, ([param, item]) => '<a href="?sheet=' + param + '"'
          + (key === param ? ' aria-current="page"' : '') + '>' + item.short + '</a>');
        return response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'})
          .end(page(sheet.entries, links, sheet.title + (sheet.part ? ' · лист ' + sheet.part : '')));
      }
    }
    if (request.method === 'GET' && imageUrls.has(url.pathname)) {
      const image = library.read(url.pathname);
      if (image) return response.writeHead(200, {'Content-Type': 'image/png', ETag: image.etag}).end(image.bytes);
    }
    response.writeHead(404).end();
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createSpellArtReviewServer();
  server.listen(4337, '127.0.0.1', () => console.log('Листы иконок СКАЗ · http://127.0.0.1:4337'));
  process.once('SIGINT', () => { server.closeAllConnections(); server.close(); });
}
