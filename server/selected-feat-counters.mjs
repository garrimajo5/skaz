// Reserve a distinct, readable name when a previously hidden feat counter returns.
export function uniqueFeatCounterName(label,names) {
  let name=label;
  for(let suffix=2;names.has(name.toLocaleLowerCase('ru'));suffix++){
    const ending=' · '+suffix;
    name=label.slice(0,80-ending.length).trimEnd()+ending;
  }
  names.add(name.toLocaleLowerCase('ru'));
  return name;
}
