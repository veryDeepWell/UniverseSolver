// Section 13.06. Follow-up triggers, mark consumption and rank boundaries.
const assert=require('node:assert/strict');
const {T,D,scene,boss,probe,near,samples,hits}=require('./roster-probe.cjs');
function check(r,expected){
  const values=samples(r).flat();
  assert.equal(values.length,expected.length);
  expected.forEach((v,i)=>near(values[i],v));
}
// Each target crossing half HP grants a layer, even before a queued spin resolves.
for(const eidolon of [1,2])for(const initial of [0,3]){
  const r=probe(`
    if(${initial})a.hertaCritStacks=${initial};
    const start=stat(a).crit;
    for(const i of [1,2,0]){
      enemyDamage(i,dummies[i].hp/2-1,b,'basic');
      enemyDamage(i,1,b,'basic');enemyDamage(i,1,b,'basic');
      snap(a.hertaSpins,stat(a).crit-start);
    }
    hertaFollow(a);settleFinal();
  `,['1013','1106'],boss,{1013:{eidolon}});
  check(r,[1,2,3].flatMap(n=>[n,eidolon===2?.03*Math.min(n,5-initial):0]));
  assert.equal(hits(r).filter(h=>h.attackLabel==='Герта · вращение').length,9);
}
// Clara keeps Svarog's mark for the second skill only at E1.
for(const eidolon of [0,1]){
  const r=probe('dummies[0].svarogMark=true;castRegularSkill(a);castRegularSkill(a);',
    ['1107'],{initialSP:3},{1107:{eidolon}});
  assert.equal(hits(r).filter(h=>h.attackLabel==='Метка Сварога · навык').length,1+eidolon);
}
// Jade's Debt Collector counts distinct targets.
for(const n of [1,2,3])for(const eidolon of [0,1]){
  const r=probe(`
    a.debtor=b.id;a.debtUntil=a.turn+3;beginAction(b);hit(b,1,allTargets(),'test');
    afterAttack(b,false,'basic');snap(a.jadeCharges);
  `,['1314','1106'],{targets:n},{1314:{eidolon}});
  check(r,[eidolon?3:n]);
}
// Dr. Ratio gets four initial stacks, each worth 2.5% CR and 5% CD.
for(const eidolon of [0,1]){
  check(probe('snap(a.ratioStacks,stat(a).crit,stat(a).critDamage-a.s.critDamage);',
    ['1305'],{},{1305:{eidolon}}),[4*eidolon,.1*eidolon,.2*eidolon]);
}
// Xueyi consumes six rather than eight Karma at E6.
for(const eidolon of [5,6]){
  check(probe(`
    a.karma=6;beginAction(b);hit(b,1,[0],'test');afterAttack(b,false,'basic');settleFinal();
    snap(a.followups,a.karma);
  `,['1214','1106'],{},{1214:{eidolon}}),eidolon===6?[1,0]:[0,6]);
}
// Himeko and Feixiao gain speed from their own follow-ups.
for(const [id,rank,rate,body] of [
  ['1003',1,.2,"a.himekoCharges=3;beginAction(b);hit(b,1,[0],'test');afterAttack(b,false,'basic');"],
  ['1220',4,.08,"feixiaoFollow(a);"]
])for(const eidolon of [rank-1,rank]){
  const r=probe("const start=stat(a).speed;"+body+"settleFinal();snap(a.followups,(stat(a).speed-start)/a.s.baseSpeed);",
    [id,'1106'],{},{[id]:{eidolon,baseSpeed:100}});
  check(r,[1,eidolon===rank?rate:0]);
}
// Numby's enhanced attack budget after Topaz's ultimate.
for(const eidolon of [5,6])check(probe('ult(a);snap(numby.enhanced);',
  ['1112'],{energyPercent:100},{1112:{eidolon}}),[eidolon===6?3:2]);
// Aventurine E1 refreshes the party shield and grants CRIT DMG to its recipient.
for(const eidolon of [0,1]){
  const r=probe(`
    b.avenShield=null;const start=stat(b).critDamage;ult(a);
    snap(b.avenShield?.amount||0,stat(b).critDamage-start);
  `,['1304','1106'],{energyPercent:100},{1304:{eidolon}});
  check(r,[eidolon?320:0,eidolon?.2:0]);
}
// Jing Yuan E2 boosts the next basic attack after Lightning-Lord acts.
for(const eidolon of [1,2]){
  const r=probe(`
    a.actionKind='basic';hit(a,1,[0],'before');lordTurn();
    beginAction(a);a.actionKind='basic';hit(a,1,[0],'after');
  `,['1204'],{},{1204:{eidolon}});
  const factor=label=>hits(r).find(h=>h.attackLabel===label).factors.damageBoost;
  near(factor('after')-factor('before'),eidolon===2?.2:0);
}
// Exercise every form on both sides of each rank boundary in full encounters.
for(const ids of [
  ['1013','1003','1314','1304'],['1220','1112','1305','1304'],
  ['1107','1214','1204','1304'],['1314','1107','1013','1112'],
  ['1204','1003','1214','1220'],['1305','1112','1314','1304']
])for(let eidolon=0;eidolon<=6;eidolon++){
  const profiles=Object.fromEntries(ids.map(id=>[id,{...T.defaults(id,D),eidolon}]));
  const fight=T.simulate(ids,profiles,{...scene,...boss,enemyHP:180000,initialSP:3,cycles:3,energyPercent:50,toughness:60},D,true);
  assert.ok(fight.total>0);
  near(fight.total,fight.breakdown.reduce((n,a)=>n+a.damage,0));
}
console.log('Section 13.06 verified: ten follow-up units and 42 fights.');
