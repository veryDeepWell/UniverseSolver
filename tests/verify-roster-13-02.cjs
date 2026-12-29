// Section 13.02. Release controls for Elation and the allies supplying turns, healing and shields.
const assert=require('node:assert/strict');
const {T,D,scene,near,probe,events,samples,hits,boss}=require('./roster-probe.cjs');
const rank=eidolon=>({1511:{eidolon}});
const finite={...boss,enemyHP:1000};
const amount=(r,label)=>hits(r).filter(h=>h.attackLabel===label).reduce((n,h)=>n+h.effectiveDamage,0);

// 1511. This is a cap on HP, not an execute, a separate attack or a second kill.
{
  const r=probe(`
    enemyDamage(0,200,b,'basic');snap(dummies[0].hp,dummies[0].elationDebt);
    boss.shield=50;enemyDamage(0,100,b,'basic');snap(dummies[0].hp,dummies[0].elationDebt);
    snap(enemyDamage(0,900,b,'basic'),dummies[0].elationDebt);settleEncounter();
    snap(dummies[0].hp,dummies[0].elationDebt,dummies[1].hp,dummies[1].elationDebt);
  `,['1511','1105'],finite);
  assert.deepEqual(samples(r),[[800,50],[800,50],[800,250],[900,100,200,0]]);
  assert.equal(events(r,'elation-debt').at(-1).hpLoss,100);
  const a=probe("snap(dummies[0].hp);enemyDamage(0,800,a,'basic');settleEncounter();snap(dummies[0].hp)",['1511'],finite,rank(6));
  assert.deepEqual(samples(a),[[800],[800]]);
  const dummy=probe("hit(a,1,[0],'damage')",['1511'],{},rank(6));
  assert.equal(events(dummy,'elation-debt').length,0);
  const disabled=probe("a.defeated=true;enemyDamage(0,200,b,'basic');snap(dummies[0].elationDebt)",['1511','1105'],finite);
  assert.deepEqual(samples(disabled),[[0]]);
  const enemy={name:'One',hp:100,speed:30,toughness:10,level:80,weaknesses:['Physical'],
    resistances:Object.fromEntries(T.encounters.elements.map(x=>[x,0])),power:1,hits:1,energy:5,area:false,element:'Ice',effectRes:0,controlRes:0};
  const waves={...scene,encounter:'waves',waves:[[enemy],[{...enemy,name:'Two'}]],cycles:2};
  for(const eidolon of [0,6]){
    const sim=T.simulate(['1511'],{1511:{...T.defaults('1511',D),eidolon,speed:110,policy:'basic'}},waves,D,true);
    const per=eidolon?80:100;
    assert.equal(sim.encounter.result,'victory');near(sim.total,per*2);
    for(const d of sim.enemyResults){
      near(d.damage,per);near(d.debtLoss,100-per);
      near(d.damage+d.debtLoss+d.hp,d.maxHP);
    }
  }
}

// A fixed extra Instant does not reset Wishpower's 40 Punchline trigger.
{
  const r=probe(`punch(40);snap(a.resource);ahaTurn(20);punch(1);snap(a.resource);
    a.facesUntil=3;ahaTurn();snap(a.resource,aha.punchline);punch(40);snap(a.resource);`,['1511']);
  const rows=samples(r);
  assert.deepEqual(rows.slice(0,2),[[1],[2]]);near(rows[2][1],4.1);assert.equal(rows[3][0],4);
}

// 1105, 1104 and 1511. Healing and shielding share one charge per Ultimate.
{
  const r=probe(`
    a.currentHP=900;heal(a,100,b);snap(a.currentHP,a.resource);
    ult(c);snap(a.resource,stat(a).effectRes);
    a.resource=8;ult(a);ult(c);snap(a.resource);
    c.defeated=true;snap(stat(a).effectRes);
    a.currentHP=901;heal(a,100,b);snap(a.currentHP);
  `,['1511','1105','1104'],{},{1105:{eidolon:6},1104:{eidolon:4}});
  assert.deepEqual(samples(r),[[1065,1],[1,.2],[1],[0],[1011]]);
  const heal=probe(`
    b.currentHP=900;c.currentHP=901;ult(a);
    snap(!!b.natashaE2,!!c.natashaE2);regular(b);snap(b.currentHP,!!b.natashaE2);
  `,['1105','1009','1104'],{},{1105:{eidolon:2}});
  const rows=samples(heal);
  assert.deepEqual(rows[0],[true,false]);assert.equal(rows[1][1],false);
  near(rows[1][0],900+(3000*.138+368)*1.6+(3000*.06+160)*1.1);
  const tank=probe("a.currentHP=0;resolveLethals();snap(a.currentHP,a.distance);a.currentHP=0;resolveLethals();snap(a.defeated)",['1104'],{},{1104:{eidolon:6}});
  assert.deepEqual(samples(tank),[[3000,0],[true]]);
}

// 1009. First attack, repeated targets, E2 protection and E6 decay.
{
  const r=probe(`
    a.turn=1;beginAction(a);a.actionKind='skill';castRegularSkill(a);
    snap(a.charges,stat(a).energyRegen);ult(a);regular(a);snap(a.charges);regular(a);snap(a.charges);
  `,['1009','1104'],{initialSP:3,...boss},{1009:{eidolon:6}});
  const skill=hits(r).filter(h=>h.damageKind==='skill');
  assert.equal(skill.length,6);
  const expected=Math.min(5,[...new Set(skill.map(e=>e.targets[0]))].reduce((n,i)=>n+(i===0?1:2),0));
  assert.deepEqual(samples(r),[[expected,1.15],[Math.min(5,expected+1)],[Math.min(5,expected+1)-1]]);
  for(const h of skill)near(h.coefficient,.55);
}

// 1313. Harmony gets the buffs but cannot be advanced by the skill.
{
  const r=probe(`
    beginAction(b);castRegularSkill(b);snap(a.distance,stat(a).crit);
    ult(b);snap(stat(a).crit,a.energy);b.defeated=true;snap(stat(a).critDamage);
  `,['1009','1313'],{focus:'1009',initialSP:2},{1313:{eidolon:6}});
  assert.deepEqual(samples(r),[[10000,.22],[.44,40],[.5]]);
  const summoner=probe("beginAction(b);castRegularSkill(b);snap(a.distance,sharkDistance,stat(a).crit)",['1514','1313'],{focus:'1514',initialSP:2});
  assert.deepEqual(samples(summoner),[[0,0,.2]]);
}

// A copied stack grant and the expiration of the same stack have different ratios.
// E2 changes these two traces and leaves the direct energy conversion at 1:1.
for(const eidolon of [0,2]){
  const eva=probe(`
    energy(b,30);snap(banger(b));
    addBanger(a,40);snap(banger(b));addBanger(c,40);snap(banger(b));
    a.turn=2;expireBangers(a);snap(banger(b));
  `,['1501','1505','1502'],{},{1505:{eidolon}});
  assert.deepEqual(samples(eva),eidolon?[[30],[60],[60],[100]]:[[30],[50],[50],[70]]);
}
const extra=probe("a.distance=7310;ahaTurn(3);snap(a.distance,extraTurns.length,a.normal)",
  ['1501','1511'],{},{1501:{eidolon:2}});
assert.deepEqual(samples(extra),[[7310,1,0]]);
const noFaces=probe("ult(b)",['1511','8009'],{focus:'1511',energyPercent:100});
assert.equal(hits(noFaces).length,1);
assert.equal(hits(noFaces)[0].actor,'1511');
assert.equal(events(noFaces,'true-damage-calculation').length,0);

for(const eidolon of [0,2]){
  const advanced=eidolon===2;
  // 1501. The bonus applies only on a successful gift, once per interaction.
  for(const chance of [0,100]){
    const spark=probe("a.facesUntil=3;addBanger(b,130);regular(b)",['1511','1501'],
      {initialSP:1,sparxieRefundPercent:chance},{...rank(eidolon),1501:{policy:'skill',eidolon:5}});
    const n=chance?20:1;
    near(hits(spark)[0].coefficient,1.1+n*.22);
    assert.equal(spark.aha.punchline,chance?20*(advanced?14:10):1);
  }

  // 1502. Fixed return ignores ERR. Both AoE and bounces scale with the skill level.
  const yao=probe("a.facesUntil=3;ult(b);snap(aha.punchline,b.energy,stat(a).resPen)",['1511','1502'],
    {energyPercent:100},{...rank(eidolon),1502:{eidolon:6,energyRegen:1.5}});
  assert.deepEqual(samples(yao),[[15,15+(advanced?30:12),.22]]);
  near(hits(yao)[0].baseDamage/hits(yao)[1].baseDamage,5);

  // 1505. 479 accumulated stacks cannot empower the Ultimate. Exactly 480 can.
  const fox=probe(`
    a.facesUntil=3;addBanger(b,479);snap(b.energy,!!b.evanBoost);
    addBanger(b,1);energy(b,300,'fixed');snap(b.energy,b.evanBoost);ult(b);snap(b.energy,b.evanBoost);
  `,['1511','1505'],{},rank(eidolon));
  const overflow=advanced?240:60,mult=advanced?1.5:.75;
  assert.deepEqual(samples(fox),[[479,false],[480+overflow,mult],[overflow+5,0]]);
  near(hits(fox)[0].factors.originalMultiplier,1+mult);
  const f=hits(fox).filter(h=>h.baseDamage);
  near(f[0].baseDamage/f[1].baseDamage,.24/.28);

  // 1506. Cap, conversion, crossing two thresholds in one event and end of Faces.
  const wolf=probe(`
    a.facesUntil=1;addBanger(b,100);snap(b.resource,stat(b).critDamage);
    b.godmode=true;b.godBasics=0;wolfGain(b,250);snap(extraTurns.length,b.godBasics);
    wolfGain(b,2000);snap(b.resource);
  `,['1511','1506'],{},{...rank(eidolon),1506:{eidolon:2}});
  assert.deepEqual(samples(wolf),[[advanced?40:20,.9],[2,-2],[advanced?999:360]]);
  const expiry=probe("a.facesUntil=1;addBanger(b,70);c.godmode=true;wolfGain(c,999);regular(a);snap(banger(b),c.resource)",['1511','1503','1506'],{},rank(eidolon));
  assert.deepEqual(samples(expiry),[[50,300]]);

  // 1513. The second Elation unit may only be Aeon Aha for the solo bonus.
  const wave=probe(`
    a.facesUntil=3;beginAction(a);a.actionKind='basic';hit(a,1,[0],'test');afterAttack(a);
    snap(b.fervor,aha.punchline,stat(b).speed,banger(b));waveAttack(b,20,false);snap(b.followups);
  `,['1511','1513'],{},{...rank(eidolon),1513:{baseSpeed:100,speed:100}});
  assert.deepEqual(samples(wave),[[advanced?5:4,advanced?4:3,advanced?125:115,2],[1]]);
  const third=probe("a.facesUntil=3;waveAttack(b,20,false)",['1511','1513','1503'],{},rank(eidolon));
  assert.equal(third.actors[1].followups,0);

  // 8009. An Ultimate targeting Aeon Aha inserts the Trailblazer skill first.
  const tb=probe("a.facesUntil=3;ult(b);snap(stat(b).critDamage,stat(a).critDamage,controlled(a),aha.count)",
    ['1511','8009'],{energyPercent:100,focus:'1511',initialDebuffs:[{id:'1511',kind:'freeze',turns:1,value:0}]},rank(eidolon));
  const cd=advanced?1.3:1.2;
  assert.deepEqual(samples(tb),[[cd,cd,false,0]]);
  const direct=amount(tb,'Первопроходец · отскок Радости')+amount(tb,'Первопроходец · завершение Радости');
  assert.ok(direct>0&&amount(tb,'Эон Аха · навык Радости')>0);
  near(events(tb,'true-damage-calculation')[0].requestedDamage,direct*.2);
  assert.equal(hits(tb).at(-1).actor,'1511');
}
const weak=probe("snap(dummies[0].resistances.Ice,dummies[0].resistances.Fire,hasWeakness(0,'Wind'))",
  ['1506'],{...boss,enemyResistances:{Ice:0,Fire:.4}},{1506:{eidolon:6}});
assert.deepEqual(samples(weak),[[-.2,0,true]]);

// Integrated battles exercise each party member at every eidolon, including the other Trailblazer.
// These check accounting and termination, independently of the numerical controls above.
for(let eidolon=0;eidolon<=6;eidolon++)for(const ids of [
  ['1511','1501','1502','1503'],['1505','1511','8009','1503'],['1506','1511','1502','1503'],
  ['1511','1513','1313','1104'],['1511','8010','1009','1105']
]){
  const profiles=Object.fromEntries(ids.map(id=>[id,{...T.defaults(T.canonical(id),D),eidolon}]));
  const options={...boss,focus:ids[0],targets:3,toughness:120,enemyLevel:95,seed:42,
    initialSP:3,cycles:3,energyPercent:50,enemyHP:300000,rollCrits:true};
  const r=T.simulate(ids,profiles,options,D,true);
  assert.ok(Number.isFinite(r.total)&&r.total>0);
  assert.ok(r.breakdown.every(h=>Number.isFinite(h.energy)&&Number.isFinite(h.damage)));
  assert.ok(Math.abs(r.total-r.breakdown.reduce((n,h)=>n+h.damage,0))<1e-5);
}
console.log('Section 13.02 verified: Elation Debt, Faces, Wishpower, allied turns and healing.');
