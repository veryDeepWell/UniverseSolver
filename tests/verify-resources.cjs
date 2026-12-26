// Section 09. Stop the clock at the first legal ultimate window.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
global.window=global;
for(const f of ['data/game-data','data/supplements','data/aha','src/equipment-effects','src/team-engine'])require('../'+f);
const T=HSR_TEAM,D=HSR_DATA,source=fs.readFileSync(require.resolve('../src/team-engine'),'utf8');
const marker='const initialStats=Object.fromEntries(actors.map(a=>[a.id,stat(a)]));runUlts();';
const scene={targets:1,cycles:1,enemyLevel:80,toughness:0,initialSP:0,energyPercent:0,seed:42,audit:true,allowPartial:true};
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
function probe(body,ids=['1106'],options={},profiles={}){
  const c={HSR_DATA,HSR_SUPPLEMENTS,HSR_EQUIPMENT,HSR_ENCOUNTERS,HSR_INCOMING};c.window=c;
  const injected="const [a,b,c,d]=actors;"+body+";return {events,actors,sp,maxSP,turnSPSpent,initialStats,breakdown:[],memories:[]};";
  assert.ok(source.includes(marker));
  vm.runInNewContext(source.replace(marker,marker.replace('runUlts();',injected)),c);
  const p=Object.fromEntries(ids.map(id=>[id,{...T.defaults(id,D),hp:3000,baseHP:3000,def:0,baseDef:0,atk:1000,baseAtk:500,crit:0,speed:30,policy:'basic',...profiles[id]}]));
  return c.HSR_TEAM.simulate(ids,p,{...scene,...options},D,true);
}
const events=(r,kind)=>Array.from(r.events.filter(e=>e.kind===kind));
const pair=['1106','1208'],attack="choose=()=>0;b.matrixUntil=3;b.matrixHP=0;enemyActionSequence(0,[{name:'Series',power:300}]);runUlts();";
const direct=probe("a.energy=104;b.energy=130;"+attack,pair,{incomingHits:3},{1106:{energyRegen:1.2}});
assert.equal(direct.actors[0].ults,1);near(direct.actors[1].energy,130);
assert.equal(direct.actors[1].ults,0);
const kill=probe("enemyDamage(1,1e8,a,'basic');enemyDamage(1,1e8,a,'basic');",['1106'],{encounter:'gepard'},{1106:{energyRegen:1.2}});
near(kill.actors[0].energy,12); // one defeat, one credit

const credits=(r,source)=>events(r,'energy-gain').filter(e=>e.source===source);
const [received]=credits(direct,'incoming');
assert.equal(credits(direct,'incoming').length,1);
assert.ok(received.unlocked&&received.eventId<events(direct,'energy-use')[0].eventId);
near(received.actual,6);
assert.equal(credits(kill,'defeat').length,1);
const series=probe("a.energy=104;enemyActionSequence(0,[{power:30},{power:30}])",['1106'],{incomingEnergy:6});
const [first,second]=credits(series,'incoming'),cast=events(series,'energy-use')[0];
assert.ok(first.eventId<cast.eventId&&cast.eventId<second.eventId);
assert.equal(cast.cost,110);
assert.equal(probe("a.energy=104;"+attack,pair,{incomingEnergy:0}).actors[0].ults,0);
assert.throws(()=>T.validateScenario({...scene,incomingEnergy:-1}));
const phase=probe("enemyDamage(0,1e8,a,'basic');",['1106'],{encounter:'gepard'});
assert.equal(credits(phase,'defeat').length,0);
const dot=probe("dummies[1].arcana={owner:a.id,expires:5};enemyDamage(1,1e8,null,'dot',{damageOwner:b.id})",['1005','1106'],{encounter:'gepard'},{1005:{cone:{id:'24003',rank:1}}});
near(dot.actors[0].energy,4);near(dot.actors[1].energy,10);
assert.equal(credits(dot,'cone')[0].cone,'24003');
const overflow=probe("const m=spawnMemory('8007');m.charge=0;a.energy=108;energy(a,30);energy(a,10);a.observed=m.charge;",['1106','8007']);
near(overflow.actors[0].observed,.002);
assert.deepEqual(credits(overflow,'ability').map(e=>[e.actual,e.overflow]),[[2,28],[0,10]]);
for(const [id,amount,source] of [['1202',50,'ally-fixed'],['1217',22,'ally-percent'],['1313',40,'ally-percent']]){
  const r=probe("b.energy=data.characters[b.id].max_sp;ult(b)",['1106',id],{focus:'1106'},{1106:{energyRegen:1.2}});
  near(r.actors[0].energy,amount);assert.equal(credits(r,source)[0].provider,id);
}
for(const [id,capacity,cost] of [['1221',240,120],['1014',480,360]]){
  const r=probe("energy(a,1000);ult(a)",[id]);
  const e=events(r,'energy-use')[0];
  assert.deepEqual([e.before,e.cost,e.after],[capacity,cost,capacity-cost]);
}
const other=probe("for(const x of [b,c,d]){energy(x,5,'incoming');energy(x,50,'ally-fixed',a)}",['1106','1408','1308','1220']);
assert.deepEqual(events(other,'energy-alternate').map(e=>e.after-e.before),[0,1,0,0,0,0]);
function coneTest(id,cone,body){
  return probe(body,[id,'1101'],{},{[id]:{cone:{id:cone,rank:1},energyRegen:1.2}});
}
for(const [id,cone,trigger,value] of [['1009','20012','received',4],['1009','21004','attack',4],['1003','20013','skill',8]]){
  const r=coneTest(id,cone,`coneEnergy(a,'${trigger}');coneEnergy(a,'attack');coneEnergy(a,'skill');eventSerial++;coneEnergy(a,'${trigger}')`);
  assert.equal(credits(r,'cone').length,2);near(r.actors[0].energy,value*2.4);
}
assert.equal(credits(coneTest('1009','21004',"coneEnergy(a,'received')"),'cone').length,0);
near(coneTest('1217','20008','').actors[0].energy,7.2);
assert.equal(credits(coneTest('1217','21007',"finishSkill(a);finishSkill(a)"),'cone').length,4);
const exchange=coneTest('1217','21021',"b.energy=60;coneEnergy(a,'turn');b.energy=59;coneEnergy(a,'turn')");
assert.equal(credits(exchange,'cone').length,1);near(exchange.actors[1].energy,67);
const mixed=probe("a.squama=2;beginAction(a);ilBasic(a);",['1213','1312','1508','1306'],{initialSP:1},{1213:{policy:'skill'},1306:{novaflare:true}});
assert.deepEqual(events(mixed,'sp-cost').map(e=>e.payment),['squama','squama','sp']);
assert.deepEqual([mixed.sp,mixed.turnSPSpent,mixed.actors[1].resource,mixed.actors[1].energy,mixed.actors[2].gems,mixed.actors[3].freeSkill],[0,1,6,6,23,true]);
const virtual=probe("a.thrill=1;beginAction(a);spendSP('thrill');spendSP('free');sp=maxSP;gainSP(2,'refund')",['1501','1312','1508'],{initialSP:5});
assert.deepEqual(events(virtual,'sp-cost').map(e=>[e.cost,e.equivalent]),[[0,1],[0,0]]);
assert.equal(virtual.actors[1].resource,4);
assert.equal(virtual.actors[2].gems,23);
assert.equal(events(virtual,'sp-gain').at(-1).overflow,2);
assert.throws(()=>probe("beginAction(a);spendSP()"),/Недостаточно SP/);
const reserve=probe("sp=6;a.energy=110;ult(a);beginAction(b);spendSP();finishTurn(b)",['1306','1106'],{},{1306:{novaflare:true}});
assert.deepEqual([reserve.sp,reserve.actors[0].spReserve],[7,4]);
assert.equal(events(reserve,'sp-gain').at(-1).source,'reserve');
console.log('Verified energy attribution, thresholds, caps, overflow, cone triggers, SP payments and reserve.');

for(const stacks of [0,50]){
  const r=probe(`addBanger(a,${stacks});aha.punchline=5;ahaTurn();`,['1503','1513']);
  assert.deepEqual(events(r,'pearl-proc').map(e=>[e.actor,e.punchlineUsed]),[['1513',5]]);
}
const extra=probe("waveFervor(b,10);waveFervor(b,3);settleFinal();ahaTurn(5);",['1503','1513']);
assert.deepEqual(events(extra,'wave-skill').map(e=>[e.instant,e.punchlineUsed,e.fervorHits]),[[false,20,0],[true,5,13]]);
assert.equal(extra.events.filter(e=>e.label==='Прибой · расход Пыла'&&e.damage>0).length,13);
assert.equal(extra.actors[1].fervor,0);

const shielded=probe("a.energy=105;giveShield(a,'avenShield',{amount:2000,expires:5});enemyActionSequence(0,[{power:100}]);runUlts()");
assert.equal(shielded.actors[0].ults,1);
near(shielded.actors[0].currentHP,3000);
const frozen=probe("a.energy=105;enemyActionSequence(0,[{power:100}]);runUlts()",['1106'],{enemyDebuff:'freeze'});
assert.ok(credits(frozen,'incoming')[0].unlocked);
assert.equal(frozen.actors[0].ults,0);
const copies=probe("beginAction(a);copying=a;spendSP();energy(a,4);gainSP(1);copying=null;",['1106'],{initialSP:3});
assert.deepEqual([copies.sp,copies.turnSPSpent,copies.actors[0].energy],[3,0,0]);
const gear={equipment:{cavern:Array(4).fill('103'),planar:'324'}};
const wearers=probe("beginAction(a);spendSP();spendSP();spendSP()",['1106','1009'],{initialSP:3},{1106:gear,1009:gear});
assert.deepEqual(Array.from(wearers.actors,x=>JSON.stringify(x.eq).includes('livestream')),[true,false]);
const ex=probe("beginAction(a);for(let n=0;n<5;n++)spendSP();settleFinal();",['1106','1213'],{initialSP:5},{1213:{exEidolon:true}});
assert.equal(ex.actors[1].exSpent,0);
assert.ok(ex.actors[1].buffs.some(x=>x.key==='imbibitorEX'));
