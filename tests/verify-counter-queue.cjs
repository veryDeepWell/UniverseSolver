// Section 04: enemy-action boundaries, counter readiness and execution guards.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
global.window=global;
for(const file of ['data/game-data','data/supplements','data/aha','equipment-effects','team-engine'])require((file.startsWith('data/')?'../':'../src/')+file+'.js');
const source=fs.readFileSync(path.join(__dirname,'../src/team-engine.js'),'utf8');
const marker='const initialStats=Object.fromEntries(actors.map(a=>[a.id,stat(a)]));runUlts();';
function probe(body,ids=['1107'],scenario={}){
  assert.ok(source.includes(marker),'Private-handler injection point must exist');
  const context={HSR_DATA,HSR_SUPPLEMENTS,HSR_EQUIPMENT,HSR_ENCOUNTERS,HSR_INCOMING};context.window=context;vm.createContext(context);
  vm.runInContext(source.replace(marker,marker.replace('runUlts();',body+";record(actors[0],'Counter fixture end',0,'probe');runUlts();")),context);
  const profiles=Object.fromEntries(ids.map(id=>[id,{...HSR_TEAM.defaults(id,HSR_DATA),hp:100000,baseHP:1000,atk:1000,baseAtk:500,crit:0,speed:1,policy:'basic'}]));
  const result=context.HSR_TEAM.simulate(ids,profiles,{focus:ids[0],targets:1,cycles:1,toughness:0,initialSP:0,energyPercent:0,seed:42,audit:true,allowPartial:true,...scenario},HSR_DATA,true);
  const end=result.events.findIndex(e=>e.label==='Counter fixture end');assert.ok(end>=0);
  return result.events.slice(0,end);
}
const event=(events,label)=>{const found=events.find(e=>e.label===label);assert.ok(found,label);return found;};
for(const [id,reaction,shield]of [['1107','claraCounter',false],['1001','marchCounter',true],['1221','yunliCounter',false]]){
  const events=probe("const a=actors[0];"+(shield?"a.marchShield={amount:100000,expires:10,source:a.id};":"")+"trainingAttack(0,{name:'Counter test attack',power:1});record(a,'Before counter drain',0,'probe',null,{followups:a.followups,queued:finalQueue.length});settleFinal();record(a,'After counter drain',0,'probe',null,{followups:a.followups});",[id],{incomingHits:3});
  assert.equal(event(events,'Before counter drain').followups,0);
  assert.equal(event(events,'Before counter drain').queued,1);
  assert.equal(event(events,'After counter drain').followups,1);
  const incoming=events.map((e,i)=>({e,i})).filter(({e})=>e.kind==='incoming');assert.equal(incoming.length,3);
  const start=events.findIndex(e=>e.kind==='reaction-start'&&e.reaction===reaction);
  assert.ok(start>incoming[2].i,'Counter follows the complete three-hit enemy action');
  assert.equal(events[start].triggerEnemy,0);
  const hit=events.find(e=>e.kind==='damage-calculation'&&e.actor===id);
  assert.ok(hit);assert.equal(hit.damageKind,'followup');
}
// Even an explicit settleFinal request inside an incoming hit cannot drain
// reactions until that enemy action has completed.
const atomic=probe("const a=actors[0],original=incomingHit;incomingHit=function(...args){original(...args);if(args[2]===0)queueCounter('syntheticCounter',a,0,()=>record(a,'Synthetic counter executed'));settleFinal();};trainingAttack(0,{name:'Atomic incoming',power:1});record(a,'Enemy action completed');settleFinal();",['1106'],{incomingHits:3});
assert.ok(atomic.findIndex(e=>e.label==='Synthetic counter executed')>atomic.findIndex(e=>e.label==='Enemy action completed'));
// Counter timing uses a second eligibility check. An unavailable executor
// does not spend the enhanced-counter resource or get FUA equipment hooks.
for(const cause of ['controlled','defeated','phase']){
  const mutate=cause==='controlled'?"a.debuffs=[{kind:'freeze',expires:5}];":cause==='defeated'?"a.defeated=true;":"dummies[0]={...dummies[0]};";
  const events=probe("const a=actors[0];a.counterCharges=2;trainingAttack(0,{name:'Eligibility incoming',power:1});"+mutate+"settleFinal();record(a,'Unavailable counter',0,'probe',null,{charges:a.counterCharges,followups:a.followups});");
  const skipped=events.find(e=>e.kind==='reaction-skipped'&&e.reaction==='claraCounter');assert.ok(skipped);
  assert.equal(skipped.reason,cause==='phase'?'trigger-target-unavailable':cause);
  assert.equal(event(events,'Unavailable counter').charges,2);assert.equal(event(events,'Unavailable counter').followups,0);
}
// Equal-priority counter order is explicit FIFO policy. Draining restores the
// interrupted action's key and active actor, including same-actor counters.
const order=probe("const a=actors[0],m=actors[1];choose=()=>0;m.marchShield={amount:100000,expires:10,source:m.id};a.marchShield={amount:100000,expires:10,source:m.id};a.actionKind='skill';beginAction(a);const key=a.actionKey;turnOwner=a;trainingAttack(0,{name:'Two counters',power:1});settleFinal();record(a,'Counter context resumed',0,'probe',null,{key:a.actionKey,expected:key,active:activeActor===a,owner:turnOwner===a});",['1107','1001']);
assert.deepEqual(Array.from(order.filter(e=>e.kind==='reaction-start'),e=>e.reaction),['claraCounter','marchCounter']);
const resumed=event(order,'Counter context resumed');assert.equal(resumed.key,resumed.expected);assert.equal(resumed.active,true);assert.equal(resumed.owner,true);
// Parry retains both ability tags. The existing packet taxonomy labels it
// followup; its independent ultimate=true flag also enables Ultimate effects.
const parry=probe("const a=actors[0],original=hit;hit=function(a,c,t,l,o={}){if(a.id==='1221')record(a,'Parry packet tags',0,'probe',null,{followup:o.followup,ultimate:o.ultimate});return original(a,c,t,l,o);};a.parry=true;trainingAttack(0,{name:'Parry incoming',power:1});settleFinal();",['1221']);
assert.ok(parry.some(e=>e.kind==='reaction-start'&&e.reaction==='yunliParry'));
assert.ok(parry.some(e=>e.kind==='damage-calculation'&&e.actor==='1221'&&e.damageKind==='followup'));
assert.ok(parry.filter(e=>e.label==='Parry packet tags').every(e=>e.followup===true&&e.ultimate===true));
// Threshold FUAs are queued once despite repeated readiness observations.
// Resource is consumed by execution, not by registering the action. Jade
// can earn a second queued action after consuming the first eight charges.
for(const fixture of [{id:'1304',kind:'aventFollow',field:'blindBet',value:7,expected:1},{id:'1314',kind:'jadeFollow',field:'jadeCharges',value:16,expected:2}]){
 const events=probe("const a=actors[0],f=actors[1];a.actionKind='skill';beginAction(a);const key=a.actionKey;f."+fixture.field+'='+fixture.value+';'+fixture.kind+'(f);'+fixture.kind+"(f);record(a,'Threshold queued',0,'probe',null,{queued:finalQueue.filter(e=>e.a===f).length,observedResource:f."+fixture.field+",followups:f.followups});settleFinal();record(a,'Threshold drained',0,'probe',null,{observedResource:f."+fixture.field+",followups:f.followups,key:a.actionKey,expected:key});",['1106',fixture.id]);
 assert.equal(event(events,'Threshold queued').queued,1);
 assert.equal(event(events,'Threshold queued').observedResource,fixture.value);
 assert.equal(event(events,'Threshold queued').followups,0);
 const drained=event(events,'Threshold drained');assert.equal(drained.followups,fixture.expected);assert.equal(drained.observedResource,0);assert.equal(drained.key,drained.expected);
 assert.equal(events.filter(e=>e.kind==='reaction-start'&&e.reaction===fixture.kind).length,fixture.expected);
}
const thresholdControlled=probe("const a=actors[0];a.blindBet=7;aventFollow(a);a.debuffs=[{kind:'freeze',expires:5}];settleFinal();record(a,'Controlled threshold',0,'probe',null,{observedResource:a.blindBet,followups:a.followups});",['1304']);
assert.equal(event(thresholdControlled,'Controlled threshold').observedResource,7);assert.equal(event(thresholdControlled,'Controlled threshold').followups,0);
console.log('Counter queue: multi-hit atomicity, execution eligibility, phase identity, FIFO, context and Yunli damage kind.');
