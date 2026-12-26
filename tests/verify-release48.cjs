// HSR 4.8 production tables and hand-derived small scenarios. See docs/RELEASE-4.8.md.
const assert=require('node:assert/strict');
global.window=global;
for(const file of ['data/game-data','data/supplements','data/aha','src/database','src/optimizer-engine',
  'src/equipment-effects','src/team-engine','src/set-engine','src/relic-engine'])require('../'+file+'.js');
const D=HSR_DATA,T=HSR_TEAM,G=HSR_EQUIPMENT,O=HSR_OPT,R=HSR_RELIC;
const fixture=require('../scripts/fixtures/roster-4.8.json');
const ellen='1514',astra='1515';
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-7,x+' != '+y);
assert.equal(D.meta.game_version,'4.8');
assert.equal(D.meta.release_revision,fixture.revision);
for(const [table,ids] of [['characters',fixture.characters],['light_cones',fixture.cones],['relic_sets',fixture.sets]]){
  assert.deepEqual(Object.keys(D[table]).sort(),ids);
}
assert.equal(D.characters['1511'].skills.length,9);
assert.equal(D.characters['1511'].kit,undefined);
assert.equal(T.techniqueType('1511'),'domain');
assert.equal(R.archetype('1005',D),'dot');
assert.equal(T.techniqueType(ellen),'attack');
assert.equal(T.techniqueType(astra),'prepare');
assert.throws(()=>T.validatePrebattle([{id:ellen},{id:'1015'}]));
assert.throws(()=>G.validate({cavern:Array(4).fill('135'),planar:'301'},D));
for(const [id,path,element,speed] of [[ellen,'Warrior','Ice',96],[astra,'Shaman','Quantum',99]]){
  const c=D.characters[id];
  assert.equal(c.path,path);assert.equal(c.element,element);assert.equal(c.max_sp,240);
  assert.equal(T.defaults(id,D).baseSpeed,speed);
  assert.equal(c.ranks.length,6);assert.equal(c.skill_trees.length,18);
  for(const key of c.ranks)assert.ok(D.character_ranks[key].desc&&!D.character_ranks[key].desc.includes('#'));
  assert.ok(HSR.asset(c.preview,D).startsWith('https://i.gachabase.net/'));
}
const scenario={targets:1,cycles:1,initialSP:3,energyPercent:0,enemyLevel:0,toughness:0,seed:42,audit:true,allowPartial:true};
function profiles(ids,overrides={}){
  return Object.fromEntries(ids.map(id=>[id,{...T.defaults(id,D),hp:10000,atk:1000,baseAtk:500,crit:0,
    critDamage:0,speed:80,baseSpeed:80,policy:'auto',eidolon:0,...overrides[id]}]));
}
const fight=(ids,opt={},stats={})=>T.simulate(ids,profiles(ids,stats),{...scenario,...opt},D,true);
const events=(fight,kind)=>fight.events.filter(x=>x.kind===kind);
const hits=(fight,label)=>events(fight,'damage-calculation').filter(x=>x.attackLabel===label);

// 150 AV at SPD 80. The summon acts at 50/100/150. Ellen spends 3+2 points at AV 125.
// The mark multiplies Basic damage only. No SP return, no charge from the dive.
const solo=fight([ellen]);
assert.deepEqual(events(solo,'sharkboo').map(x=>x.time),[50,100,150]);
assert.deepEqual(events(solo,'dive').map(x=>[x.spent,x.bounces]),[[5,2]]);
assert.deepEqual(hits(solo,'Акулабу · бонус-атака').slice(0,9).map(x=>Math.round(x.calculated)),[300,300,300,300,300,300,300,300,3600]);
assert.deepEqual(hits(solo,'Погружение').map(x=>Math.round(x.calculated)),[1440,3360]);
near(solo.total,3*6000+(4000+2*2000)*1.2);
assert.equal(solo.finalSP,3);
assert.equal(solo.breakdown[0].resource,1);
assert.equal(solo.breakdown[0].energy,35);
const prep=fight([ellen,astra],{prebattle:[{id:ellen},{id:astra}]});
assert.equal(events(prep,'astra-skill')[0].sp,3);
near(events(prep,'astra-skill')[0].flatAtk,540);
assert.equal(events(prep,'dive')[0].spent,6);
assert.equal(events(prep,'dive')[0].time,100);
assert.equal(events(prep,'bite').filter(x=>x.advance>0).length,2);
assert.equal(hits(prep,'Пение, ниспадающая каденция').length,3);
const manual=fight([ellen],{targets:3},{[ellen]:{policy:'skill'}});
assert.equal(hits(manual,'Метель особого приготовления').length,5);
assert.equal(manual.finalSP,2);
const alone=fight([astra],{energyPercent:100},{[astra]:{speed:1}});
assert.equal(alone.breakdown[0].energy,45);
assert.equal(events(alone,'chain').length,0);
const e6=fight([astra],{energyPercent:100},{[astra]:{speed:1,eidolon:6}});
assert.equal(e6.breakdown[0].ults,2);
assert.equal(e6.breakdown[0].resource,10);
const zone=fight([astra,'1002'],{energyPercent:100},{[astra]:{eidolon:1,speed:1},'1002':{policy:'basic'}});
assert.equal(hits(zone,'Зона Астры Яо').length,1);
const direct=hits(zone,'Базовая атака').reduce((s,x)=>s+x.effectiveDamage,0);
assert.ok(direct>0);
near(events(zone,'true-damage-calculation')[0].requestedDamage,.24*direct);

// A controlled partner is cleansed before starting the automatic actions.
// Both ults can open at AV 0. Check order, free dives and extra-turn ownership.
for(const [frozen,expected] of [
  [ellen,['151510','151412','151410','151410','151512']],
  [astra,['151410','151512','151510','151412','151410']]
]){
  const duo=fight([ellen,astra],{energyPercent:100,initialDebuffs:[{id:frozen,kind:'freeze',turns:1,value:0}]});
  assert.deepEqual(events(duo,'chain').filter(x=>x.time===0).map(x=>x.skillId),expected);
  assert.ok(events(duo,'cleanse')[0].eventId<events(duo,'chain')[0].eventId);
  assert.deepEqual(events(duo,'dive').filter(x=>x.linked).map(x=>[x.spent,x.bounces]),[[0,3],[0,3]]);
  assert.deepEqual(events(duo,'extra-turn').map(x=>x.actor),[astra]);
  assert.ok(events(duo,'bite').every(x=>x.after>=0&&x.after<=6));
}
const locked=fight([ellen,astra],{energyPercent:100,initialDebuffs:[{id:ellen,kind:'freeze',turns:2,value:0,removable:false}]});
assert.equal(events(locked,'chain').length,0);
assert.equal(events(locked,'sharkboo').length,0);
const immediate=fight([ellen],{},{[ellen]:{eidolon:2}});
assert.equal(events(immediate,'sharkboo').filter(x=>x.immediate).length,1);
assert.ok(events(fight([ellen],{energyPercent:100},{[ellen]:{eidolon:6}}),'extra-turn').some(x=>x.actor===ellen));

for(const rank of [3,4,5,6]){
  const ice=fight([ellen],{energyPercent:100,enemyLevel:80},{[ellen]:{eidolon:rank}});
  near(hits(ice,'Акулабу · бонус-атака')[8].coefficient,6.6*.6);
  near(hits(ice,'Погружение')[0].factors.defense,1/(2-(rank>=4?.24:0)));
  near(hits(ice,'Погружение')[0].coefficient,(rank>=5?4.4:4)*.3);
  const song=fight([astra],{energyPercent:100,prebattle:[{id:astra}]},{[astra]:{eidolon:rank}});
  const ults=hits(song,'Звёздная ночь на бис');
  assert.equal(ults.length,rank===6?2:1);
  near(ults[0].coefficient,(rank>=5?3.52:3.2)*(rank>=4?2:1));
  near(hits(song,'Пение, ниспадающая каденция')[0].coefficient,(rank>=5?1.76:1.6)*(rank>=4?1.6:1)*.3);
}
near(D.relic_sub_affixes['5'].affixes['1'].base,33.87004);
near(D.relic_sub_affixes['5'].affixes['1'].step,4.233755);
const equip=(id,cone,rank)=>G.coneProfile(id,T.defaults(id,D),{id:cone,rank},{},D);
for(let rank=1;rank<=5;rank++){
  const n=rank-1,ice=equip(ellen,'23066',rank),song=equip(astra,'23067',rank);
  near(ice.energyRegen,1.12+.02*n);near(ice.critDamage,.74+.04*n);
  near(song.atk/song.baseAtk,1.36+.09*n);
  const x=fight([ellen],{energyPercent:100,enemyLevel:80},{[ellen]:ice});
  near(hits(x,'Добро пожаловать в ледниковый период')[0].factors.defense,1/(2-.12-.02*n));
  near(hits(x,'Акулабу · бонус-атака')[0].factors.defense,.5);
  const dive=hits(x,'Погружение')[0];
  near(dive.stats.atk,ice.baseAtk*(1.2+.03*n));
  near(dive.factors.defense,1/(2-.24-.04*n));
  const y=fight([astra,'1002'],{energyPercent:100},{[astra]:{...song,policy:'basic'}});
  assert.deepEqual(events(y,'advance').filter(x=>x.advance===.24).map(x=>x.recipient),[astra,'1002']);
  near(hits(y,'Пируэт, биение нот')[0].stats.critDamage,.9+.1*n);
  near(hits(y,'Пируэт, биение нот')[0].time,7600/99);
}
assert.throws(()=>equip(ellen,'23067',1));
assert.throws(()=>equip(astra,'23066',1));
for(const [other,cone] of [['1205','23066'],['1309','23067']])assert.equal(equip(other,cone,1).cone.id,cone);
const ids=[ellen,astra,'1106','1217'];
const p=Object.fromEntries(ids.map(id=>[id,O.farmReference(id,R.archetype(id,D),D).profile]));
const scene={...scenario,focus:ellen,energyPercent:100,targets:3,toughness:120,cycles:2};
const input=T.battleInput(ids,p,scene,D);
assert.equal(input.battleVersion,'55');
assert.equal(input.dataVersion,'universesolver-catalog-4.8');
const replay=T.replayBattle(JSON.parse(JSON.stringify(input)),D);
assert.deepEqual(replay.events,T.simulate(ids,p,scene,D,true).events);
assert.throws(()=>T.replayBattle({...input,battleVersion:'51'},D));
near(T.createSearch(ids.slice(0,3),[ids[3]],p,scene,D).step(1).top[0].total,replay.total);
near(replay.total,replay.events.reduce((s,x)=>s+x.damage,0));
console.log('Release 4.8 catalog, packets, summons, both link orders, E0–E6, cones S1–5, search and replay verified.');
