// Exercise the planner with isolated storage and no network.
const assert=require('node:assert/strict');
global.window=global;
for(const file of ['data/game-data','data/supplements','data/aha','src/database','src/optimizer-engine',
  'src/equipment-effects','src/team-engine','src/set-engine','src/relic-engine','src/phenomena'])require('../'+file);
let saved;
const root={addEventListener(){},querySelector(){return {focus(){}};}};
global.document={querySelector:()=>root};
global.localStorage={getItem:()=>null,setItem:(key,json)=>{saved=JSON.parse(json);}};
global.location={hash:'#plan/build'};
global.scrollTo=()=>{};
require('../src/planner');

for(const id of Object.keys(HSR_DATA.characters)){
  const overview=USPlan.buildOverview(id,true);
  assert.equal(overview.match(/<dt>/g)?.length,4,id);
  assert.doesNotMatch(overview,/NaN|undefined|Infinity/,id);
}
assert.equal(saved,undefined,'Browsing builds must not change the active plan');
USPlan.openBuild('1515');
assert.deepEqual(saved.members,['1515']);
assert.match(root.innerHTML,/Билд · Астра Яо/);
assert.match(root.innerHTML,/Сияй как она/);
assert.match(root.innerHTML,/4\s?000 силы атаки/);
assert.match(root.innerHTML,/Восст\. энергии<strong>19,44%/);
assert.equal(root.innerHTML.match(/43,2%/g)?.length,2);
assert.doesNotMatch(root.innerHTML,/data-form="build"/);
for(const id of ['1514','1217','1309'])USPlan.openBuild(id);
USPlan.openBuild('1515');
assert.deepEqual(saved.members,['1515','1514','1217','1309']);
assert.equal(saved.hero,'1515');
assert.match(root.innerHTML,/data-form="build"/);
assert.match(root.innerHTML,/data-action="hero-1515"\s+aria-pressed="true"/);
assert.equal(root.innerHTML.match(/class="plan-info"/g)?.length,4);
assert.doesNotMatch(USPlan.buildOverview('1002',true),/data-plan-build/);
USPlan.openBuild('1002');
assert.deepEqual(saved.members,['1515','1514','1217','1309']);
console.log('Verified build previews, partial team, selection and full-team comparison controls.');
