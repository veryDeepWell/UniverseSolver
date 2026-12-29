// Section 13.07. SP, energy, healing and three Trailblazer paths.
const assert=require('node:assert/strict');
const {T,D,scene,boss,probe,near,samples,hits}=require('./roster-probe.cjs');
function check(r,expected){
  const values=samples(r).flat();
  assert.equal(values.length,expected.length);
  expected.forEach((v,i)=>near(values[i],v));
}
function solo(id,eidolon,body,options={},profile={}){
  return probe(body,[id],{initialSP:2,...options},{[id]:{eidolon,baseSpeed:100,policy:'skill',...profile}});
}
// Destruction E1: ordinary kill energy per target, extra energy only once per ultimate.
// E2 tests the target's weakness before death and heals once for the attack.
for(const [eidolon,kills,weak,expectedHP] of [
  [0,2,[1],1000],[1,0,[],1000],[1,1,[1],1000],[1,2,[],1000],
  [2,2,[],1000],[2,2,[2],1050],[2,0,[0,1,2],1050]
]){
  const r=solo('8001',eidolon,`
    a.currentHP=1000;
    for(const [i,d] of dummies.entries()){
      d.weaknesses=${JSON.stringify(weak)}.includes(i)?['Physical']:['Ice'];
      if(i>0&&i<=${kills})d.hp=1;
    }
    runUlts();snap(a.energy,a.currentHP);
  `,{...boss,energyPercent:100});
  check(r,[5+10*kills+(eidolon>=1&&kills?10:0),expectedHP]);
}
check(solo('8001',1,"dummies[1].hp=1;regular(a);snap(a.energy);",boss),[55]);
// Preservation E4 starts with an enhanced basic, doubling E1's DEF multiplier.
for(const eidolon of [3,4]){
  const r=solo('8003',eidolon,'snap(a.magma||0);regular(a);',{},{policy:'basic',def:1000});
  check(r,[eidolon===4?4:0]);
  near(hits(r).find(h=>h.attackLabel==='Первопроходец E1 · огненный урон').baseDamage,eidolon===4?500:250);
}
// Harmony E4 shares 15% with allies only while the owner is present.
for(const eidolon of [3,4]){
  const r=probe('snap(breakValue(a),breakValue(b));a.defeated=true;snap(breakValue(b));',
    ['8005','1106'],{},{8005:{eidolon,breakEffect:2},1106:{breakEffect:0}});
  check(r,[2,eidolon===4?.3:0,0]);
}
// Sparkle E4: separate capacity from recovery by starting empty.
for(const novaflare of [false,true])for(const eidolon of [3,4]){
  check(solo('1306',eidolon,'ult(a);snap(sp,maxSP);',{initialSP:0},{novaflare}),
    [(novaflare?6:4)+(eidolon-3),7+(eidolon-3)]);
}
// Imbibitor Lunae E2 advances his action and grants one more Squama.
for(const eidolon of [1,2])check(solo('1213',eidolon,'ult(a);snap(a.distance,a.squama);'),
  eidolon===2?[0,3]:[10000,2]);
// Sushang E1 requires a pre-existing break. Breaking with this skill is too late.
for(const broken of [false,true])for(const eidolon of [0,1]){
  check(solo('1206',eidolon,`dummies[0].toughness=${broken?0:10};regular(a);snap(sp,dummies[0].toughness);`,
    {toughness:10}),[1+Number(broken&&eidolon===1),0]);
}
// Hanya E2 increases speed by 20% of base when her skill applies Burden.
for(const eidolon of [1,2])check(solo('1215',eidolon,'regular(a);snap(sp,stat(a).speed);'),[1,eidolon===2?50:30]);
// Misha E6 refunds the first skill only.
for(const eidolon of [5,6])check(solo('1312',eidolon,'ult(a);regular(a);snap(sp);regular(a);snap(sp);'),
  eidolon===6?[2,1]:[1,0]);
// Qingque E6 refunds one SP on her enhanced basic.
for(const eidolon of [5,6]){
  const r=solo('1201',eidolon,'ult(a);regular(a);snap(sp);');
  assert.ok(hits(r).some(h=>h.attackLabel==='Вишенка на торте!'));
  check(r,[eidolon===6?3:2]);
}
// Arlan spends 15% HP instead of SP. Check E1 separately from the talent.
for(const hp of [1950,1951]){
  const boost=eidolon=>{
    const r=solo('1008',eidolon,`a.currentHP=${hp};regular(a);snap(a.currentHP,sp);`);
    check(r,[hp-450,2]);
    return hits(r)[0].factors.damageBoost;
  };
  near(boost(1)-boost(0),hp===1950?.1:0);
}
for(const ids of [
  ['1213','1306','1215','8003'],['1201','1306','1312','8005'],
  ['1206','1215','8001','1008'],['1008','1312','8003','1215']
])for(const novaflare of (ids.includes('1306')?[false,true]:[false]))for(let eidolon=0;eidolon<=6;eidolon++){
  const profiles=Object.fromEntries(ids.map(id=>[id,{...T.defaults(id,D),eidolon,novaflare:novaflare&&id==='1306'}]));
  const fight=T.simulate(ids,profiles,{...scene,...boss,enemyHP:180000,initialSP:3,cycles:3,energyPercent:50,toughness:60},D,true);
  assert.ok(fight.total>0);
  near(fight.total,fight.breakdown.reduce((n,a)=>n+a.damage,0));
}
console.log('Section 13.07 verified: SP, energy, HP, Trailblazer paths and 42 fights.');
