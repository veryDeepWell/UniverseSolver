// Section 13.03. DoT types, owners, defeat listeners and actual debuff targets.
const assert=require('node:assert/strict');
const {T,D,scene,near,probe,events,samples,hits,boss}=require('./roster-probe.cjs');

// 1005 and 1103. A Kafka Shock qualifies for E6, but the energy is Kafka's.
for(const novaflare of [false,true]){
  const r=probe(`
    kafkaShock(a,0);b.actionKind='basic';hit(b,1,[0,1],'pair');
    dotHit(0,'kafkaShock');ult(b);
  `,['1005','1103'],{targets:2},{1005:{eidolon:4,effectHit:2,novaflare},1103:{eidolon:6}});
  assert.deepEqual(hits(r).slice(0,2).map(h=>h.factors.damageBoost),[1.3,1]);
  near(r.actors[0].energy,2);
  assert.ok(r.dummies[0].kafkaShock.expires>2);
  assert.ok(!r.dummies[0].shock&&r.dummies[1].shock);
}

// 1307. Original 7-stack DEF ignore is exclusive to the turn-start tick and its splash.
for(const [novaflare,n,natural,expected] of [
  [false,6,true,.5],[false,7,true,1/1.8],[false,7,false,.5],[true,1,false,1/(1.8-.208)] // Nova also applies Skill DEF reduction on entry.
]){
  const r=probe(`dummies[0].arcanaStacks=${n};dotHit(0,'arcana',1,'test',${natural});`,
    ['1307'],{targets:2},{1307:{effectHit:2,novaflare}});
  assert.equal(hits(r).length,natural?2:1);
  for(const h of hits(r))near(h.factors.defense,expected);
}

// 1108, 1307 and 1218. Resolve death before removing the slot. Separate Nova E2 on entry.
for(const novaflare of [false,true]){
  const r=probe(`
    sampoWind(a,[1]);ash(c,[1,0]);
    enemyDamage(1,1e9,a,'basic');
    for(const i of [0,2])snap(dummies[i].arcanaStacks,dummies[i].ashStacks,dummies[i].sampoStacks);
  `,['1108','1307','1218'],boss,{1108:{eidolon:2,effectHit:5},1307:{eidolon:2,effectHit:5,novaflare},1218:{eidolon:6,effectHit:5}});
  const arcana=novaflare?31:7;
  assert.deepEqual(samples(r),[[arcana,2,1],[arcana,2,1]]);
  assert.equal(r.events.filter(e=>e.label.includes('перенос Жаркого пепла')).length,1);
}
// An edge kill separates all surviving targets (Sampo) from adjacent ones (Swan).
const edge=probe(`
  sampoWind(a,[2]);enemyDamage(2,1e9,a,'basic');
  for(const i of [0,1])snap(dummies[i].arcanaStacks,dummies[i].sampoStacks);
`,['1108','1307'],boss,{1108:{eidolon:2,effectHit:5},1307:{eidolon:2,effectHit:5}});
assert.deepEqual(samples(edge),[[1,1],[7,1]]);
const phase=probe("sampoWind(a,[0]);enemyDamage(0,1e9,a,'skill')",['1108'],boss,{1108:{eidolon:2,effectHit:5}});
assert.ok(!phase.dummies[1].sampoWind);

// 1111 and 1410. The caster of Bleed owns damage. Luka E1 checks the type, not the owner.
{
  const r=probe(`
    a.will=2;setDot(dummies[0],'hysiBleed',{owner:b.id,expires:3,coefficient:.25});regular(a);
  `,['1111','1410'],{...boss,enemyHP:100000},{1111:{eidolon:1}});
  near(hits(r)[0].factors.damageBoost,1.15);
  const burst=hits(r).find(h=>h.attackLabel==='Лука · подрыв Кровотечения');
  assert.equal(burst.actor,'1410');near(burst.baseDamage,1000*.25*.85);
  assert.equal(r.dummies[0].hysiBleed.expires,3);
  const small=probe(`
    setDot(dummies[0],'hysiBleedE1',{owner:a.id,expires:3,coefficient:.25});
    a.hysiUntil=0;dotHit(0,'hysiBleedE1');a.defeated=true;hit(b,1,[0],'control',{dot:true});
  `,['1410','1111'],{...boss,enemyHP:500},{1410:{eidolon:1}});
  near(hits(small)[0].baseDamage,500*.2);near(hits(small)[0].factors.hysilensE1,1.16);
  assert.equal(hits(small).at(-1).attackLabel,'control');
  near(hits(small).at(-1).factors.hysilensE1,1);
}

// 1109 and 1308 EX. Two burns on one action, one knot on the first affected target.
{
  const r=probe(`
    beginAction(a);applyBurn(a,'hookBurn',[1,0],1,1,2);
    snap(...dummies.map(x=>x.knots||0));
    hit(a,.1,[1],'fire');afterAttack(a);settleFinal();
  `,['1109','1308'],{targets:2},{1109:{effectHit:2},1308:{eidolon:1,exEidolon:true}});
  assert.deepEqual(samples(r),[[5,1]]);
  assert.equal(r.actors[1].followups,1);
}

// 1210. A resisted application cannot rewrite an old burn's multiplier.
const gui=probe(`
  guiAttack(a,[0],1,true);guiAttack(a,[0],0,true);snap(dummies[0].guiBurn.guiE2||0);
  guiAttack(a,[0],1,true);snap(dummies[0].guiBurn.guiE2);
`,['1210'],{},{1210:{eidolon:2,effectHit:2}});
assert.deepEqual(samples(gui),[[0],[.4]]);

for(const novaflare of [false,true])for(let eidolon=0;eidolon<=6;eidolon++)for(const ids of [
  ['1005','1307','1410','1103'],['1111','1108','1210','1109'],['1308','1218','1005','1307']
]){
  if(novaflare&&!ids.some(id=>T.novaflareModels.has(id)))continue;
  const p=Object.fromEntries(ids.map(id=>[id,{...T.defaults(id,D),eidolon,
    novaflare:novaflare&&T.novaflareModels.has(id),exEidolon:id==='1308'&&eidolon>0}]));
  const r=T.simulate(ids,p,{...scene,...boss,enemyHP:180000,initialSP:3,cycles:3,energyPercent:50,toughness:60},D,true);
  assert.ok(r.total>0&&Math.abs(r.total-r.breakdown.reduce((n,a)=>n+a.damage,0))<1e-5);
}
console.log('Section 13.03 verified: DoT owners, types, transfers, Arcana, targeting and EX.');
