// Section 13.08. Target selection, defeat and effect conditions.
const assert=require('node:assert/strict');
const {T,D,scene,boss,probe,near,hits,samples}=require('./roster-probe.cjs');
function solo(id,eidolon,body,options={},profile={}){
  return probe(body,[id],options,{[id]:{eidolon,...profile}});
}
function check(r,expected){
  const values=samples(r).flat();
  assert.equal(values.length,expected.length);
  expected.forEach((v,i)=>near(values[i],v));
}
// Seele E1. Both versions gain CR at 80%, only Novaflare ignores DEF.
for(const novaflare of [false,true])for(const eidolon of [0,1]){
  const r=solo('1102',eidolon,`
    for(const hp of [80001,80000,79999]){dummies[0].hp=hp;hit(a,1,[0],'threshold');}
  `,{...boss,enemyHP:100000},{novaflare});
  assert.equal(hits(r).length,3);
  hits(r).forEach((h,i)=>{
    const active=eidolon===1&&i>0;
    near(h.stats.crit,active?.15:0);
    near(h.factors.defense,active&&novaflare?1/1.8:.5);
  });
}
// Yanqing E1 must match the enemy attacked, including a Freeze caused by Break.
for(const [frozen,key] of [[0,'freeze'],[1,'freeze'],[1,'breakFrozen']]){
  const r=solo('1209',1,`
    dummies[${frozen}].${key}=true;beginAction(a);a.actionKind='basic';
    hit(a,1,[1],'target');afterAttack(a);
  `,{targets:2});
  const extra=hits(r).filter(h=>h.attackLabel==='Яньцин E1 · дополнительный урон');
  assert.equal(extra.length,Number(frozen===1));
  if(extra.length){assert.equal(extra[0].targets[0],1);near(extra[0].coefficient,.6);}
}
const follow=solo('1209',1,`
  dummies[1].freeze={owner:a.id};a.soulUntil=2;beginAction(a);a.actionKind='basic';
  hit(a,1,[1],'target');afterAttack(a);settleFinal();
`,{targets:2,seed:1});
assert.equal(follow.actors[0].followups,1);
assert.deepEqual(hits(follow).filter(h=>h.attackLabel==='Яньцин E1 · дополнительный урон').map(h=>h.targets[0]),[1,1]);
// Jingliu E1 counts enemies attacked, not slots or survivors after damage.
for(const novaflare of [false,true])for(const action of ['ult','jingliuEnhanced']){
  for(const hp of [0,1,20000]){
    const r=solo('1212',1,`
      dummies[1].hp=dummies[2].hp=${hp};
      a.actionKind='ultimate';${action}(a);
    `,boss,{novaflare});
    const extra=hits(r).filter(h=>h.attackLabel==='Цзинлю E1 · дополнительный урон');
    assert.equal(extra.length,Number(novaflare||hp===0));
    if(novaflare)near(extra[0].baseDamage,2400);
    else if(extra.length)near(extra[0].coefficient,1);
  }
}
// Hunt March loses the speed buff when her teacher actually dies.
for(const eidolon of [0,1]){
  const r=probe(`
    regular(a);snap(stat(a).speed);b.currentHP=0;resolveLethals();
    snap(stat(a).speed,Number(Boolean(a.master)));
  `,['1224','1106'],{initialSP:2},{1224:{eidolon,baseSpeed:100,policy:'skill'}});
  check(r,[30+10*eidolon,30,0]);
}
const saved=probe(`
  regular(a);b.currentHP=0;resolveLethals();
  snap(stat(a).speed,Number(a.master===b.id),Number(b.currentHP>0));
`,['1224','1106','1211'],{initialSP:2},{1224:{eidolon:1,baseSpeed:100,policy:'skill'}});
check(saved,[40,1,1]);
// Preservation March E1: three successful Freezes restore 18 additional energy.
for(const eidolon of [0,1]){
  const r=solo('1001',eidolon,'runUlts();snap(a.energy);',{targets:3,energyPercent:100},{effectHit:4});
  assert.ok(r.dummies.every(d=>d.freeze));
  check(r,[5+18*eidolon]);
}
// Welt E2 counts slowed enemies only. Ignore differences in initial energy.
for(const novaflare of [false,true])for(const eidolon of [1,2]){
  const r=solo('1004',eidolon,`
    const start=a.energy;dummies[1].slowUntil=1;weltTalent(a,[0,1]);snap(a.energy-start);
  `,{targets:2},{novaflare});
  check(r,[eidolon===2?3:0]);
  assert.equal(hits(r).length,1);assert.equal(hits(r)[0].targets[0],1);
}
// Silver Wolf E6. Count her own E2 when present.
for(const novaflare of [false,true])for(const externalDebuffs of [0,2,6]){
  const r=solo('1006',6,"hit(a,1,[0],'debuffs');",{externalDebuffs},{novaflare});
  near(hits(r)[0].factors.damageBoost,1+Math.min(5,externalDebuffs+Number(novaflare))*.2);
}
// Moze E1 grants entry energy and two more per additional damage trigger.
for(const eidolon of [0,1]){
  const r=probe(`
    snap(a.energy);regular(a);const before=a.energy;beginAction(b);
    hit(b,1,[0],'prey');afterAttack(b,false,'basic');snap(a.energy-before,a.mozeCharge);
  `,['1223','1106'],{initialSP:2},{1223:{eidolon,policy:'skill'}});
  check(r,[20*eidolon,2*eidolon,8]);
}
// Fugue E1 follows the Prayer recipient and expires with the effect.
for(const eidolon of [0,1]){
  const r=probe(`
    a.prayer=b.id;a.fugueUntil=a.turn+1;snap(efficiency(a),efficiency(b));
    a.turn++;snap(efficiency(b));
  `,['1225','1106'],{},{1225:{eidolon}});
  check(r,[1,1+.5*eidolon,1]);
}
// Anaxa E1 refunds only the first cast and refreshes the DEF debuff.
for(const eidolon of [0,1]){
  const r=solo('1405',eidolon,`
    anaxaSkill(a);snap(sp,dummies[0].anaxaDefUntil||0);
    dummies[0].turn++;anaxaSkill(a);snap(sp,dummies[0].anaxaDefUntil||0);
  `);
  check(r,[eidolon,2*eidolon,eidolon,3*eidolon]);
}
for(const ids of [
  ['1102','1006','1224','1223'],['1212','1004','1225','1001'],['1209','1223','1405','1001']
]){
  for(const novaflare of (ids.some(id=>T.novaflareModels.has(id))?[false,true]:[false])){
    for(let eidolon=0;eidolon<=6;eidolon++){
      const p=Object.fromEntries(ids.map(id=>[id,{...T.defaults(id,D),eidolon,novaflare:novaflare&&T.novaflareModels.has(id)}]));
      const r=T.simulate(ids,p,{...scene,...boss,enemyHP:180000,initialSP:3,cycles:3,energyPercent:50,toughness:60},D,true);
      assert.ok(r.total>0);
      near(r.total,r.breakdown.reduce((n,a)=>n+a.damage,0));
    }
  }
}
console.log('Section 13.08 verified: target conditions, defeats, status effects and 35 fights.');
