import { readCharacterSheet } from './character-sheet.mjs';

const tableNames=[
 'multiclass_classes','multiclass_subclasses','multiclass_origin','multiclass_events',
 'multiclass_feats','multiclass_slot_bindings','multiclass_spell_sources',
];

export function hasMulticlassEventSchema(db) {
 return !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='multiclass_event_reviews'").get();
}

export function hasMulticlassSpellAgreementSchema(db) {
 return !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='multiclass_spell_agreements'").get();
}

export function hasMulticlassSpecialtySchema(db) {
 return !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='multiclass_subclass_steps'").get();
}

export function hasArcaneRecoverySchema(db) {
 return !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='multiclass_arcane_recoveries'").get();
}

export function hasNaturalRecoverySchema(db) {
 return !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='multiclass_natural_recoveries'").get();
}

export function hasMulticlassSchema(db) {
 const exists=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?");
 return tableNames.every(table=>exists.get(table));
}

export function setupMulticlassProfiles(db) {
 db.exec('BEGIN IMMEDIATE');
 try {
 db.exec(`
   CREATE TABLE IF NOT EXISTS multiclass_classes (
     character_id TEXT NOT NULL REFERENCES characters(id), class_key TEXT NOT NULL,
     class_id TEXT, manual_name TEXT, class_level INTEGER CHECK(class_level IS NULL OR class_level>0),
     confirmed INTEGER NOT NULL CHECK(confirmed IN (0,1)),
     PRIMARY KEY(character_id,class_key),
     CHECK((class_id IS NULL) != (manual_name IS NULL))
   ) STRICT;
   CREATE UNIQUE INDEX IF NOT EXISTS multiclass_one_confirmed_class ON multiclass_classes(character_id,class_id)
     WHERE confirmed=1 AND class_id IS NOT NULL;
   CREATE TABLE IF NOT EXISTS multiclass_subclasses (
     character_id TEXT NOT NULL, class_key TEXT NOT NULL, subclass_id TEXT NOT NULL,
     origin TEXT NOT NULL CHECK(origin='confirmed'),
     PRIMARY KEY(character_id,class_key),
     FOREIGN KEY(character_id,class_key) REFERENCES multiclass_classes(character_id,class_key)
   ) STRICT;
   CREATE TABLE IF NOT EXISTS multiclass_origin (
     character_id TEXT PRIMARY KEY NOT NULL REFERENCES characters(id), first_class_key TEXT,
     FOREIGN KEY(character_id,first_class_key) REFERENCES multiclass_classes(character_id,class_key)
   ) STRICT;
   CREATE TABLE IF NOT EXISTS multiclass_events (
     character_id TEXT NOT NULL, event_key TEXT NOT NULL, class_key TEXT NOT NULL,
     class_before INTEGER NOT NULL, class_after INTEGER NOT NULL,
     hero_before INTEGER NOT NULL, hero_after INTEGER NOT NULL,
     PRIMARY KEY(character_id,event_key),
     UNIQUE(character_id,hero_after),
     UNIQUE(character_id,class_key,class_after),
     FOREIGN KEY(character_id,class_key) REFERENCES multiclass_classes(character_id,class_key),
     CHECK(class_before>=0 AND class_after=class_before+1),
     CHECK(hero_before>=1 AND hero_after=hero_before+1)
   ) STRICT;
   CREATE TABLE IF NOT EXISTS multiclass_subclass_steps (
     character_id TEXT NOT NULL, class_key TEXT NOT NULL, event_key TEXT NOT NULL,
     PRIMARY KEY(character_id,class_key),
     FOREIGN KEY(character_id,class_key) REFERENCES multiclass_subclasses(character_id,class_key) ON DELETE CASCADE,
     FOREIGN KEY(character_id,event_key) REFERENCES multiclass_events(character_id,event_key)
   ) STRICT;
   CREATE TABLE IF NOT EXISTS multiclass_event_reviews (
     character_id TEXT NOT NULL, event_key TEXT NOT NULL,
     review_json TEXT NOT NULL CHECK(json_valid(review_json)),
     PRIMARY KEY(character_id,event_key),
     FOREIGN KEY(character_id,event_key) REFERENCES multiclass_events(character_id,event_key)
   ) STRICT;
   CREATE TABLE IF NOT EXISTS multiclass_feats (
     character_id TEXT NOT NULL, event_key TEXT NOT NULL, origin_json TEXT NOT NULL CHECK(json_valid(origin_json)),
     PRIMARY KEY(character_id,event_key),
     FOREIGN KEY(character_id,event_key) REFERENCES multiclass_events(character_id,event_key)
   ) STRICT;
   CREATE TABLE IF NOT EXISTS multiclass_slot_bindings (
     character_id TEXT NOT NULL REFERENCES characters(id), pool TEXT NOT NULL CHECK(pool IN ('shared','pact')),
     circle INTEGER NOT NULL CHECK(circle>=1 AND circle<=CASE WHEN pool='pact' THEN 5 ELSE 9 END),
     counter_id TEXT NOT NULL,
     PRIMARY KEY(character_id,pool,circle), UNIQUE(character_id,counter_id)
   ) STRICT;
   CREATE TABLE IF NOT EXISTS multiclass_spell_sources (
     character_id TEXT NOT NULL, catalog_id TEXT NOT NULL, source_key TEXT NOT NULL,
     class_key TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('known','prepared','always-prepared','book')),
     PRIMARY KEY(character_id,catalog_id,source_key),
     FOREIGN KEY(character_id,class_key) REFERENCES multiclass_classes(character_id,class_key)
   ) STRICT;
   CREATE TABLE IF NOT EXISTS multiclass_spell_agreements (
     character_id TEXT NOT NULL, catalog_id TEXT NOT NULL, source_key TEXT NOT NULL,
     agreement_json TEXT NOT NULL CHECK(json_valid(agreement_json)),
     PRIMARY KEY(character_id,catalog_id,source_key),
     FOREIGN KEY(character_id,catalog_id,source_key)
       REFERENCES multiclass_spell_sources(character_id,catalog_id,source_key) ON DELETE CASCADE
   ) STRICT;
   CREATE TABLE IF NOT EXISTS multiclass_natural_recoveries (
     character_id TEXT NOT NULL, mutation_id TEXT NOT NULL, class_key TEXT NOT NULL,
     record_json TEXT NOT NULL CHECK(json_valid(record_json)),
     PRIMARY KEY(character_id,mutation_id),
     FOREIGN KEY(character_id,class_key) REFERENCES multiclass_classes(character_id,class_key)
   ) STRICT;
   CREATE TABLE IF NOT EXISTS multiclass_arcane_recoveries (
     character_id TEXT NOT NULL, mutation_id TEXT NOT NULL, class_key TEXT NOT NULL,
     game_day INTEGER NOT NULL CHECK(game_day BETWEEN 1 AND 1000000),
     use_ordinal INTEGER NOT NULL CHECK(use_ordinal BETWEEN 1 AND 1000),
     record_json TEXT NOT NULL CHECK(json_valid(record_json)),
     PRIMARY KEY(character_id,mutation_id), UNIQUE(character_id,class_key,game_day,use_ordinal),
     FOREIGN KEY(character_id,class_key) REFERENCES multiclass_classes(character_id,class_key)
   ) STRICT;
 `);
  db.exec('COMMIT');
 } catch (error) {
  db.exec('ROLLBACK');
  throw error;
 }
}

export function hasMulticlassProfile(db,characterId) {
 const anchors=['multiclass_classes','multiclass_origin','multiclass_slot_bindings'];
 const exists=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?");
 return anchors.some(table=>exists.get(table)&&db.prepare('SELECT 1 FROM '+table+' WHERE character_id=? LIMIT 1').get(characterId));
}

export function readMulticlassGraph(db,characterId) {
 const all=sql=>db.prepare(sql).all(characterId).map(row=>({...row}));
 const specialtySteps=hasMulticlassSpecialtySchema(db)?
  new Map(all('SELECT class_key AS classKey,event_key AS eventKey FROM multiclass_subclass_steps WHERE character_id=?')
   .map(row=>[row.classKey,row.eventKey])):new Map();
 const subclasses=all('SELECT class_key AS classKey,subclass_id AS subclassId,origin FROM multiclass_subclasses WHERE character_id=? ORDER BY class_key')
  .map(row=>specialtySteps.has(row.classKey)?{...row,eventKey:specialtySteps.get(row.classKey)}:row);
 const slotBindings=all('SELECT pool,circle,counter_id AS counterId FROM multiclass_slot_bindings WHERE character_id=? ORDER BY pool,circle');
 const [origin]=all('SELECT first_class_key AS classKey FROM multiclass_origin WHERE character_id=?');
 const spellAgreements=hasMulticlassSpellAgreementSchema(db)?
  all('SELECT catalog_id AS catalogId,source_key AS sourceKey,agreement_json AS agreement FROM multiclass_spell_agreements WHERE character_id=? ORDER BY catalog_id,source_key')
   .map(row=>({...row,agreement:JSON.parse(row.agreement)})):[];
 const eventReviews=hasMulticlassEventSchema(db)?
  all('SELECT event_key AS eventKey,review_json AS review FROM multiclass_event_reviews WHERE character_id=? ORDER BY event_key')
   .map(({eventKey,review})=>({eventKey,review:JSON.parse(review)})):[];
 const arcaneRecoveries=hasArcaneRecoverySchema(db)?
  all('SELECT record_json AS record FROM multiclass_arcane_recoveries WHERE character_id=? ORDER BY game_day,use_ordinal')
   .map(row=>JSON.parse(row.record)):[];
 const naturalRecoveries=hasNaturalRecoverySchema(db)?
  all('SELECT record_json AS record FROM multiclass_natural_recoveries WHERE character_id=? ORDER BY mutation_id')
   .map(row=>JSON.parse(row.record)):[];
 return {
  ...(arcaneRecoveries.length?{arcaneRecoveries}:{}),
  ...(naturalRecoveries.length?{naturalRecoveries}:{}),
  ...(subclasses.length?{subclasses}:{}),
  ...(slotBindings.length?{slotBindings}:{}),
  ...(eventReviews.length?{eventReviews}:{}),
  ...(spellAgreements.length?{spellAgreements}:{}),
  classes:all(`SELECT class_key AS key, class_id AS classId, manual_name AS manualName,
   class_level AS level, confirmed FROM multiclass_classes WHERE character_id=? ORDER BY class_key`),
  firstClassKey:origin?.classKey??null,
  events:all(`SELECT event_key AS key,class_key AS classKey,class_before AS classBefore,class_after AS classAfter,
   hero_before AS heroBefore,hero_after AS heroAfter FROM multiclass_events WHERE character_id=? ORDER BY event_key`),
  feats:all(`SELECT event_key AS eventKey,origin_json AS origin
   FROM multiclass_feats WHERE character_id=? ORDER BY event_key`).map(row=>({...row,origin:JSON.parse(row.origin)})),
  spells:all(`SELECT catalog_id AS catalogId,source_key AS sourceKey,class_key AS classKey,state
   FROM multiclass_spell_sources WHERE character_id=? ORDER BY catalog_id,source_key`),
 };
}

export function validateSlotBindings(rows,sheet) {
 const counters=new Set(sheet?.counters.map(counter=>counter.id)??[]);
 const pools=new Set(),ids=new Set();
 for(const {pool,circle,counterId} of rows){
  if(!['shared','pact'].includes(pool)||!Number.isSafeInteger(circle)||circle<1||
   circle>(pool==='pact'?5:9)||!counters.has(counterId))throw new Error('Invalid slot binding for imported character');
  const key=pool+':'+circle;
  if(pools.has(key))throw new Error('Duplicate slot binding in class graph');
  if(ids.has(counterId))throw new Error('Duplicate slot counter in class graph');
  pools.add(key);
  ids.add(counterId);
 }
}

// Call only inside the transaction that owns authorization and the mutation receipt.
export function writeMulticlassGraph(db,characterId,graph) {
 validateSlotBindings(graph.slotBindings??[],readCharacterSheet(db,characterId));
 const slots=db.prepare('INSERT INTO multiclass_slot_bindings VALUES (?,?,?,?)');
 for(const {pool,circle,counterId} of graph.slotBindings??[])slots.run(characterId,pool,circle,counterId);
 const classes=db.prepare('INSERT INTO multiclass_classes VALUES (?,?,?,?,?,?)');
 const events=db.prepare('INSERT INTO multiclass_events VALUES (?,?,?,?,?,?,?)');
 const feats=db.prepare('INSERT INTO multiclass_feats VALUES (?,?,?)');
 const spells=db.prepare('INSERT INTO multiclass_spell_sources VALUES (?,?,?,?,?)');
 for(const row of graph.classes){
  classes.run(characterId,row.key,row.classId,row.manualName,row.level,row.confirmed);
 }
 const subclasses=db.prepare('INSERT INTO multiclass_subclasses VALUES (?,?,?,?)');
 for(const row of graph.subclasses??[])subclasses.run(characterId,row.classKey,row.subclassId,row.origin);
 db.prepare('INSERT INTO multiclass_origin VALUES (?,?)').run(characterId,graph.firstClassKey);
 for(const row of graph.events){
  events.run(characterId,row.key,row.classKey,row.classBefore,row.classAfter,row.heroBefore,row.heroAfter);
 }
 for(const row of graph.subclasses??[])if(row.eventKey)writeSpecialtyStep(db,characterId,row);
 for(const row of graph.feats)feats.run(characterId,row.eventKey,JSON.stringify(row.origin));
 if(graph.eventReviews?.length) {
  const review=db.prepare('INSERT INTO multiclass_event_reviews VALUES (?,?,?)');
  for(const row of graph.eventReviews)review.run(characterId,row.eventKey,JSON.stringify(row.review));
 }
 for(const row of graph.spells)spells.run(characterId,row.catalogId,row.sourceKey,row.classKey,row.state);
 for(const row of graph.spellAgreements??[])writeMulticlassSpellAgreement(db,characterId,row,row.agreement);
 for(const row of graph.arcaneRecoveries??[])writeArcaneRecovery(db,characterId,row);
 for(const row of graph.naturalRecoveries??[])writeNaturalRecovery(db,characterId,row);
}

export function writeNaturalRecovery(db,characterId,record) {
 db.prepare('INSERT INTO multiclass_natural_recoveries VALUES (?,?,?,?)')
  .run(characterId,record.mutationId,record.classKey,JSON.stringify(record));
}

export function readNaturalRecoveryReceipt(db,characterId,mutationId) {
 const row=db.prepare('SELECT record_json AS record FROM multiclass_natural_recoveries WHERE character_id=? AND mutation_id=?')
  .get(characterId,mutationId);
 return row?JSON.parse(row.record):null;
}

export function writeArcaneRecovery(db,characterId,record) {
 db.prepare('INSERT INTO multiclass_arcane_recoveries VALUES (?,?,?,?,?,?)')
  .run(characterId,record.mutationId,record.classKey,record.day,record.ordinal,JSON.stringify(record));
}

export function readArcaneRecoveryReceipt(db,characterId,mutationId) {
 const row=db.prepare('SELECT record_json AS record FROM multiclass_arcane_recoveries WHERE character_id=? AND mutation_id=?')
  .get(characterId,mutationId);
 return row?JSON.parse(row.record):null;
}

export function writeMulticlassSpellAgreement(db,characterId,{catalogId,sourceKey},agreement) {
 if(agreement===null) {
  db.prepare('DELETE FROM multiclass_spell_agreements WHERE character_id=? AND catalog_id=? AND source_key=?')
   .run(characterId,catalogId,sourceKey);
 }else{
  db.prepare(`INSERT INTO multiclass_spell_agreements VALUES (?,?,?,?)
   ON CONFLICT(character_id,catalog_id,source_key) DO UPDATE SET agreement_json=excluded.agreement_json`)
   .run(characterId,catalogId,sourceKey,JSON.stringify(agreement));
 }
}

export function writeMulticlassSpellSource(db,characterId,{catalogId,sourceKey,classKey,state}) {
 if(state===null) {
  db.prepare('DELETE FROM multiclass_spell_sources WHERE character_id=? AND catalog_id=? AND source_key=?')
   .run(characterId,catalogId,sourceKey);
 }else{
  db.prepare(`INSERT INTO multiclass_spell_sources VALUES (?,?,?,?,?)
   ON CONFLICT(character_id,catalog_id,source_key) DO UPDATE SET state=excluded.state`)
   .run(characterId,catalogId,sourceKey,classKey,state);
 }
}

export function writeMulticlassSlotBinding(db,characterId,{pool,circle,counterId}) {
 if(counterId===null) {
  db.prepare('DELETE FROM multiclass_slot_bindings WHERE character_id=? AND pool=? AND circle=?')
   .run(characterId,pool,circle);
 }else{
  db.prepare(`INSERT INTO multiclass_slot_bindings VALUES (?,?,?,?)
   ON CONFLICT(character_id,pool,circle) DO UPDATE SET counter_id=excluded.counter_id`)
   .run(characterId,pool,circle,counterId);
 }
}

export function replaceMulticlassBaseline(db,characterId,graph) {
 db.prepare('DELETE FROM multiclass_spell_sources WHERE character_id=?').run(characterId);
 db.prepare('DELETE FROM multiclass_subclasses WHERE character_id=?').run(characterId);
 db.prepare('DELETE FROM multiclass_origin WHERE character_id=?').run(characterId);
 db.prepare('DELETE FROM multiclass_classes WHERE character_id=?').run(characterId);
 writeMulticlassGraph(db,characterId,graph);
}

function writeSpecialtyStep(db,characterId,{classKey,eventKey}){
 db.prepare('INSERT INTO multiclass_subclass_steps VALUES (?,?,?)').run(characterId,classKey,eventKey);
}

/** Persist a confirmed step in the same transaction as the character and receipt. */
export function writeMulticlassRaise(db,characterId,event,review,feat,newClass=null,newSubclass=null) {
 const result=newClass
  ? db.prepare('INSERT INTO multiclass_classes VALUES (?,?,?,?,?,?)')
    .run(characterId,newClass.key,newClass.classId,newClass.manualName,newClass.level,newClass.confirmed)
  : db.prepare('UPDATE multiclass_classes SET class_level=? WHERE character_id=? AND class_key=? AND class_level=? AND confirmed=1')
    .run(event.classAfter,characterId,event.classKey,event.classBefore);
 if(result.changes!==1)return false;
 if(newSubclass)db.prepare('INSERT INTO multiclass_subclasses VALUES (?,?,?,?)')
  .run(characterId,newSubclass.classKey,newSubclass.subclassId,newSubclass.origin);
 db.prepare('INSERT INTO multiclass_events VALUES (?,?,?,?,?,?,?)')
  .run(characterId,event.key,event.classKey,event.classBefore,event.classAfter,event.heroBefore,event.heroAfter);
 if(newSubclass)writeSpecialtyStep(db,characterId,newSubclass);
 db.prepare('INSERT INTO multiclass_event_reviews VALUES (?,?,?)').run(characterId,event.key,JSON.stringify(review));
 if(feat)db.prepare('INSERT INTO multiclass_feats VALUES (?,?,?)').run(characterId,event.key,JSON.stringify(feat));
 return true;
}

export function readMulticlassRaiseReceipt(db,characterId,eventKey) {
 const row=db.prepare(`SELECT e.class_key,e.class_after,e.hero_after,r.review_json
  FROM multiclass_event_reviews r JOIN multiclass_events e
   ON e.character_id=r.character_id AND e.event_key=r.event_key
  WHERE r.character_id=? AND r.event_key=?`).get(characterId,eventKey);
 return row?{eventKey,classKey:row.class_key,classLevel:row.class_after,characterLevel:row.hero_after,
  review:JSON.parse(row.review_json)}:null;
}
