import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { createApp } from './app.mjs';
import {startupOptions} from './startup.mjs';
const filename = path.resolve(process.env.SKAZ_DB || fileURLToPath(new URL('../data/skaz.sqlite', import.meta.url)));
const config=startupOptions({database:filename,port:process.env.PORT??'4173',origin:process.env.SKAZ_PUBLIC_ORIGIN,mode:process.env.SKAZ_AUTH_MODE??'shared',classAdvancement:process.env.SKAZ_CLASS_ADVANCEMENT??'0',personalArt:process.env.SKAZ_PERSONAL_ART??'0',profileEditors:process.env.SKAZ_PROFILE_EDITORS??'1',profileWriteFormat:process.env.SKAZ_PROFILE_WRITE_FORMAT??'15',campaignPeople:process.env.SKAZ_CAMPAIGN_PEOPLE??'0',featWrites:process.env.SKAZ_ADVANCEMENT_FEATS??'0',featCounterWrites:process.env.SKAZ_FEAT_COUNTER_WRITES??'0',fadeAwayCounterWrites:process.env.SKAZ_FADE_AWAY_COUNTER_WRITES??'0',woodElfCounterWrites:process.env.SKAZ_WOOD_ELF_COUNTER_WRITES??'0',telepathicCounterWrites:process.env.SKAZ_TELEPATHIC_COUNTER_WRITES??'0',chromaticDragonCounterWrites:process.env.SKAZ_CHROMATIC_DRAGON_COUNTER_WRITES??'0',secondChanceCounterWrites:process.env.SKAZ_SECOND_CHANCE_COUNTER_WRITES??'0',dragonGiftCounterWrites:process.env.SKAZ_DRAGON_GIFT_COUNTER_WRITES??'0',ancestryMagicCounterWrites:process.env.SKAZ_ANCESTRY_MAGIC_COUNTER_WRITES??'0',planarFeatCounterWrites:process.env.SKAZ_PLANAR_FEAT_COUNTER_WRITES??'0',solamniaCounterWrites:process.env.SKAZ_SOLAMNIA_COUNTER_WRITES??'0',bigbyCounterWrites:process.env.SKAZ_BIGBY_COUNTER_WRITES??'0',planarUtilityCounterWrites:process.env.SKAZ_PLANAR_UTILITY_COUNTER_WRITES??'0',multiclassAdvancement:process.env.SKAZ_MULTICLASS_ADVANCEMENT??'0'});
const port=config.port, profileWriteFormat=config.profileWriteFormat??15;
const store = openStore(filename,{classAdvancement:!!config.classAdvancement,profileWriteFormat,campaignPeople:!!config.campaignPeople,coinWalletWrites:profileWriteFormat===15,featWrites:!!config.featWrites,featCounterWrites:!!config.featCounterWrites,fadeAwayCounterWrites:!!config.fadeAwayCounterWrites,woodElfCounterWrites:!!config.woodElfCounterWrites,telepathicCounterWrites:!!config.telepathicCounterWrites,chromaticDragonCounterWrites:!!config.chromaticDragonCounterWrites,secondChanceCounterWrites:!!config.secondChanceCounterWrites,dragonGiftCounterWrites:!!config.dragonGiftCounterWrites,ancestryMagicCounterWrites:!!config.ancestryMagicCounterWrites,planarFeatCounterWrites:!!config.planarFeatCounterWrites,solamniaCounterWrites:!!config.solamniaCounterWrites,bigbyCounterWrites:!!config.bigbyCounterWrites,planarUtilityCounterWrites:!!config.planarUtilityCounterWrites,
 multiclassRead:!!config.multiclassRead,multiclassWrites:!!config.multiclassWrites});
const server = createApp(store, { publicOrigin: config.publicOrigin, profileEditors:config.profileEditors??true, classAdvancement:!!config.classAdvancement, ...(config.mode==='individual'?{sessions:store.authentication(),individualWrites:true,...(config.personalArt?{personalArt:(userId,options)=>store.forUser(userId,'personal-art-view',{...options,personalArt:true}).personalArt}:{})}:{}) });
server.listen(port, '127.0.0.1', () => {
  console.log(`СКАЗ: http://127.0.0.1:${port}`);
  console.log(`База данных: ${filename}`);
  console.log(`Режим входа: ${config.mode}`);
});
server.on('error', error => { console.error(error.message); store.close(); process.exitCode = 1; });
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => { store.close(); process.exit(0); }));
