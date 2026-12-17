import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';

test('legacy export protects the active character without affecting other saved games',t=>{
 const dir=mkdtempSync(join(tmpdir(),'skaz-biography-rollback-')),file=join(dir,'game.sqlite');
 const store=openStore(file,{campaignPeople:true}),db=new DatabaseSync(file);
 t.after(()=>{db.close();store.close();rmSync(dir,{recursive:true,force:true});});
 const current=store.read();
 const id=current.context.characterId;
 assert.equal(store.legacyExport().schemaVersion,1);
 const original=store.exportActive(16);
 assert.equal(original.schemaVersion,16);
 db.prepare('INSERT INTO character_biography VALUES (?,?,?)').run(id,'goals','Построить мост');
 assert.deepEqual(store.read().characterBiography,{goals:'Построить мост'});
 for(const action of [()=>store.legacyExport(),()=>store.exportActive(16)]){
  assert.throws(action,{status:409,message:/v17/});
 }
 store.update({mutationId:randomUUID(),expectedRevision:current.revision,label:'Хиты тестового героя',state:{...current.state,hp:20}});
 assert.equal(db.prepare('SELECT value FROM character_biography WHERE character_id=?').get(id).value,'Построить мост');
 store.importActive({mutationId:randomUUID(),expectedRevision:store.read().revision,destination:'new-campaign',file:original});
 assert.notEqual(store.read().context.characterId,id);
 assert.equal(store.exportActive(16).schemaVersion,16);
});
