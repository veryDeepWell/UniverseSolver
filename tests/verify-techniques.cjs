// Section 12. Stop after the opening reactions, before the first manual ultimate.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
global.window=global;for(let f of ['data/game-data','data/supplements','data/aha','src/equipment-effects','src/team-engine'])require('../'+f);const T=HSR_TEAM,D=HSR_DATA,forms=Object.keys(T.models).filter(id=>T.canonical(id)===id);
const source=fs.readFileSync(require.resolve('../src/team-engine'),'utf8');
const marker='const initialStats=Object.fromEntries(actors.map(a=>[a.id,stat(a)]));runUlts();';
const ctx={HSR_DATA,HSR_SUPPLEMENTS,HSR_EQUIPMENT,HSR_ENCOUNTERS,HSR_INCOMING};ctx.window=ctx;
assert.ok(source.includes(marker));
vm.runInNewContext(source.replace(marker,marker.replace('runUlts();','settleFinal();return {actors,initialStats,events,sp,dummies,lord,numby,fuyuan,dragon,aha,spirits:memories,breakdown:[],memories:[]};')),ctx);
const scene={seed:42,targets:1,cycles:1,initialSP:2,energyPercent:0,toughness:120,enemyLevel:0,allowPartial:true,audit:true,rollCrits:true,enemyEffectRes:0};
function probe(id,steps=[{id}],opts={},ids=[id,id==='1002'?'1101':'1002'],extra={}){
  const profiles=Object.fromEntries(ids.map(i=>[i,{...T.defaults(i,D),atk:1000,baseAtk:1000,hp:10000,baseHP:10000,def:1000,baseDef:1000,speed:100,crit:0,effectHit:1,novaflare:T.novaflareModels.has(T.canonical(i)),...extra}]));
  const r=ctx.HSR_TEAM.simulate(ids,profiles,{...scene,focus:id,prebattle:steps,...opts},D,true);
  return {...r,a:r.actors[0],b:r.actors[1],d:r.dummies[0],hits:r.events.filter(e=>e.kind==='damage-calculation'&&e.actor===id)};
}

// Each predicate must distinguish an enabled technique from the same
// initial state without the technique. Do not derive expected values from T.
const buff=(a,key,value,turns)=>a.buffs.some(b=>b.key==='technique'&&b.values[key]===value&&b.expires===turns);
const hit=(r,c,n=1)=>r.hits.length===n&&r.hits.every(e=>e.coefficient===c&&e.calculated>0);
const banger=(a,n)=>a.bangers?.some(x=>x.value===n);
const close=(a,b)=>Math.abs(a-b)<1e-7;
const checks={
  1001:r=>r.d.freeze?.coefficient===.5&&r.d.toughness===100,
  1002:r=>buff(r.a,'atk',.4,3)&&!buff(r.b,'atk',.4,3),
  1003:r=>r.d.himekoFireVulnUntil===2,
  1004:r=>r.d.imprisonedUntil===1&&r.d.distance===12000,
  1005:r=>hit(r,.5)&&r.d.kafkaShock?.expires===2,
  1006:r=>hit(r,.8)&&r.d.toughness===100,
  1008:r=>hit(r,.8)&&r.d.toughness===100,
  1009:r=>hit(r,.5)&&r.a.charges===2,
  1013:r=>buff(r.a,'atk',.4,3),
  1014:r=>buff(r.a,'atk',.35,2)&&r.a.resonance===3,
  1015:r=>hit(r,2)&&r.a.archerCharge===2,
  1101:r=>[r.a,r.b].every(a=>buff(a,'atk',.15,2)),
  1102:r=>hit(r,3.6)&&r.hits[0].factors.critical===1.5&&r.a.buffs.some(b=>b.key==='seeleBoost'&&b.expires===3),
  1103:r=>hit(r,.5)&&r.d.shock?.expires===3&&r.d.shock.coefficient===.5,
  1104:r=>[r.a,r.b].every(a=>a.shield?.amount===390&&a.shield.expires===2),
  1105:r=>hit(r,.8)&&r.d.natashaWeakenUntil===1,
  1106:r=>hit(r,.8)&&r.d.pelaTechniqueUntil===2,
  1107:r=>r.a.counterAggroUntil===2&&r.d.toughness===100,
  1108:r=>r.d.distance===12500,
  1109:r=>hit(r,.5)&&r.d.hookBurn?.coefficient===.5&&r.d.hookBurn.expires===3,
  1110:r=>r.b.lynxHot?.expires===3&&r.b.lynxHot.owner==='1110',
  1111:r=>hit(r,.5)&&r.d.lukaBleed?.expires===3&&r.a.will===2,
  1112:r=>r.a.topazTechniqueEnergy===60,
  1201:r=>r.a.tiles?.length===2,
  1202:r=>r.a.energy===50,
  1203:r=>r.a.fieldUntil===2&&r.a.flowers===0,
  1204:r=>r.lord.hits===6,
  1205:r=>r.a.currentHP===8000&&r.hits[0]?.baseDamage===4000,
  1206:r=>hit(r,.8)&&r.d.toughness===100,
  1207:r=>r.a.bow===2&&r.a.bowAcquiredTurn===0,
  1208:r=>r.a.matrixUntil===2&&r.a.matrixHP===600&&r.b.currentHP===10600,
  1209:r=>r.a.yanTechniqueUntil===2,
  1210:r=>hit(r,.5,4)&&r.d.toughness===100&&r.d.firekiss===3,
  1211:r=>r.b.vigorUntil===3&&r.b.vigorHeals===3,
  1212:r=>r.a.energy===15&&r.a.syzygy===1&&r.d.freeze?.coefficient===.8&&r.d.freeze.hp,
  1213:r=>hit(r,1.2)&&r.a.squama===1,
  1214:r=>hit(r,.8)&&r.a.karma===2,
  1215:r=>r.a.burden===0&&r.a.burdenHits===0&&r.d.toughness===100,
  1217:r=>r.d.huohuoAtkUntil===2,
  1218:r=>hit(r,1)&&r.d.ashStacks===1&&r.d.toughness===100,
  1220:r=>hit(r,2)&&r.a.resource===4&&r.hits[0].factors.critical>1,
  1221:r=>r.a.followups===1&&r.hits.length===7&&r.hits[0].coefficient===2.2&&r.hits.slice(1).every(e=>e.coefficient===.72),
  1222:r=>r.fuyuan.actions===3&&r.d.befogUntil===2,
  1223:r=>buff(r.a,'damage',.3,2),
  1224:r=>r.a.energy===30&&r.a.marchCharge===1,
  1225:r=>r.a.distance===6000&&r.d.fugueDefUntil===2,
  1301:r=>hit(r,.5)&&r.d.besottedUntil===2,
  1302:r=>hit(r,.8)&&r.a.energy===17&&r.d.toughness===100,
  1303:r=>r.a.meiSkillUntil===3&&r.a.energy===30&&r.sp===2,
  1304:r=>buff(r.b,'def',.24,3),
  1305:r=>r.d.ratioTechniqueSlowUntil===2,
  1306:r=>r.sp===5&&r.a.energy===20,
  1307:r=>r.d.arcanaStacks===4, // seed 42, +100% effect hit rate
  1308:r=>hit(r,2)&&r.a.acheronTechnique&&r.d.toughness===100,
  1309:r=>r.a.energy===5,
  1310:r=>hit(r,2)&&r.d.implantedWeaknesses?.Fire===2,
  1312:r=>r.a.mishaHits===5,
  1313:r=>r.a.sundayTechnique===true&&r.b.buffs.every(b=>b.key!=='sundayTechnique'),
  1314:r=>hit(r,.5)&&r.a.pawn===16,
  1315:r=>r.a.boothillTechnique===true,
  1317:r=>r.a.energy===10&&r.d.toughness===90&&r.a.breakDamage>0,
  1321:r=>r.a.dahliaUntil===3,
  1401:r=>buff(r.a,'atk',.6,2)&&!r.hits.length,
  1402:r=>hit(r,1)&&r.d.stitch&&r.a.memoryActive&&r.a.energy===205,
  1403:r=>r.a.sanctifyUntil===3,
  1404:r=>r.hits[0]?.baseDamage===8000&&r.d.tauntUntil===1&&r.a.mydeiCharge===50,
  1405:r=>r.d.implantedWeaknesses?.Wind===3,
  1406:r=>hit(r,1)&&close(r.a.bank,3*.12*r.hits[0].calculated),
  1407:r=>r.a.currentHP===6000&&r.b.currentHP===6000&&r.a.resource===10200&&r.spirits[0].active,
  1408:r=>hit(r,2)&&r.b.energy===25&&r.a.resource===3&&r.sp===3,
  1409:r=>buff(r.b,'hp',.2,2)&&r.b.currentHP===12000,
  1410:r=>Object.keys(r.d).filter(k=>k.startsWith('hysi')&&r.d[k]?.expires===2).length===2,
  1412:r=>r.a.merit==='1002'&&r.a.cCharge===1&&r.sp===2,
  1413:r=>r.a.resource===2&&r.a.everSkillUntil===2,
  1414:r=>r.a.bondmate==='1002'&&r.dragon.active&&r.b.dragonShield.amount===600&&r.sp===2,
  1415:r=>r.a.cyreneZoneUntil===2,
  1501:r=>hit(r,.5)&&r.sp===4,
  1502:r=>r.a.yaoZoneUntil===3&&r.aha.punchline===3&&r.sp===2,
  1503:r=>r.a.pearlModel==='1002'&&r.a.pearlLearn===2&&banger(r.a,20),
  1504:r=>hit(r,1)&&r.a.resource===3&&r.a.ashCharge===3,
  1505:r=>hit(r,1)&&banger(r.a,20),
  1506:r=>r.hits.length===1&&r.hits[0].baseDamage>0&&r.events.find(e=>e.kind==='preparation').cost===0,
  1507:r=>r.d.tauntUntil===1&&r.a.mortTechniqueUntil===2&&r.d.toughness===100,
  1508:r=>r.a.gems===30,
  1509:r=>hit(r,2)&&r.a.enthusiasm===3,
  1510:r=>r.a.navUntil===3&&r.a.assistUses===1,
  1511:r=>r.hits.length===1&&r.aha.punchline===0&&banger(r.a,20),
  1512:r=>r.a.distance===8000&&r.a.mood===6&&buff(r.b,'damage',.3,2),
  1513:r=>hit(r,1)&&banger(r.a,20)&&r.a.fervor===2,
  1514:r=>hit(r,.5)&&r.a.energy===10&&r.a.resource===6,
  1515:r=>r.a.songAtk===540&&r.a.songUntil===3&&r.sp===2,
  8001:r=>r.a.currentHP===4500&&r.b.currentHP===4500,
  8003:r=>r.a.trailShield?.amount===684&&r.a.trailShield.expires===1,
  8005:r=>buff(r.b,'breakEffect',.3,2),
  8007:r=>hit(r,1)&&r.d.distance===15000&&r.d.toughness===100,
  8009:r=>buff(r.b,'elation',.2,3)
};
assert.equal(forms.length,96);
assert.deepEqual(Object.keys(checks),forms);
for(const id of forms){
  const settings=id==='8001'?{startingHP:{8001:30,1002:30}}:{};
  const on=probe(id,[{id}],settings),off=probe(id,[],settings);
  assert.ok(checks[id](on),id+' positive');
  assert.ok(!checks[id](off),id+' negative');
  const bill=on.events.find(e=>e.kind==='preparation');
  assert.equal(bill.cost,id==='1506'?0:['1408','1510'].includes(id)?2:1,id);
  assert.equal(bill.budget,['1408','1510'].includes(id)?8:5,id);
  assert.equal(on.events.filter(e=>e.kind==='entry').length,T.techniqueType(id)==='attack'?0:1,id);
}

const run=(id,fields={},s={},ids)=>probe(id,[{id,...fields}],s,ids);
for(const [pulled,c] of [[1,2],[2,3],[4,5],[9,10],[11,10]]){
  const r=run('1220',{pulled},{targets:3});
  assert.equal(r.hits.length,3);assert.ok(r.hits.every(e=>e.coefficient===c&&e.factors.critical>1));
}
assert.equal(run('1221',{}, {entryId:'1002'}).hits.length,0);
assert.equal(run('1221',{}, {enemyInitiates:true}).hits.length,7);
assert.equal(run('1207',{}, {enemyInitiates:true}).a.bow||0,0);
assert.equal(run('1405',{}, {entryId:'1101'},['1405','1101','1002']).d.implantedWeaknesses.Wind,3);
assert.equal(run('1405',{}, {entryId:'1106'},['1405','1106']).d.implantedWeaknesses.Ice,3);
assert.equal(run('1205',{}, {startingHP:{1205:10}}).a.currentHP,1);
assert.ok(checks[1205](probe('1205',undefined,{},undefined,{novaflare:false})));
assert.equal(run('1202',{uses:2}).a.energy,100);
const repeat=run('1304',{outcomes:[1,2,0]},{techniquePoints:3},['1304','1224']);
assert.ok(buff(repeat.a,'def',.6,3));assert.equal(repeat.b.marchCharge,3);
assert.equal(repeat.events.find(e=>e.kind==='preparation').remaining,0);
assert.ok(buff(run('1304',{outcomes:[1,0]}).b,'def',.36,3));
assert.ok(buff(run('8010',{outcome:1}).b,'elation',.3,3));
assert.equal(run('8010',{outcome:1}).events.find(e=>e.kind==='technique').actor,'8010');
for(const id of ['1303','1412','1414','1502','1510','1515']){
  const r=probe(id,undefined,{},undefined,{energyRegen:1.2});
  assert.equal(r.a.energy,36,id);assert.equal(r.sp,2,id);
}
const random={...scene,focus:'8010',prebattle:[{id:'8010',outcome:'roll'}]};
const replay=T.battleInput(['8010','1002'],{},random,D);
assert.deepEqual(T.replayBattle(replay,D).events,T.simulate(['8010','1002'],{},random,D,true).events);
assert.equal(new Set(Array.from({length:20},(_,seed)=>run('8009',{outcome:'roll'},{seed:1+seed*104729}).events.find(e=>e.kind==='technique-result').bonus)).size,2);
for(const [alias,id] of Object.entries(T.aliases)){
  const s=id==='8001'?{startingHP:{[alias]:30,1002:30}}:{};
  const r=run(alias,{},s);
  assert.ok(checks[id](r),alias);
  assert.equal(r.events.find(e=>e.kind==='technique').recipient,alias);
}
for(const ids of [['1003','1009'],['1009','1003']]){
  const r=probe('1009',ids.map(id=>({id})),{},['1009','1003']);
  assert.equal(r.hits[0].factors.vulnerability,1.1);
  assert.deepEqual(Array.from(r.events.filter(e=>e.kind==='technique'),e=>e.actor),['1003','1009']);
}
const order=[{id:'1101'},{id:'1008'}],pair=steps=>probe('1008',steps,{},['1008','1101']);
const boosted=pair(order);
assert.ok(close(boosted.hits[0].stats.atk,1150));
assert.equal(boosted.hits[0].calculated,pair([...order].reverse()).hits[0].calculated);
assert.equal(boosted.events.filter(e=>e.kind==='entry').length,0);
assert.equal(probe('1002',[],{entryId:'1002'}).d.toughness,100);
assert.equal(probe('1002',[]).d.toughness,120);
assert.equal(run('1003',{}, {enemyEffectRes:1}).d.himekoFireVulnUntil,undefined);
assert.equal(run('1106',{}, {enemyEffectRes:1}).d.pelaTechniqueUntil,undefined);
assert.equal(run('1001',{}, {enemyEffectRes:1}).d.freeze,undefined);
assert.equal(run('1506',{}, {techniquePoints:1}).events.find(e=>e.kind==='preparation').remaining,1);
assert.equal(T.preparation(['1408','1510','1202'],{prebattle:[{id:'1202',uses:9},{id:'1408'}]}).budget,11);
for(const steps of [[{id:'1101'},{id:'1101'}],[{id:'8009'},{id:'8010'}],[{id:'1101',uses:2}],
  [{id:'1002',ally:'1002'}],[{id:'1304',outcomes:[]}],[{id:'1304',outcomes:[3]}],[{id:'1304',outcome:2,outcomes:[0]}],
  [{id:'8010',outcome:2}],[{id:'1220',pulled:0}],[{id:'1304',pulled:3}],[{id:'1503',ally:'1503'}]])
  assert.throws(()=>T.validatePrebattle(steps));
assert.throws(()=>run('1304',{outcomes:[2,1]},{techniquePoints:1}),/очков техники/);
assert.throws(()=>run('1506',{}, {techniquePoints:0}),/Боба/);
assert.throws(()=>run('1412',{ally:'1101'}),/Получатель/);
assert.throws(()=>run('1002',{}, {entryId:'1202'}),/Инициатор/);
assert.throws(()=>run('1514',{}, {entryId:'1002'}),/Инициатор/);
assert.throws(()=>run('1514',{}, {enemyInitiates:true}),/несовместим/);
assert.throws(()=>run('1514',{}, {startingHP:{1514:0}}),/HP/);
assert.throws(()=>probe('1514',[{id:'1101'}]),/вне команды/);
const plan={...scene,prebattle:[{id:'1412',ally:'1002'},{id:'1002'}],entryId:'1002'};
const projected=T.forTeam(['1101','1412'],plan);
assert.deepEqual(projected.prebattle,[]);assert.equal(projected.entryId,undefined);
assert.equal(plan.prebattle.length,2);
assert.equal(run('1412',{ally:'1002'},{},['1412','1101','1002']).a.merit,'1002');
const search=T.createSearch(['1101','1412','1104'],['1002','1003'],{},plan,D);
const result=search.step(2);
assert.equal(search.total,2);assert.ok(result.done);assert.equal(result.top.length,2);
for(const row of result.top){
  const settings=T.forTeam(row.ids,{...plan,focus:'1101'});
  const journal=T.replayBattle(T.battleInput(row.ids,row.profiles,settings,D),D);
  assert.equal(journal.total,row.total);
  const casts=journal.events.filter(e=>e.kind==='technique');
  assert.equal(casts.length,row.ids.includes('1002')?2:0);
  assert.ok(casts.every(e=>e.recipient==='1002'));
}
const unit={name:'Контроль',hp:1,speed:30,toughness:120,level:80,weaknesses:T.encounters.elements,
  resistances:Object.fromEntries(T.encounters.elements.map(x=>[x,0])),power:1,hits:1,energy:5,area:false,element:'Ice',effectRes:0,controlRes:0};
function two(id){
  const ids=[id,'1002'];
  return T.simulate(ids,{}, {...scene,cycles:3,focus:id,encounter:'waves',waves:[[unit],[{...unit,hp:5000}]],prebattle:[{id}]},D,true);
}
const repeats=['1220','1308','1309','1310','1408','1506','1510'];
assert.deepEqual(T.techniqueRules.waves,repeats);
for(const id of repeats){
  const events=two(id).events;
  const again=events.filter(e=>e.kind==='wave-technique');
  assert.equal(again.length,1,id);assert.equal(again[0].wave,2);assert.equal(again[0].cost,0);
  assert.equal(events.filter(e=>e.kind==='preparation').length,1);
  if(id==='1309')assert.deepEqual(events.filter(e=>e.kind==='energy-gain'&&e.source==='technique').map(e=>e.amount),[5,5]);
  else if(id==='1510')assert.deepEqual(events.filter(e=>e.kind==='energy-gain'&&e.source==='technique').map(e=>[e.wave,e.amount]),[[1,30],[2,30]]);
  else{
    const hit=events.find(e=>e.wave===2&&e.actor===id&&e.attackLabel?.startsWith('Техника ·'));
    assert.ok(hit&&hit.calculated>0,id);assert.equal(hit.toughness[0],id==='1220'?110:id==='1506'?120:100);
  }
  if(id==='1408')assert.equal(events.filter(e=>e.kind==='energy-gain'&&e.source==='fixed-technique').length,1);
}
assert.equal(two('1101').events.filter(e=>e.kind==='wave-technique').length,0);
console.log('Section 12 verified: 96 individual on/off controls, conditional inputs, budget, 7 wave effects, roster filtering and replay.');
