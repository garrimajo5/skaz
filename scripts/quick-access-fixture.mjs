import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createApp} from '../server/app.mjs';
import {openStore} from '../server/store.mjs';

const spellNames = [
  'acid-splash', 'detect-magic', 'healing-word', 'cure-wounds',
  'magic-missile', 'shield', 'invisibility', 'hold-person',
  'misty-step', 'fireball', 'counterspell',
];

export function createQuickAccessFixture({lastSlot = false, emptyThirdCircle = false, emptySlots = false, wizardBook = false, wizardCounters = [], loseCastResponse = false,coinWalletWrites = false,campaignPeople = false, classAdvancement = false, chargedItem = false, healingPotions = true, extraItems = [], extraSpells = [], secondBook = null, quests = [], session = null, journalProposal = false} = {}) {
  const store = openStore(':memory:',{coinWalletWrites,campaignPeople,classAdvancement});
  const initial = store.read();
  store.createCampaign({
    mutationId: randomUUID(),
    expectedRevision: initial.revision,
    state: {
      ...initial.state,
      profile: {...initial.state.profile, name: 'Мирен Таль', campaign: 'Старая пристань'},
      hp: 18,
      maxHp: 22,
      slots: emptySlots ? {1:0,2:0,3:0} : {1: lastSlot ? 1 : 3, 2: 3, 3: emptyThirdCircle ? 0 : 2},
    },
  });
  store.catalog.installBundled({version: store.catalog.previewBundled().version});
  const command = fields => {
    const {revision, context} = store.read();
    return {mutationId: randomUUID(), expectedRevision: revision, characterId: context.characterId, ...fields};
  };
  if (session) store.startSession({mutationId: randomUUID(), expectedRevision: store.read().revision, session});
  if (journalProposal) {
    store.createProposal(command({
      ...store.read().context,proposalId:randomUUID(),
      source:{kind:'manual-text',speaker:'Смотритель',text:'У западных ворот нашли следы',offsetMs:120000},
      suggestion:{kind:'journal',title:'Следы',text:'Проверить ворота'},
    }));
  }
  for (const quest of quests) {
    const {revision,context}=store.read();
    store.saveQuest({
      mutationId:randomUUID(), expectedRevision:revision, campaignId:context.campaignId,
      questId:randomUUID(), operation:'create', quest,
    });
  }
  if (wizardBook) store.saveCharacterSheet(command({
    sheet:{ruleset:'5e-2014',ancestry:'',className:'Волшебник',subclass:'',level:9,counters:wizardCounters,spellLearning:'spellbook'},
  }));
  for (const name of [...spellNames,...(wizardBook?['light','fly']:[]),...extraSpells]) {
    store.setSpell(command({catalogId: 'srd51:2014:spell:' + name, status: 'prepared'}));
  }
  if (healingPotions) store.addInventory(command({catalogId: 'srd51:2014:item:potion-of-healing', quantity: 2}));
  if (chargedItem) store.addInventory(command({catalogId: 'srd51:2014:item:wand-of-secrets', quantity: 1}));

  for(const catalogId of extraItems)store.addInventory(command({catalogId,quantity:1}));
  if(secondBook){
    const {context}=store.read();
    store.createCharacter(command({campaignId:context.campaignId,characterId:randomUUID(),
      template:'bard5-demo',profile:{name:secondBook.name,tagline:'Вымышленный герой'}}));
    for(const name of secondBook.spells){
      store.setSpell(command({catalogId:'srd51:2014:spell:'+name,status:'prepared'}));
    }
    store.selectContext({mutationId:randomUUID(),expectedRevision:store.read().revision,context});
  }
  const server = createApp(store,{classAdvancement});
  if (loseCastResponse) {
    let pending = true;
    server.prependListener('request', (request, response) => {
      if (!pending || request.method !== 'POST' || request.url !== '/api/resources/change') return;
      const finish = response.end;
      response.end = function (chunk, ...args) {
        if (this.statusCode === 200 && pending && typeof chunk === 'string') {
          const resource = JSON.parse(chunk).resourceReceipt?.resource;
          if (resource?.kind === 'cast' && resource.operation === 'cast') {
            pending = false;
            return finish.call(this, '{', ...args);
          }
        }
        return finish.call(this, chunk, ...args);
      };
    });
  }

  const stop = () => new Promise((resolve, reject) => {
    server.close(error => {
      store.close();
      if (error) reject(error);
      else resolve();
    });
    server.closeAllConnections();
  });
  return {server, stop};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--lose-cast-response')) {
    throw new Error('Usage: node scripts/quick-access-fixture.mjs [--lose-cast-response]');
  }
  const fixture = createQuickAccessFixture({loseCastResponse: args.length === 1});
  fixture.server.listen(4337, '127.0.0.1', () => {
    console.log('Synthetic Quick Access QA: http://127.0.0.1:4337/#play');
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => fixture.stop());
  }
}
