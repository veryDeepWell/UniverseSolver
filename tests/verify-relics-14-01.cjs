// Section 14.01. Use six actual slots. Unmatched pieces never activate a set.
const assert=require('node:assert/strict');
const {T,D,scene,boss,hits,probe,samples,near}=require('./roster-probe.cjs');
function gear(set,count=4){
  const cavern=Array.from({length:4},(_,i)=>i<count?String(set):String(130+i));
  return {equipment:{cavern,planars:['301','302']},def:1000,baseDef:1000,baseSpeed:100,critDamage:.5};
}
function run(id,set,body,options={},count=4,stats={}){
  return probe(body,[id],options,{[id]:{...gear(set,count),...stats}});
}
function check(values,expected){
  assert.equal(values.length,expected.length);
  expected.forEach((v,i)=>near(values[i],v));
}
const readings=(r,expected)=>check(samples(r).flat(),expected);

// 101: equipped healers grant one SP each, after Sparkle expands the cap.
for(const n of [1,2,4]){
  const r=probe('snap(sp,maxSP);b.currentHP=1000;heal(b,100,a);snap(b.currentHP);',
    ['1106','1002','1306'],{initialSP:5},{1106:gear(101,n),1002:gear(101,n)});
  readings(r,[n===4?7:5,7,n>=2?1110:1100]);
}
readings(run('1106',101,'snap(sp,maxSP);',{initialSP:5}),[5,5]);

// 102: enhanced basic and skill have different damage flags.
for(const n of [1,2,3,4]){
  const r=run('1201',102,`
    snap(stat(a).atk,stat(a).speed);a.tiles=[0,0,0,0];a.kong=true;regular(a);
    a.actionKind='skill';hit(a,1,[0],'control');
  `,{},n);
  readings(r,[n>=2?1060:1000,n===4?36:30]);
  check(hits(r).map(h=>h.factors.damageBoost),[n===4?1.1:1,1]);
}

// 103: only the creator's set matters, including repeated shield refreshes.
for(const n of [1,2,4]){
  const r=probe('runUlts();snap(stat(a).def,a.shield.amount,b.shield.amount);',
    ['1104','1106'],{energyPercent:100},{1104:gear(103,n),1106:gear(103,4)});
  const def=n===1?1000:1150,amount=(def*.45+600)*(n===4?1.2:1);
  readings(r,[def,amount,amount]);
}
readings(run('1304',103,`
  snap(a.avenShield.amount);for(let n=0;n<3;n++)aventShield(a,.24,320);snap(a.avenShield.amount);
`),[715.2,1430.4]);

// 104: OnBeforeSkillUse, not after the damage calculation.
for(const n of [1,2,4]){
  const r=run('1106',104,'runUlts();regular(a);regular(a);regular(a);',{energyPercent:100},n);
  near(hits(r)[0].factors.damageBoost,n>=2?1.1:1);
  check(hits(r).map(h=>h.stats.critDamage),n===4?[.75,.75,.75,.5]:[.5,.5,.5,.5]);
}

// 105: OnAfterBeingAttacked is one event, regardless of hit count or damage absorbed.
for(const n of [2,4]){
  const r=run('1106',105,`
    a.shield={amount:2000,expires:3};
    trainingAttack(0,{name:'multi',power:600,hits:3});snap(a.currentHP,a.eq.attacks);
    trainingAttack(0);snap(a.eq.attacks);
    incomingHit(a,{dot:true,power:10,name:'dot'},0,1);snap(a.eq.attacks);
    for(let i=0;i<5;i++){
      beginAction(a);a.actionKind='basic';hit(a,1,[0,1],'pair',{element:'Physical'});
      hit(a,1,[0],'last');afterAttack(a);
    }
    snap(a.eq.attacks,stat(a).atk);
  `,{targets:2,incomingHits:3},n);
  readings(r,n===4?[3000,1,2,2,5,1125]:[3000,0,0,0,0,1000]);
  const first=hits(r).filter(h=>h.attackLabel==='pair');
  near(first[0].factors.damageBoost,1.1);
  check(first.slice(0,4).map(h=>h.stats.atk),n===4?[1050,1050,1075,1075]:[1000,1000,1000,1000]);
}

readings(probe(`
  b.matrixUntil=b.turn+2;
  trainingAttack(0,{name:'single',locked:a.id,power:120,hits:3});
  snap(a.eq.attacks,b.eq.attacks,Number(b.currentHP<3000));
  trainingAttack(0,{name:'area',area:true,power:120,hits:4});
  snap(a.eq.attacks,b.eq.attacks);
`,['1106','1208'],{},{1106:gear(105),1208:gear(105)}),[1,0,1,2,1]);

// 106: real healing, with its own energy award, at the start of a normal turn.
for(const n of [1,2,4]){
  readings(run('1106',106,"trainingAttack(0,{name:'hit',power:1000});snap(a.currentHP);",
    {},n,{def:0,baseDef:0}),[n===1?2000:2080]);
}
for(const [hp,setup,after,energy] of [
  [1500,'',1800,25],[1501,'',1501,20],[3000,'',3000,20],
  [1500,"inflictAllyDebuff(a,'freeze');",1800,5],
  [1500,"inflictAllyDebuff(a,'healingBlock');",1500,25],
  [1500,'a.extraTurnActive=true;',1500,20]
]){
  readings(run('1106',106,`a.currentHP=${hp};${setup}regular(a);snap(a.currentHP,a.energy);`,
    {},4,{healingBonus:.25}),[after,energy]);
}
readings(run('1106',106,'a.currentHP=1500;regular(a);snap(a.currentHP,a.energy);',{},2),[1500,20]);

// 107: the next attack consumes the effect even without Fire damage.
for(const n of [1,2,4])for(const fire of [true,false]){
  const r=run('1104',107,`
    runUlts();beginAction(a);a.actionKind='skill';
    hit(a,1,[0],'first',{element:'${fire?'Fire':'Ice'}'});
    hit(a,1,[0],'second',{element:'${fire?'Fire':'Ice'}'});afterAttack(a);
    hit(a,1,[0],'next',{element:'Fire'});
  `,{energyPercent:100},n);
  const two=n>=2?.1:0,four=n===4?.12:0,first=1+four+(fire?two+four:0);
  check(hits(r).map(h=>h.factors.damageBoost),[first,first,1+two+four]);
}

// 108: DEF ignore is target-specific and tracks expiring implants.
for(const n of [1,2,4]){
  const r=run('1106',108,`
    dummies[0].weaknesses=[];dummies[1].weaknesses=['Quantum'];
    function pair(){hit(a,1,[0,1],'pair',{element:'Quantum'});}
    pair();implantWeakness(0,'Quantum',1);pair();dummies[0].turn++;pair();
  `,boss,n);
  const weak=n===4?1/1.8:.5,neutral=n===4?1/1.9:.5;
  check(hits(r).map(h=>h.factors.defense),[neutral,weak,weak,weak,neutral,weak]);
  near(hits(r)[0].factors.damageBoost,n>=2?1.1:1);
}

// 109 and 105: a copied skill is a second attack, without a second 20% buff.
for(const set of [105,109]){
  const r=probe("b.merit=a.id;b.cCharge=6;regular(a);",['1106','1412'],{initialSP:3},
    {1106:{...gear(set),policy:'skill'}});
  assert.equal(r.events.filter(e=>e.kind==='skill-copy').length,1);
  check(hits(r).filter(h=>h.actor==='1106').map(h=>h.stats.atk),set===105?[1240,1265]:[1340,1340]);
}
for(const n of [1,2,4]){
  const r=run('1106',109,`
    regular(a);a.s.policy='basic';regular(a);regular(a);
    hit(a,1,[0],'element',{element:'Thunder'});
  `,{initialSP:3},n,{policy:'skill'});
  check(hits(r).map(h=>h.stats.atk),n===4?[1100,1100,1000,1000]:[1000,1000,1000,1000]);
  near(hits(r).at(-1).factors.damageBoost,n>=2?1.1:1);
}

// 110: the advance uses 25% of a whole action, with a floor at zero.
for(const n of [1,2,4]){
  for(const distance of [8000,2000]){
    const r=run('1106',110,`a.distance=${distance};runUlts();snap(a.distance);
      hit(a,1,[0],'wind',{element:'Wind'});`,{energyPercent:100},n);
    readings(r,[n===4?Math.max(0,distance-2500):distance]);
    near(hits(r).at(-1).factors.damageBoost,n>=2?1.3:1.2);
  }
  readings(run('1106',110,'a.energy=100;regular(a);snap(a.distance);',{},n),[n===4?7500:10000]);
}

let battles=0;
for(const [i,owner] of ['1110','1201','1304','1106','1107','1101','1003','1102','1204','1002'].entries()){
  for(const n of [1,2,4])for(const eidolon of [0,6]){
    const ids=[owner,'1303','1202','1104'];
    const profiles=Object.fromEntries(ids.map(id=>[id,T.defaults(id,D)]));
    Object.assign(profiles[owner],{equipment:gear(101+i,n).equipment,eidolon});
    const r=T.simulate(ids,profiles,{...scene,...boss,enemyHP:180000,initialSP:3,cycles:3,energyPercent:50,toughness:60},D,true);
    assert.ok(r.total>0);
    near(r.total,r.breakdown.reduce((sum,a)=>sum+a.damage,0));
    battles++;
  }
}
console.log('14.01: cavern sets 101–110, 2/4-piece controls and '+battles+' battles passed.');

