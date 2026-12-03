// D&D 5e (2014) coin values expressed as whole copper pieces.
const SkazCoinWallet = (() => {
  const extraKinds = Object.freeze(['cp', 'sp', 'ep', 'pp']);
  const copperValue = Object.freeze({cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000});
  const maximum = 1000000000;

  function validateExtra(coins) {
    if (!coins || typeof coins !== 'object' || Array.isArray(coins) ||
        Object.keys(coins).length !== extraKinds.length || extraKinds.some(kind => !Object.hasOwn(coins, kind))) {
      throw new Error('Нужны остатки меди, серебра, электрума и платины');
    }
    const result = {};
    for (const kind of extraKinds) {
      const count = coins[kind];
      if (!Number.isSafeInteger(count) || count < 0 || count > maximum) {
        throw new Error('Остаток монет должен быть целым числом от 0 до ' + maximum);
      }
      result[kind] = count;
    }
    return result;
  }

  function extraChanged(before, after) {
    return extraKinds.some(kind => (before?.[kind] ?? 0) !== (after?.[kind] ?? 0));
  }

  function balance(gold, coins) {
    const counts = {gp: gold, cp: 0, sp: 0, ep: 0, pp: 0, ...coins};
    const present = Object.keys(copperValue).filter(kind => counts[kind] > 0);
    return {counts, present, totalCopper: present.reduce((sum, kind) => sum + counts[kind] * copperValue[kind], 0)};
  }

  return {extraKinds, maximum, validateExtra, extraChanged, balance};
})();

if (typeof module !== 'undefined') module.exports = SkazCoinWallet;
