// Section 13.05. Healing thresholds, independent incoming/outgoing modifiers and rescues.
const assert=require('node:assert/strict');
const {T,D,scene,boss,probe,near,samples,events}=require('./roster-probe.cjs');
function check(r,expected){
  const values=samples(r).flat();
  assert.equal(values.length,expected.length);
  expected.forEach((v,i)=>near(values[i],v));
}
// Luocha E2. Skill only. An unrelated +20% outgoing bonus distinguishes addition from scaling.
const luocha=probe(`
  for(const hp of [1499,1500]){
    b.currentHP=hp;luochaSkillHeal(a,b,[0,100]);snap(b.currentHP-hp,b.luochaShield?.amount||0);
  }
  b.currentHP=1000;heal(b,100,a);snap(b.currentHP-1000);
`,['1203','1106'],{},{1203:{eidolon:2,healingBonus:.2}});
check(luocha,[150,0,120,420,120]);

// Compare exactly half HP with one HP above. Lynx and Blade stack across different buckets.
for(const novaflare of [false,true])for(const eidolon of [0,1]){
  const r=probe(`
    for(const hp of [1500,1501]){b.currentHP=hp;heal(b,100,a);snap(b.currentHP-hp);}
  `,['1110','1205'],{},{1110:{eidolon},1205:{novaflare}});
  check(r,[eidolon?144:120,novaflare?120:100]);
}
// Lingsha and Gallagher. Below, at and above the conversion caps.
for(const [id,cap,bonus] of [['1222',2,20],['1301',1.5,75]]){
  for(const scale of [.5,1,1.5]){
    const r=probe('b.currentHP=1000;heal(b,100,a);snap(b.currentHP-1000);',
      [id,'1106'],{},{[id]:{breakEffect:cap*scale}});
    check(r,[100+Math.min(scale,1)*bonus]);
  }
}
// Hyacine and Morternax Blade. Add low-HP and speed bonuses before incoming healing.
for(const speed of [200,220]){
  const r=probe(`
    for(const active of [false,true])for(const hp of [1500,1501]){
      b.rageUntil=active?now+100:0;b.currentHP=hp;heal(b,100,a);snap(b.currentHP-hp);
    }
  `,['1409','1507'],{},{1409:{speed}});
  const base=100+speed-200;
  check(r,[base+25,base,(base+25)*1.5,base*1.5]);
}
// Fu Xuan E2 protects both members of one lethal action, then expires.
const fu=probe(`
  a.matrixHP=stat(a).hp*params(a.id,'02')[3];a.matrixUntil=a.turn+3;b.currentHP=c.currentHP=0;resolveLethals();
  snap(b.currentHP/stat(b).hp,c.currentHP/stat(c).hp);
  b.currentHP=0;resolveLethals();snap(Number(b.defeated));
`,['1208','1106','1002'],{},{1208:{eidolon:2}});
check(fu,[.7,.7,1]);
// Bailu E6 and Huohuo E2. Resolve three separate lethal actions.
for(const [id,eidolon,count] of [['1211',5,1],['1211',6,2],['1217',2,2]]){
  const r=probe(`
    a.divineUntil=a.turn+3;
    for(let i=0;i<3&&!b.defeated;i++){b.currentHP=0;resolveLethals();}
    snap(Number(b.defeated),a.divineUntil-a.turn);
  `,[id,'1106'],{},{[id]:{eidolon,novaflare:false}});
  assert.equal(events(r,'revive').length,count);
  check(r,[1,id==='1217'?1:3]);
}
for(const ids of [['1203','1205','1110','1222'],['1409','1507','1301','1217'],['1208','1211','1205','1507']]){
  for(const novaflare of [false,true])for(let eidolon=0;eidolon<=6;eidolon++){
    const profiles=Object.fromEntries(ids.map(id=>[id,{...T.defaults(id,D),eidolon,novaflare:novaflare&&T.novaflareModels.has(id)}]));
    const fight=T.simulate(ids,profiles,{...scene,...boss,enemyHP:180000,initialSP:3,cycles:3,energyPercent:50,toughness:60},D,true);
    assert.ok(fight.total>0);
    near(fight.total,fight.breakdown.reduce((n,a)=>n+a.damage,0));
  }
}
console.log('Section 13.05 verified: healing, shields, rescues and 42 fights.');
