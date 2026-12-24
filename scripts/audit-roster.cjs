/* Offline, reproducible comparison against the external lists manually reviewed
   on the fixture date. It does not claim to fetch a live roster on later runs. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');global.window=global;
require('../data/game-data.js');require('../src/equipment-effects.js');require('../src/team-engine.js');
const D=HSR_DATA,T=HSR_TEAM,F=require('./fixtures/roster-2026-11-03.json');
const release=require('./fixtures/roster-4.8.json');
assert.equal(D.meta.release_revision,release.revision);
assert.deepEqual(Object.keys(D.characters).sort(),release.characters);
const expectedTags=[...F.stationTags,'nihilux','ellen','astra'];
const entries=Object.entries(D.characters),tags=new Set(entries.map(([,c])=>c.tag.toLowerCase())),external=new Set(expectedTags);
assert.equal(external.size,release.characters.length,'External fixture has duplicate tags');
const missingFromCatalog=expectedTags.filter(tag=>!tags.has(tag)),extraInCatalog=entries.filter(([,c])=>!external.has(c.tag.toLowerCase())).map(([id])=>id),withoutBattleModel=entries.filter(([id])=>!T.models[id]).map(([id])=>id),unknownModels=Object.keys(T.models).filter(id=>!D.characters[id]),brokenReferences=[];
for(const [id,c] of entries){
 if(!D.character_promotions[id]?.values?.[6])brokenReferences.push(id+': level 80 stats');
 for(const key of c.skills)if(!D.character_skills[key])brokenReferences.push(id+': skill '+key);
 for(const key of c.skill_trees)if(!D.character_skill_trees[key])brokenReferences.push(id+': trace '+key);
 for(const key of c.ranks)if(!D.character_ranks[key])brokenReferences.push(id+': eidolon '+key);
 for(const key of ['icon','preview','portrait'])if(!c[key])brokenReferences.push(id+': '+key);
}
const mechanics=new Set(entries.map(([id])=>T.canonical(id))),report={baseFixtureDate:F.checkedAt,revision:release.revision,snapshot:D.meta,entries:entries.length,mechanicsWithoutGenderDuplicates:mechanics.size,genderAliases:T.aliases,baseStationEntries:F.stationCount,basePrydwenEntries:F.prydwenCount,prydwenPreviewsOutsideSnapshot:F.prydwenPreviewsOutsideSnapshot,missingFromCatalog,extraInCatalog,withoutBattleModel,unknownModels,brokenReferences,rows:entries.map(([id,c])=>({id,name:c.name,tag:c.tag,path:c.path,element:c.element,rarity:c.rarity,mechanic:T.canonical(id),model:!!T.models[id],skills:c.skills.length,traces:c.skill_trees.length,eidolons:c.ranks.length}))};
const out=path.join(__dirname,'../artifacts/test-results/roster-4.8.json');
fs.mkdirSync(path.dirname(out),{recursive:true});
fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');
for(const [label,list] of Object.entries({missingFromCatalog,extraInCatalog,withoutBattleModel,unknownModels,brokenReferences}))assert.deepEqual(list,[],label);
assert.equal(mechanics.size,96);
console.log('Roster audit 4.8:',entries.length,'entries,',mechanics.size,'forms, 0 broken references.',out);
