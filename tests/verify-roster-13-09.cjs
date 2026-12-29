// Section 13.09. E1 damage, targeting, memosprite support and resources.
const assert=require('node:assert/strict');
const {T,D,scene,boss,probe,near,hits,samples}=require('./roster-probe.cjs');
function check(r,expected){
  const values=samples(r).flat();
  assert.equal(values.length,expected.length);
  expected.forEach((v,i)=>near(values[i],v));
}
function run(id,eidolon,body,options={},allies=['1106']){
  return probe(body,[id,...allies],options,{[id]:{eidolon,baseSpeed:100,policy:'skill'}});
}
// Phainon's conversion grows on actual defeats, even before transforming.
// A boss phase change and a second hit on a fallen minion grant nothing.
for(const e of [0,1]){
  const r=run('1408',e,`
    snap(phainonSpeed(a));enemyDamage(1,1e9,b,'skill');snap(phainonSpeed(a));
    enemyDamage(1,1e9,b,'skill');enemyDamage(0,1e9,b,'skill');snap(phainonSpeed(a));
    a.phainonE1Kills=11;enemyDamage(2,1e9,b,'skill');snap(phainonSpeed(a));
    a.phainonE1Kills=13;snap(phainonSpeed(a));
  `,boss);
  check(r,e?[66,67.5,67.5,84,84]:[60,60,60,60,60]);
}
// Castorice: evaluate HP per target before each hit, including exact thresholds.
// A target starting one point above a threshold crosses it between joint hits.
for(const e of [0,1])for(const hp of [80001,80000,50001,50000]){
  const r=run('1407',e,`
    dummies[0].hp=${hp};spawnMemory(a.id);regular(a);
  `,{...boss,enemyHP:100000});
  const joint=hits(r).filter(h=>h.targets[0]===0);
  assert.equal(joint.length,2);
  near(joint[0].factors.originalMultiplier,!e||hp>80000?1:hp>50000?1.2:1.4);
  near(joint[1].factors.originalMultiplier,!e?1:hp>60000?1.2:1.4);
  for(const h of hits(r).filter(h=>h.targets[0]!==0))near(h.factors.originalMultiplier,1);
}
{
  const r=run('1407',1,`
    dummies[0].hp=50000;dummies[1].hp=dummies[2].hp=0;
    regular(a);const m=spawnMemory(a.id);memoryTurn(m);
  `,boss);
  const packets=hits(r);
  near(packets[0].factors.originalMultiplier,1);
  assert.equal(packets.filter(h=>h.attackLabel.includes('дыхание')).length,4);
  assert.equal(packets.filter(h=>h.attackLabel.includes('завершение')).length,6);
  for(const h of packets.slice(1))near(h.factors.originalMultiplier,1.4);
}
// Evernight counts the living enemies at the start of each packet.
{
  const r=run('1413',1,`
    const m=spawnMemory(b.id);
    for(const i of [null,1,2]){
      if(i!==null)dummies[i].hp=0;
      memoHit(m,1,[0],'count');
    }
    defeat(a,'test');memoHit(m,1,[0],'after');
  `,boss,['1407']);
  assert.deepEqual(hits(r).map(h=>h.factors.evernightE1),[1.25,1.3,1.5,1]);
  const four=run('1413',1,"memoHit(spawnMemory(b.id),1,[0],'four');",{targets:4},['1407']);
  near(hits(four)[0].factors.evernightE1,1.2);
}
// Mem Support expires for both the owner and the spirit.
for(const e of [0,1]){
  const r=run('8007',e,`
    const m=spawnMemory(b.id),mem=spawnMemory(a.id);mem.charge=1;memoryTurn(mem);
    snap(stat(b).crit,memoStat(m).crit);b.turn+=4;snap(stat(b).crit,memoStat(m).crit);
  `,{},['1407']);
  check(r,[e*.1,e*.1,0,0]);
}
// The Herta: 5+1 stacks on primary, highest living neighbor has 20.
// The defeated target with 42 must not boost the finisher. After reset the attack adds one.
for(const e of [0,1]){
  const r=run('1401',e,`
    dummies[2].hp=0;a.inspiration=1;dummies[0].interpret=5;
    dummies[1].interpret=20;dummies[2].interpret=42;hertaSkill(a);snap(dummies[0].interpret);
  `,boss);
  const finish=hits(r).filter(h=>h.attackLabel.includes('завершение'));
  near(finish[0].coefficient,.4+(6+10*e)*.08);
  near(finish[1].coefficient,.4+(6+10*e)*.04);
  check(r,[e?16:2]);
}
{
  const r=run('1401',1,`
    dummies[0].hp=0;a.inspiration=1;dummies[0].interpret=42;
    dummies[1].interpret=5;dummies[2].interpret=20;hertaSkill(a);snap(dummies[1].interpret);
  `,boss);
  const finish=hits(r).find(h=>h.attackLabel.includes('завершение'));
  assert.equal(finish.targets[0],1);near(finish.coefficient,1.68);check(r,[16]);
}
// Tribbie's zone includes her own attacks. Exclude its additional damage from the basis.
for(const source of ['a','b'])for(const e of [0,1]){
  const r=run('1403',e,`
    a.tribZoneUntil=2;const x=${source};beginAction(x);x.actionKind='basic';
    hit(x,1,[0,1],'basis');afterAttack(x);
  `,{targets:2});
  const extra=r.events.filter(ev=>ev.label.includes('Трибби E1'));
  assert.equal(extra.length,e);
  if(e)near(extra[0].damage,.24*hits(r).filter(h=>h.attackLabel==='basis').reduce((n,h)=>n+h.effectiveDamage,0));
}
// Cipher records 12% of the damage to the patron before speed bonuses.
for(const e of [0,1]){
  const r=run('1406',e,"beginAction(b);hit(b,1,[0],'basis');snap(a.bank);");
  check(r,[hits(r)[0].effectiveDamage*.12*(e?1.5:1)]);
}
for(const e of [0,1]){
  const r=run('1406',e,`
    const start=stat(a).atk;beginAction(b);b.actionKind='basic';hit(b,1,[0],'control');
    afterAttack(b);settleFinal();snap(a.followups,stat(a).atk-start);
  `);
  check(r,[1,400*e]);
}
// Cerydra: 16% ignore for Merit, 20% more only on skills with Peerage.
for(const e of [0,1]){
  const r=run('1412',e,`
    a.merit=b.id;for(const n of [5,6]){
      a.cCharge=n;snap(defenseMultiplier(b,0,'basic'),defenseMultiplier(b,0,'skill'));
    }
  `);
  check(run('1412',e,'regular(a);snap(b.energy);',{initialSP:2}),[2*e]);
  const base=1/(2-.16*e);
  check(r,[base,base,base,1/(2-.36*e)]);
}
// The Dahlia: compare identical broken toughness on the dance partner and another ally.
for(const e of [0,1]){
  const r=run('1321',e,`
    a.partner=b.id;for(const x of [b,c]){x.breakHits={0:{broken:10,all:10}};superBreak(x);}
  `,{},['1106','1001']);
  const damage=r.events.filter(ev=>ev.label.includes('Суперпробитие · Георгина'));
  assert.equal(damage.length,1+e);
  assert.ok(damage[0].damage>0);
  if(e)near(damage[1].damage/damage[0].damage,.6);
}
// Dan Heng: Permansor Terrae E1 restores SP and buffs the bondmate only.
for(const e of [0,1]){
  const r=run('1414',e,`
    a.bondmate=b.id;ult(a);snap(sp,stat(b).resPen,stat(c).resPen);
    b.turn+=4;snap(stat(b).resPen);
  `,{},['1106','1001']);
  check(r,[e,.18*e,0,0]);
}
for(const ids of [
  ['1401','1403','1412','1414'],['1407','1413','8007','1414'],
  ['1408','1412','1406','1414'],['1406','1321','1403','1414'],
  ['1407','1413','1403','8007'],['1401','1321','1406','1412']
])for(let eidolon=0;eidolon<=6;eidolon++){
  const p=Object.fromEntries(ids.map(id=>[id,{...T.defaults(id,D),eidolon}]));
  const r=T.simulate(ids,p,{...scene,...boss,enemyHP:180000,initialSP:3,cycles:3,energyPercent:50,toughness:60},D,true);
  assert.ok(r.total>0);
  near(r.total,r.breakdown.reduce((n,a)=>n+a.damage,0));
}
console.log('Section 13.09 verified: ten E1 controls and 42 fights.');
