import {createHash} from 'node:crypto';

export function readPinnedCatalogJson(name, expectedHash, read) {
  const path = new URL('../catalog/' + name + '.json', import.meta.url);
  const raw = read(path, 'utf8').replaceAll('\r\n', '\n');
  if (createHash('sha256').update(raw).digest('hex') !== expectedHash) {
    throw Error('Unreviewed source: ' + name);
  }
  return JSON.parse(raw);
}
