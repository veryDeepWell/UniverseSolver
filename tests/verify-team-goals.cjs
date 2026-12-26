// Same four candidates as the two winning pairs in the 1285-team regression.
const assert=require('node:assert/strict');
global.window=global;
for(const file of ['data/game-data','data/supplements','data/aha','src/database','src/optimizer-engine',
  'src/equipment-effects','src/team-engine','src/set-engine','src/relic-engine','src/phenomena'])require('../'+file);
const handlers={},modal={showModal(){}},status={},result={querySelector:()=>({}),replaceChildren(){}};
const root={addEventListener(type,fn){handlers[type]=fn;},querySelector(key){
  return ({'[data-dialog]':modal,'[data-status]':status,'[data-result]':result})[key]||{focus(){}};
}};
const plan={hero:'1514',members:['1514','1515'],pool:['1217','1309','1503','1513'],scenario:{targets:3,cycles:5}};
let saved,searches=0,progress;
global.document={querySelector:()=>root};
global.localStorage={getItem:key=>key==='universesolver.plan.v1'?JSON.stringify(plan):null,setItem:(key,json)=>{saved=JSON.parse(json);}};
global.location={hash:'#plan/team'};
global.scrollTo=()=>{};
const create=HSR_TEAM.createSearch;
HSR_TEAM.createSearch=(...args)=>{
  searches++;
  const engine=create(...args);
  return {step:n=>progress=engine.step(n)};
};
require('../src/planner');
const click=action=>handlers.click({target:{closest:key=>key==='[data-action]'?{dataset:{action}}:null}});
(async()=>{
  click('search-team');
  for(let i=0;i<100&&!result.innerHTML?.includes('rank-team');i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.match(result.innerHTML||'',/rank-focus" aria-pressed="true"/,status.textContent);
  assert.equal(progress.checked,progress.total);
  const focus=progress.focusTop[0],team=progress.top[0];
  assert.deepEqual(focus.ids.slice(2),['1217','1309']);
  assert.deepEqual(team.ids.slice(2),['1503','1513']);
  assert.ok(focus.breakdown[0].damage>team.breakdown[0].damage&&team.total>focus.total);
  assert.match(result.innerHTML,/1\. Эллен · Астра Яо · Хохо · Зарянка/);
  click('rank-team');
  assert.match(result.innerHTML,/1\. Эллен · Астра Яо · Жемчуг · Авантюрин/);
  click('team-replay-0');
  assert.match(modal.innerHTML,/Прибой · расход Пыла/);
  assert.match(modal.innerHTML,/атака противника/);
  assert.doesNotMatch(modal.innerHTML,/NaN|undefined|Infinity/);
  click('rank-focus');
  click('use-team-0');
  assert.deepEqual(saved.members,focus.ids);
  assert.equal(searches,1);
  console.log('Verified both rankings in a single search, replay and team selection.');
})().catch(error=>{console.error(error.message.slice(0,320),error.stack.split('\n').at(-1));process.exitCode=1;});
