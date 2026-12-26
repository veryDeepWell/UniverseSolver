// Section 08. Probe isolated action boundaries without advancing the combat clock.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
global.window=global;for(let f of ['data/game-data','data/supplements','data/aha','src/equipment-effects','src/team-engine'])require('../'+f);const T=HSR_TEAM,D=HSR_DATA;
const controls=require('../data/mechanics-evidence.json').controls;
const expected=id=>controls.find(c=>c.id==='INCOMING-'+id).expected;
const source=fs.readFileSync(require.resolve('../src/team-engine'),'utf8');
const marker='const initialStats=Object.fromEntries(actors.map(a=>[a.id,stat(a)]));runUlts();';
const scene={targets:1,cycles:1,enemyLevel:80,toughness:0,initialSP:0,energyPercent:0,seed:42,audit:true,allowPartial:true};
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
function probe(body,ids=['1106'],options={},profiles={}){
  const c={HSR_DATA,HSR_SUPPLEMENTS,HSR_EQUIPMENT,HSR_ENCOUNTERS,HSR_INCOMING:global.HSR_INCOMING};c.window=c;
  const injected="const [a,b,c,d]=actors;"+body+";return {events,actors,initialStats,breakdown:[],memories:[]};";
  assert.ok(source.includes(marker));
  vm.runInNewContext(source.replace(marker,marker.replace('runUlts();',injected)),c);
  const p=Object.fromEntries(ids.map(id=>[id,{...T.defaults(id,D),hp:1000,baseHP:1000,def:0,baseDef:0,atk:1000,baseAtk:500,crit:0,speed:30,policy:'basic',...profiles[id]}]));
  return c.HSR_TEAM.simulate(ids,p,{...scene,...options},D,true);
}
const events=(r,kind)=>Array.from(r.events.filter(e=>e.kind===kind));
const hit=power=>"trainingAttack(0,{name:'Test',power:"+power+"});";
const area=power=>"trainingAttack(0,{name:'AoE',area:true,power:"+power+"});";
const base=probe(hit(1000),['1106'],{},{1106:{def:1000}});
near(base.actors[0].currentHP,500);
const multi=probe("a.shield={amount:200,expires:3};a.marchShield={amount:400,expires:2};"+hit(600),['1106'],{incomingHits:3});
assert.deepEqual(events(multi,'incoming').map(e=>e.hpLoss),[0,0,200]);
near(multi.actors[0].currentHP,800);
const costly=probe("a.shield={amount:300,expires:3};loseHP(a,1500);");
near(costly.actors[0].currentHP,1);
near(costly.actors[0].shield.amount,300);
const scaled=probe(hit(2150),['1106'],{enemyLevel:95},{1106:{hp:3000,def:1000}});
near(scaled.actors[0].currentHP,expected('DEF-95').hp); // 2150 * 1150 / (1000+1150)

// Independent arithmetic, sealed input, active profiles and elemental fallback.
const rules=T.incomingRules,layers=Object.freeze([100,500]);
const packet=rules.hit({power:2000,level:80,defense:1000,resistance:.3,penetration:.1,
  reductions:[.1,.2],vulnerability:.25,layers});
near(packet.damage,720);near(packet.blocked,500);near(packet.remaining,220);
assert.deepEqual(packet.layers,[0,0]);assert.deepEqual(layers,[100,500]);
assert.throws(()=>rules.hit({power:10,level:80,defense:0,layers:[-1]}));
near(rules.hit({power:100,level:80,defense:0,resistance:0,penetration:2}).damage,200);
const elemental=probe(hit(1000),['1106'],{incomingElement:'Ice',incomingResistance:.1,incomingReduction:.1,incomingPenetration:.05,incomingVulnerability:.2},
  {1106:{incomingResistances:{Ice:.25},incomingReduction:.2}});
near(elemental.actors[0].currentHP,308.8);
assert.equal(events(elemental,'incoming')[0].element,'Ice');
for(const extra of [{incomingArea:1},{castoriceOwned:'yes'},{incomingPower:-1},{incomingElement:'Bad'},{incomingResistance:1},{incomingVulnerability:-1},{incomingReduction:NaN},{incomingPenetration:3}])
  assert.throws(()=>T.validateScenario({...scene,...extra}));
assert.throws(()=>T.validateStats({...T.defaults('1106',D),incomingResistances:{Ice:1}}));

// Every layer absorbs independently. Check the last point and expiration on the recipient.
const shielded=probe("giveShield(a,'shield',{amount:500,expires:1});"+hit(500));
assert.equal(shielded.actors[0].shield,null);near(shielded.actors[0].energy,5);
near(events(shielded,'incoming')[0].blocked,500);near(events(shielded,'incoming')[0].hpLoss,0);
assert.equal(events(shielded,'hp-loss').length,0);
assert.equal(events(shielded,'shield-end')[0].reason,'broken');
const ttl=probe("for(const key of incomingRules.shields)giveShield(a,key,{amount:400,expires:1});a.turn=1;a.extraTurnActive=true;endRecipientEffects(a);a.extraTurnActive=false;"+hit(100)+"endRecipientEffects(a);");
assert.equal(events(ttl,'incoming')[0].shields.length,6);
assert.equal(events(ttl,'shield-end').filter(e=>e.reason==='expired').length,6);
const stack=probe("a.turn=1;aventShield(a);aventShield(a);",['1304'],{},{1304:{def:1000}});
near(stack.actors[0].avenShield.amount,expected('WAGER').cap);assert.equal(stack.actors[0].avenShield.expires,4);
const wager=probe(area(200),['1106','1304'],{incomingHits:3});
near(wager.actors[1].blindBet,expected('WAGER').blindBet);near(wager.actors[0].energy,5);near(wager.actors[1].energy,5);
assert.equal(events(wager,'incoming').length,6);
const counters=probe("giveShield(b,'shield',{amount:1000,expires:2});"+area(100)+"settleFinal();",['1107','1001'],{incomingHits:3});
assert.deepEqual(Array.from(counters.actors,a=>a.followups),[1,1]);
near(events(costly,'hp-cost')[0].hpLoss,999);
const healed=probe('loseHP(a,150);heal(a,250);');
near(events(healed,'healing')[0].effectiveHealing,150);near(events(healed,'healing')[0].overheal,100);

const matrix="b.matrixUntil=3;b.matrixHP=0;";
const split=probe("choose=()=>0;"+matrix+hit(1000),['1106','1208'],{},{1208:{def:1000}});
near(split.actors[0].currentHP,expected('MATRIX').targetHP);near(split.actors[1].currentHP,expected('MATRIX').fuHP);
near(split.actors[0].energy,5);near(split.actors[1].energy,0);
near(events(split,'redirected')[0].power,650);
const e2=probe(matrix+area(10000),['1106','1208'],{incomingHits:3},{1208:{eidolon:2}});
assert.deepEqual(Array.from(e2.actors,a=>a.currentHP),[700,700]);
assert.equal(events(e2,'revive').length,2);
assert.ok(e2.events.findIndex(e=>e.kind==='revive')>e2.events.map(e=>e.kind).lastIndexOf('incoming'));
assert.equal(events(probe(matrix+area(10000)+area(10000),['1106','1208'],{},{1208:{eidolon:2}}),'ally-defeated').length,2);

// Resolve self, limited party rescues and the shared cocoon in distinct stages.
for(const ids of [['1106','1104','1211','1105'],['1104','1106','1211','1105']]){
  const stages=probe(area(2000),ids,{castoriceOwned:true},{1211:{hp:3000}});
  assert.deepEqual(events(stages,'revive').map(e=>[e.actor,e.recipient]),[['1104','1104'],['1211','1106']]);
  assert.deepEqual(events(stages,'mooncocoon').map(e=>e.recipient),['1105']);
}
const dispelled=probe("choose=()=>0;a.debuffs=[{kind:'healingBlock',expires:2}];"+hit(2000),['1106','1211']);
near(dispelled.actors[0].currentHP,660);
const blocked=probe("choose=()=>0;a.debuffs=[{kind:'healingBlock',expires:2,removable:false}];"+hit(2000),['1106','1211']);
assert.equal(events(blocked,'revive').length,0);assert.ok(blocked.actors[0].defeated);
const frozen=probe("choose=()=>0;b.debuffs=[{kind:'freeze',expires:2}];"+hit(2000),['1106','1211']);
assert.ok(frozen.actors[0].defeated);
for(const novaflare of [false,true]){
  const hh=probe("b.divineUntil=2;"+area(2000),['1106','1217'],{},{1217:{eidolon:2,novaflare}});
  assert.deepEqual(Array.from(hh.actors,a=>a.currentHP),[500,500]);near(hh.actors[1].divineUntil,0);
}
const mydei=probe("a.vendetta=true;a.vendettaHP=500;"+hit(5000).repeat(4),['1404']);
assert.equal(events(mydei,'revive').length,4);assert.equal(mydei.actors[0].vendetta,false);
near(mydei.actors[0].currentHP,750); // HealHP before exiting Vendetta.
const owned={castoriceOwned:true};
const moon=probe(area(2000),['1106','1407'],{incomingHits:3});
assert.deepEqual(Array.from(moon.actors,a=>a.currentHP),expected('MOON').hp);
assert.equal(events(moon,'mooncocoon').length,2);
const saved=probe(area(2000)+"heal(a,10);giveShield(b,'trailShield',{amount:1,expires:1});",['1106','1105'],owned);
assert.deepEqual(events(saved,'moon-end').map(e=>e.reason),['healing','shield']);
const expired=probe(hit(2000)+"playTurn(a);playTurn(a);",['1106'],owned);
assert.equal(expired.actors[0].normal,1);assert.ok(expired.actors[0].defeated);
const once=probe(hit(2000)+"heal(a,10);"+hit(2000),['1106'],owned);
assert.ok(once.actors[0].defeated);assert.equal(events(once,'mooncocoon').length,1);
const record=T.battleInput(['1106'],{1106:{...T.defaults('1106',D),speed:30}},{...scene,enemyAttacks:'training',incomingPower:1e6},D);
const replay=T.replayBattle(record,D);
assert.ok(replay.breakdown[0].defeated);near(replay.breakdown[0].currentHP,0);
const original=rules.hit;
try{
  rules.hit=input=>original(input);
  assert.throws(()=>T.replayBattle(record,D),/правил|отпечат|совместим|измен/i);
}finally{rules.hit=original;}
console.log('Verified incoming damage, shields, redirects, healing, area responses, rescue ordering, Mooncocoon and replay identity.');
