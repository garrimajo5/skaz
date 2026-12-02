/** Keep a standalone import fixture free of references to its omitted records. */
export function withoutCatalogRecords(bundle, records) {
  const ids = new Set(records.map(entry => entry.id));
  const omitted = new Set(ids);
  let changed = true;
  while (changed) {
    changed = false;
    for (const entry of bundle.entries) {
      if (omitted.has(entry.id) || !entry.links.some(link => omitted.has(link))) continue;
      omitted.add(entry.id);
      changed = true;
    }
  }
  const baseline = {...bundle,entries:bundle.entries.filter(entry => !omitted.has(entry.id))};
  const dependents = [...omitted].filter(id => !ids.has(id));
  return {baseline,dependents};
}
