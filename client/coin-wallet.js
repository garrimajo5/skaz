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

  function requireImportEnabled(coins, enabled) {
    if (coins === undefined) return;
    const balances = validateExtra(coins);
    if (extraChanged(undefined, balances) && !enabled) {
      throw new Error('Импорт остатков по номиналам будет доступен после включения редактора кошелька');
    }
    return balances;
  }

  function balance(gold, coins) {
    const counts = {gp: gold, cp: 0, sp: 0, ep: 0, pp: 0, ...coins};
    const present = Object.keys(copperValue).filter(kind => counts[kind] > 0);
    return {counts, present, totalCopper: present.reduce((sum, kind) => sum + counts[kind] * copperValue[kind], 0)};
  }

  const denominations = Object.keys(copperValue);
  const descending = [...denominations].reverse();

  function operation(gold, coins, {coin, kind, amount}) {
    if (!Object.hasOwn(copperValue, coin) || !['receive', 'spend'].includes(kind)) {
      throw new Error('Выбери валюту и операцию');
    }
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > maximum) {
      throw new Error('Количество монет: целое число от 1 до ' + maximum);
    }

    if (!Number.isSafeInteger(gold) || gold < 0 || gold > maximum) {
      throw new Error('В кошельке неверный остаток золота');
    }
    const {counts, totalCopper: before} = balance(gold, coins === undefined ? undefined : validateExtra(coins));
    const value = amount * copperValue[coin];
    let changeCopper = 0;
    if (kind === 'receive') {
      counts[coin] += amount;
    } else {
      if (value > before) throw new Error('В кошельке недостаточно монет');
      const direct = Math.min(amount, counts[coin]);
      counts[coin] -= direct;
      let remaining = (amount - direct) * copperValue[coin];
      for (const other of descending) {
        const used = Math.min(counts[other], Math.floor(remaining / copperValue[other]));
        counts[other] -= used;
        remaining -= used * copperValue[other];
      }
      if (remaining > 0) {
        const broken = denominations.find(other => counts[other] > 0 && copperValue[other] > remaining);
        counts[broken]--;
        changeCopper = copperValue[broken] - remaining;
        let change = changeCopper;
        for (const other of descending) {
          const returned = Math.min(maximum - counts[other], Math.floor(change / copperValue[other]));
          counts[other] += returned;
          change -= returned * copperValue[other];
        }
        if (change) throw new Error('Для сдачи превышен допустимый остаток монет');
      }
    }
    if (counts[coin] > maximum) throw new Error('Остаток монет не может быть больше ' + maximum);

    return {counts, totalCopper: before + (kind === 'receive' ? value : -value), changeCopper};
  }

  return {extraKinds, maximum, validateExtra, extraChanged, requireImportEnabled, balance, operation};
})();

if (typeof module !== 'undefined') module.exports = SkazCoinWallet;
