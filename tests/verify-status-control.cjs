// Section 07 controls: independent chance arithmetic, removal eligibility,
// actual skill dispels and reaction eligibility. Not an exhaustive kit audit.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
global.window=global;
for(const f of ['data/game-data','data/supplements','data/aha','equipment-effects','team-engine'])require((f.startsWith('data/')?'../':'../src/')+f+'.js');
const T=HSR_TEAM,R=T.statusRules,D=HSR_DATA;
const source=fs.readFileSync(path.join(__dirname,'../src/team-engine.js'),'utf8');
const marker='const initialStats=Object.fromEntries(actors.map(a=>[a.id,stat(a)]));runUlts();';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
function probe(body,{ids=['1106'],scenario={},profiles={}}={}){
  assert.ok(source.includes(marker));const c={HSR_DATA:D,HSR_SUPPLEMENTS,HSR_EQUIPMENT,HSR_ENCOUNTERS,HSR_INCOMING};c.window=c;vm.createContext(c);
  vm.runInContext(source.replace(marker,marker.replace('runUlts();',"const a=actors[0];beginAction(a);a.actionKind='skill';"+body+";record(a,'Status fixture end',0,'probe');runUlts();")),c);
  // No natural turn in 150 AV, even after Freeze. Imprisonment still leaves positive SPD.
  const p=Object.fromEntries(ids.map(id=>[id,{...T.defaults(id,D),speed:30,hp:100000,baseHP:1000,atk:1000,baseAtk:500,crit:0,effectHit:0,policy:'basic',...profiles[id]}]));
  const result=c.HSR_TEAM.simulate(ids,p,{focus:ids[0],targets:1,cycles:1,enemyLevel:80,toughness:0,initialSP:3,energyPercent:0,seed:42,audit:true,allowPartial:true,...scenario},D,true);
  const end=result.events.findIndex(e=>e.label==='Status fixture end');assert.ok(end>=0);return result.events.slice(0,end);
}
const find=(events,label)=>{const x=events.find(e=>e.label===label);assert.ok(x,label);return x;};
near(R.chance(1.5,.2,.4,.5,.25),.405);
near(R.chance(9,0,1),0);near(R.chance(9,0,0),1);
for(const [ids,ehr,expected] of [[['1002'],0,.48],[['1106'],.1,.528],[['1002','1106'],.1,.528]]){
  const probability=probe("record(a,'Chances',0,'probe',null,{ehr:stat(a).effectHit,f:effectChance(a,2,0,'freeze'),normal:effectChance(a,2,0),other:effectChance(a,2,1,'freeze')});",{ids,scenario:{targets:2,enemyStatusProfiles:[{effectRes:.4,controlRes:.5,statusRes:{freeze:.2}},{effectRes:0,immunities:['control']}]}});
  const result=find(probability,'Chances');
  near(result.ehr,ehr);near(result.f,expected);near(result.normal,1);near(result.other,0);
}
const slowed=probe("a.debuffs=[{kind:'imprisonment',value:.1,expires:2}];record(a,'Slowed',0,'probe',null,{spd:stat(a).speed});",{profiles:{'1106':{baseSpeed:100}}});
near(find(slowed,'Slowed').spd,20);
const immunity=probe("record(a,'Immune',0,'probe',null,{chance:effectChance(a,100,0,'burn')});",{scenario:{enemyStatusProfiles:[{immunities:['burn']}]}});
assert.equal(find(immunity,'Immune').chance,0);
for(const kind of R.controls){
  const e=probe("a.debuffs=[{kind:'"+kind+"',value:0,expires:2}];record(a,'Controlled',0,'probe',null,{blocked:controlled(a)});queueTriggered('Blocked fixture',a,()=>record(a,'Must not execute'));settleFinal();");
  assert.equal(find(e,'Controlled').blocked,true);assert.ok(!e.some(x=>x.label==='Must not execute'));
}
const cleansing=probe("a.debuffs=[{kind:'freeze',expires:2,value:0},{kind:'atkDown',expires:2,value:.2},{kind:'mark',expires:2,value:0,removable:false}];const first=cleanse(a,a);record(a,'First cleanse',0,'probe',null,{removed:first,blocked:controlled(a),count:allyDebuffs(a).length});cleanse(a,a,99);record(a,'Locked remains',0,'probe',null,{kinds:allyDebuffs(a).map(d=>d.kind)});");
assert.equal(find(cleansing,'First cleanse').removed,1);assert.equal(find(cleansing,'First cleanse').blocked,false);assert.equal(find(cleansing,'First cleanse').count,2);
assert.deepEqual(Array.from(find(cleansing,'Locked remains').kinds),['mark']);
const ccOnly=probe("a.debuffs=[{kind:'imprisonment',expires:2,value:.1},{kind:'atkDown',expires:2,value:.2},{kind:'freeze',expires:2,value:0,removable:false}];cleanseControl(a,a);record(a,'Control cleanse',0,'probe',null,{kinds:allyDebuffs(a).map(d=>d.kind)});");
assert.deepEqual(Array.from(find(ccOnly,'Control cleanse').kinds),['atkDown','freeze']);
// User-confirmed selection: a locked control cannot hide the newest ordinary
// removable debuff, and an even newer locked mark must be skipped too.
const ordinaryLifo=probe("a.debuffs=[{kind:'freeze',value:0,expires:2,removable:false},{kind:'atkDown',value:.1,expires:2},{kind:'defDown',value:.2,expires:2},{kind:'mark',value:0,expires:2,removable:false}];const n=cleanse(a,a);record(a,'Ordinary LIFO',0,'probe',null,{removed:n,kinds:allyDebuffs(a).map(d=>d.kind)});");
assert.equal(find(ordinaryLifo,'Ordinary LIFO').removed,1);
assert.deepEqual(Array.from(find(ordinaryLifo,'Ordinary LIFO').kinds),['freeze','atkDown','mark']);
const recovery=probe("a.turn=1;a.debuffs=[{kind:'imprisonment',expires:1,value:.1}];const imprisoned=controlled(a),skip=controlTurn(a);record(a,'Recovered',0,'probe',null,{imprisoned,skip,blocked:controlled(a)});");
assert.equal(find(recovery,'Recovered').imprisoned,true);assert.equal(find(recovery,'Recovered').skip,false);assert.equal(find(recovery,'Recovered').blocked,false);
const frozen=probe("a.turn=1;a.distance=10000;a.debuffs=[{kind:'freeze',expires:1,value:0}];const skipped=controlTurn(a);record(a,'Frozen',0,'probe',null,{skipped,distance:a.distance});");
assert.equal(find(frozen,'Frozen').skipped,true);assert.equal(find(frozen,'Frozen').distance,5000);
// A removable defensive buff affects this hit until the actual skill dispels it.
const defensive={kind:'defenseBonus',value:1,turns:2,dispellable:true};
for(const id of ['1106','1111','1203']){
  const e=probe("if(a.id==='1203')ult(a);else if(a.id==='1111'){a.s.policy='skill';breakRegular(a);}else castRegularSkill(a);",{ids:[id],scenario:{enemyStatusProfiles:[{buffs:[defensive]}]}});
  const removed=e.findIndex(x=>x.kind==='dispel'),damage=e.findIndex(x=>x.kind==='damage-calculation');assert.ok(removed>=0&&damage>removed,id);
}
const protectedBuff=probe("const n=dispelEnemy(a,0,99);record(a,'Dispel result',0,'probe',null,{removed:n,kinds:dummies[0].buffs.map(b=>b.kind)});",{scenario:{enemyStatusProfiles:[{buffs:[{kind:'mitigation',value:.5,turns:2,dispellable:false},defensive]}]}});
assert.equal(find(protectedBuff,'Dispel result').removed,1);assert.deepEqual(Array.from(find(protectedBuff,'Dispel result').kinds),['mitigation']);
// Each real dispel must remove the newest removable buff, skipping a locked
// entry above it and leaving the older removable buff untouched.
for(const id of ['1106','1111','1203']){
  const e=probe("if(a.id==='1203')ult(a);else if(a.id==='1111'){a.s.policy='skill';breakRegular(a);}else castRegularSkill(a);record(a,'Buff LIFO',0,'probe',null,{kinds:dummies[0].buffs.map(b=>b.kind)});",{ids:[id],scenario:{enemyStatusProfiles:[{buffs:[{kind:'attackPct',value:.2,turns:2},{kind:'mitigation',value:.5,turns:2},{kind:'speedPct',value:.3,turns:2,dispellable:false}]}]}});
  assert.equal(e.find(x=>x.kind==='dispel').buffKind,'mitigation',id);
  assert.deepEqual(Array.from(find(e,'Buff LIFO').kinds),['attackPct','speedPct'],id);
}
// 1000 ATK at equal levels: DEF bonus +100% gives 1000/3; the
// independent 50% mitigation halves it. Removing DEF gives 250 instead.
const mitigation=probe("hit(a,1,[0],'Before dispel',{toughness:0});dispelEnemy(a,0);hit(a,1,[0],'After dispel',{toughness:0});",{scenario:{enemyStatusProfiles:[{buffs:[{kind:'mitigation',value:.5,turns:2,dispellable:false},defensive]}]}});
near(mitigation.find(e=>e.kind==='damage-calculation'&&e.attackLabel==='Before dispel').calculated,1000/6);
near(mitigation.find(e=>e.kind==='damage-calculation'&&e.attackLabel==='After dispel').calculated,250);
const expiry=probe("enemyTurn(0);record(a,'First enemy turn',0,'probe',null,{count:dummies[0].buffs.length});enemyTurn(0);record(a,'Second enemy turn',0,'probe',null,{count:dummies[0].buffs.length});",{scenario:{enemyStatusProfiles:[{buffs:[defensive]}]}});
assert.equal(find(expiry,'First enemy turn').count,1);assert.equal(find(expiry,'Second enemy turn').count,0);
const healing=probe("a.currentHP=100;a.debuffs=[{kind:'healingBlock',value:0,expires:2}];heal(a,1000);record(a,'Blocked heal',0,'probe',null,{hp:a.currentHP});cleanse(a,a);heal(a,1000);record(a,'Allowed heal',0,'probe',null,{hp:a.currentHP});");
assert.equal(find(healing,'Blocked heal').hp,100);assert.equal(find(healing,'Allowed heal').hp,1100);
const dot=probe("a.debuffs=[{kind:'burn',value:0,expires:2,power:1000}];const before=a.currentHP;tickAllyDots(a);record(a,'DoT state',0,'probe',null,{counter:a.followups||0,lost:before-a.currentHP});",{profiles:{'1106':{def:1000}}});
assert.ok(dot.some(e=>e.kind==='incoming'));assert.equal(find(dot,'DoT state').counter,0);near(find(dot,'DoT state').lost,500);
const allyImmune=probe("const applied=inflictAllyDebuff(a,'freeze');record(a,'Ally immunity',0,'probe',null,{applied,blocked:controlled(a)});",{scenario:{allyStatusProfiles:{'1106':{immunities:['control']}}}});
assert.equal(find(allyImmune,'Ally immunity').applied,false);assert.equal(find(allyImmune,'Ally immunity').blocked,false);
const noUlt=probe("a.debuffs=[{kind:'imprisonment',value:.1,expires:2}];a.energy=DUMMY_MAX;runUlts();record(a,'Blocked ultimate',0,'probe',null,{used:a.ults});".replace('DUMMY_MAX',String(D.characters['1106'].max_sp)));
assert.equal(find(noUlt,'Blocked ultimate').used,0);
const schema={targets:1,cycles:1,initialSP:0,energyPercent:0,seed:42};
for(const invalid of [{enemyStatusProfiles:[{controlRes:1.1}]},{enemyStatusProfiles:[{immunities:['fiction']}]},{enemyStatusProfiles:[{buffs:[{...defensive,dispellable:'no'}]}]},{initialDebuffs:[{id:'1106',kind:'dominated',value:0,turns:1}]},{initialDebuffs:[{id:'1106',kind:'burn',value:0,turns:1}]}])assert.throws(()=>T.validateScenario({...schema,...invalid}));
console.log('Section 07 status/control foundation controls complete');
