
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read=file=>JSON.parse(readFileSync(new URL('../catalog/'+file,import.meta.url),'utf8'));
const report=read('spelljammer-xaryxis-source-boundary-2014.json');

test('Light of Xaryxis retains all four published parts and twelve distinct chapter anchors',()=>{
 const {toc}=report;
 assert.equal(toc.url,'https://www.dndbeyond.com/sources/dnd/sais/lox');
 assert.match(toc.sha256,/^[a-f\d]{64}$/);
 assert.ok(toc.bytes>0);
 assert.equal(toc.introduction.url,'https://www.dndbeyond.com/sources/sais/lox/wildspace-awaits');
 assert.equal(report.collection,'Spelljammer: Adventures in Space');
 assert.equal(report.runtimeEntries,0);
 assert.equal(report.fullAdventureText,'not-verified');
 assert.deepEqual([report.chapterAccess.status,report.chapterAccess.pagesChecked],[307,5]);
 assert.equal(report.chapterAccess.location,'https://www.dndbeyond.com/marketplace/sourcebooks/spelljammer-adventures-in-space');
 assert.deepEqual(toc.parts.map(part=>part.chapters.map(({number})=>number)),[[1,2,3],[4,5,6],[7,8,9],[10,11,12]]);
 const chapters=toc.parts.flatMap(part=>part.chapters);
 assert.equal(new Set(chapters.map(({url})=>url)).size,12);
 for(const part of toc.parts){
  const url=new URL(part.url);
  assert.equal(url.origin,'https://www.dndbeyond.com');
  assert.match(url.pathname,/^\/sources\/sais\/lox\/[a-z-]+$/);
  for(const chapter of part.chapters){
   const target=new URL(chapter.url);
   assert.equal(target.origin,url.origin);
   assert.equal(target.pathname,url.pathname);
   assert.match(target.hash,new RegExp('^#Chapter'+chapter.number+'[A-Z]'));
  }
 }
});

test('printed errata ranges and league restrictions remain scoped separately',()=>{
 const {publishedErrata:errata,adventurersLeague:league}=report;
 assert.deepEqual(errata.pdfPages,[2,3]);
 assert.equal(errata.corrections.length,13);
 assert.equal(new Set(errata.corrections.map(({anchor})=>anchor)).size,13);
 assert.match(errata.webCapture.sha256,/^[a-f\d]{64}$/);
 assert.deepEqual(errata.corrections.filter(({bookPages})=>bookPages[0]===50).map(({anchor})=>anchor),['#WhatCoalition','#Sidebar']);
 assert.deepEqual(errata.corrections.filter(({bookPages})=>bookPages[0]===62).map(({anchor})=>anchor),['#DyingWish','#ObtainingtheRing']);
 assert.deepEqual(errata.corrections.find(({anchor})=>anchor==='#Chapters89').bookPages,[42,51]);
 assert.deepEqual(errata.removedSpellbookEntry,{anchor:'#SecondFloor',bookPage:28,spellbookOwner:'Topolah',spellLabel:'repair object'});

 const earlier=read('spelljammer-academy-series-boundary-2014.json');
 assert.equal(earlier.seriesToc.title,'Spelljammer Academy');
 assert.equal(earlier.publisherStatement.preparesForAdventure,report.publication);
 assert.equal(league.previouslyPinnedGuideSha256,earlier.sources.reusedALGuide.sha256);
 assert.equal(league.previouslyPinnedGuideBytes,earlier.sources.reusedALGuide.bytes);
 assert.deepEqual(league.sourcePages,[47,48]);
 assert.deepEqual(league.partLevels.map(row=>[row.part,row.designedLevel,row.tier]),[[1,5,2],[2,6,2],[3,7,2],[4,8,2]]);
 assert.equal(league.otherLevelsWithinTierAllowed,true);
 assert.deepEqual(league.optionalAdvancementAfterParts,[1,2,3,4]);
 assert.equal(league.shipAndHelmAreStoryItems,true);
 assert.equal(league.shipAndHelmSaleAllowed,false);
 assert.equal(league.appliesTo,'D&D Adventurers League adaptation only');
});
