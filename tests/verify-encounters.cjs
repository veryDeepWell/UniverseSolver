// Section 10. Hand-computed boundaries, finite enemy lifetimes and release stage 30001151.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
global.window=global;
for(const f of ['data/game-data','data/supplements','data/aha','src/equipment-effects','src/team-engine'])require('../'+f);
const T=HSR_TEAM,D=HSR_DATA,C=T.encounters,near=(v,n)=>assert.ok(Math.abs(v-n)<1e-6,v+' != '+n);
const base={targets:1,toughness:0,enemyLevel:0,enemyEffectRes:.9,initialSP:0,cycles:2,seed:42,energyPercent:0,audit:true,allowPartial:true};
const unit={...T.defaults('8001',D),speed:100,hp:50000,atk:2000,crit:0,policy:'basic'};
const profile={name:'One',hp:100,speed:30,toughness:10,level:80,weaknesses:['Physical'],
  resistances:Object.fromEntries(C.elements.map(x=>[x,0])),power:1,hits:1,energy:5,area:false,element:'Ice',effectRes:0,controlRes:0};
const custom=waves=>({...base,encounter:'waves',waves});
const sim=(settings,extra={})=>T.simulate(['8001'],{8001:{...unit,...extra}},settings,D,true);
const of=(b,kind)=>Array.from(b.events.filter(e=>e.kind===kind));
const pair=custom([[profile],[{...profile,name:'Two'}]]);
const result=sim(pair);
assert.deepEqual(of(result,'wave-start').map(e=>[e.wave,e.time,e.sp]),[[1,0,0],[2,100,1]]);
assert.deepEqual(of(result,'turn').map(e=>[e.time,e.energy]),[[100,15],[200,45]]);
assert.deepEqual(of(result,'enemy-defeated').map(e=>e.uid),[1,2]);
assert.deepEqual(of(result,'despawn').map(e=>e.uid),[1,2]);
assert.equal(result.total,200);
assert.equal(result.encounter.wavesCleared,2);
assert.equal(result.encounter.phasesCleared,0);
assert.equal(result.encounter.finishAV,200);
assert.equal(result.encounter.result,'victory');
assert.equal(sim({...pair,cycles:1}).encounter.result,'timeout');
assert.equal(sim(custom([[{...profile,power:1e6,speed:300}]])).encounter.result,'defeat');
const five=Array.from({length:5},(_,i)=>({...profile,name:'Slot '+i,hp:5e5+i,level:70+i,speed:10+i,
  toughness:20+10*i,effectRes:i/10,controlRes:i/20,resistances:{...profile.resistances,Ice:i/10}}));
const many=sim(custom([five]),{speed:1});
assert.deepEqual(many.enemyProfiles.map(d=>[d.maxHP,d.level,d.speed,d.maxToughness,d.effectRes,d.controlRes,d.resistances.Ice]),
  five.map(d=>[d.hp,d.level,d.speed,d.toughness,d.effectRes,d.controlRes,d.resistances.Ice]));
for(const invalid of [[],[[]],[five.concat(profile)],Array(6).fill(five),...[
  {hp:0},{speed:-1},{toughness:-1},{effectRes:2},{level:0},{hits:0},{weaknesses:['Bad']},{resistances:{}},{element:'Windy'}].map(e=>[[{...profile,...e}]])])
  assert.throws(()=>T.validateScenario(custom(invalid)));
const two=sim(custom([[profile,{...five[1],toughness:50}]]));
assert.deepEqual(of(two,'enemy-move').map(x=>[x.uid,x.slot,x.to]),[[2,1,0]]);
assert.equal(two.enemyResults[1].damage>0,true);
assert.equal(two.toughness[0].current,40);
const memory={...base,encounter:'memory15',incomingHits:7,incomingEnergy:90};
const stage=sim(memory,{speed:1,def:0,energyRegen:.1});
assert.deepEqual(stage.enemyProfiles.map(e=>e.id),[1002050,1002030,1002030,1002040]);
assert.deepEqual(stage.toughness.map(d=>d.max),[20,30,30,20]);
near(stage.enemyProfiles[0].maxHP,7555.434018);
assert.equal(of(stage,'enemy-turn')[0].time,100);
near(of(stage,'incoming')[0].power,18*21.502996*3);
near(of(stage,'incoming')[0].hpLoss,1161.161784);
assert.equal(of(stage,'energy-gain').find(e=>e.source==='incoming').amount,10);
assert.ok(of(stage,'enemy-assist').length);
assert.equal(of(stage,'wave-effect').length,2);
const replay=T.battleInput(['8001'],{'8001':unit},pair,D);
assert.deepEqual(T.replayBattle(JSON.parse(JSON.stringify(replay)),D).events,result.events);
const mean=T.evaluate(['8001'],{'8001':unit},{...pair,trials:2},D);
assert.equal(mean.encounter.meanWaves,2);
assert.equal(mean.encounter.wins,2);

// Stop at an action boundary to inspect independent status rolls, slot references and AI.
function probe(settings,body){
  const source=fs.readFileSync(require.resolve('../src/team-engine'),'utf8');
  const marker='const initialStats=Object.fromEntries(actors.map(a=>[a.id,stat(a)]));runUlts();';
  assert.ok(source.includes(marker));
  const c={HSR_DATA,HSR_SUPPLEMENTS,HSR_EQUIPMENT,HSR_INCOMING,HSR_ENCOUNTERS};c.window=c;
  const code='const a=actors[0];'+body+';return {events,actors,dummies,boss,initialStats:{},breakdown:[],memories:[]};';
  vm.runInNewContext(source.replace(marker,code),c);
  return c.HSR_TEAM.simulate(['8001'],{'8001':{...unit,hp:1e6,energyRegen:.1}},settings,D,true);
}
const slots=probe(custom([five]),`
  a.ashBait=3;dummies[3].mark='survivor';
  a.rates=dummies.map((d,i)=>effectChance(a,1,i,'freeze'));
  enemyDamage(0,1e8,a,'basic');settleEncounter();
  reduceToughness(a,2,10);enemyTurn(2);
`);
near(slots.actors[0].rates[4],.6*.8);
assert.equal(slots.actors[0].ashBait,2);
assert.equal(slots.dummies[2].mark,'survivor');
assert.equal(slots.dummies[2].toughness,40);
const reset=probe(pair,`
  a.ashBait=0;dummies[0].knots=6;dummies[0].turn=4;
  enemyDamage(0,1e8,a,'basic');settleEncounter();
`);
assert.equal(reset.actors[0].ashBait,undefined);
assert.equal(reset.dummies[0].turn,0);
assert.equal(reset.dummies[0].knots,undefined);
const commands=probe(memory,`
  for(const i of allTargets())enemyDamage(i,1e8,a,'basic');
  settleEncounter();
  enemyTurn(1);enemyTurn(1);
  beginAction(a);
  for(let n=0;n<3;n++)hit(a,1,[1],'Barrier test',{toughness:10});
  afterAttack(a,false,'basic');
  a.blockedHP=dummies[1].hp;a.blockedStance=dummies[1].toughness;
  enemyTurn(1);
  enemyDamage(1,1e8,a,'basic');settleEncounter();
`);
const boss=of(commands,'spawn').find(e=>e.enemy.id===1004020).enemy;
near(boss.maxHP,75554.34018);near(boss.effectRes,.26);
assert.equal(boss.speed,120);assert.equal(boss.maxToughness,100);
assert.equal(boss.resistances.Ice,.4);assert.equal(boss.controlRes,.5);
assert.deepEqual(of(commands,'enemy-attack').filter(e=>e.uid===boss.uid).map(e=>e.skillId),[100402001,100402002,100402004]);
assert.ok(of(commands,'enemy-support').some(e=>e.recipientUid===boss.uid));
assert.equal(of(commands,'spawn').filter(e=>e.reason==='summon').length,1);
assert.equal(of(commands,'despawn').filter(e=>e.reason==='withdraw').length,1);
near(commands.actors[0].blockedHP,boss.maxHP);
assert.equal(commands.actors[0].blockedStance,100);
assert.equal(of(commands,'shield-break').length,1);
assert.equal(commands.boss.defeated,5);
console.log('Verified individual enemy profiles, transitions, Memory 15, summons, positioning and replay.');

const entrySettings={...custom(Array(3).fill([{...profile,hp:1}])),prebattle:[{id:'1408'}]};
const entry=T.simulate(['1408','1106'],{},entrySettings,D,true);
assert.equal(entry.encounter.finishAV,0);
assert.deepEqual(of(entry,'wave-technique').map(e=>e.wave),[2,3]);
assert.equal(of(entry,'energy-gain').filter(e=>e.source==='fixed-technique').length,1);
assert.equal(entry.finalSP,1);
const phases=sim({...base,encounter:'gepard',enemyHP:10,cycles:8});
assert.equal(of(phases,'phase-start').length,3);
assert.equal(of(phases,'wave-start').length,0);
const team=['1514','1515','1503','1513'];
require('../src/optimizer-engine');
const profiles=Object.fromEntries(team.map(id=>[id,{...HSR_OPT.level80TraceProfile(id,D),novaflare:T.novaflareModels.has(id)}]));
const ellen=T.simulate(team,profiles,{...memory,focus:'1514',cycles:5,initialSP:3,energyPercent:50,rollCrits:true,sampleCycles:[1,5]},D,true);
assert.equal(ellen.encounter.result,'victory');
const second=of(ellen,'wave-start')[1];
assert.ok(second.time>0&&second.time<150);
near(ellen.checkpoints[0].av,second.time+150);
near(ellen.total,73.85566*(2*102.3+3*195.3+120.9+1023));
near(ellen.enemyResults.reduce((n,d)=>n+d.damage,0),ellen.total);
console.log('Verified per-wave preparation, distinct phases, cycle extension and Ellen vs. Gepard.');
