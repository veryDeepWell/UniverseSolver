// Section 13.10. Six remaining forms and the E1 boundaries from release 4.8.
const assert=require('node:assert/strict');
const {T,D,scene,boss,probe,near,hits,samples}=require('./roster-probe.cjs');
function run(id,eidolon,body,options={}){
  return probe(body,[id,'1106'],{initialSP:2,...options},{[id]:{eidolon,policy:'skill'}});
}
function check(r,expected){
  const values=samples(r).flat();
  assert.equal(values.length,expected.length);
  expected.forEach((v,i)=>near(values[i],v));
}
for(const e of [0,1]){
  // Cyrene: one source supplies a normal bounce. E1 adds twelve and six charge.
  const dance=run('1415',e,`
    spawnMemory(a.id);a.resource=0;a.demiSources=new Set([b.id]);demiTurn(a,true);snap(a.resource);
  `);
  check(dance,[6*e]);
  assert.equal(hits(dance).filter(h=>h.attackLabel.includes('Стрела воспоминания')).length,1+12*e);

  // Ashveil: HP is read before each hit. Only the second enemy is at half HP.
  const ash=run('1504',e,`
    dummies[0].hp=50001;dummies[1].hp=dummies[1].maxHP/2;
    hit(b,1,[0,1],'pair');hit(b,1,[0],'below');defeat(a,'test');hit(b,1,[0],'off');
  `,{...boss,enemyHP:100000});
  assert.equal(hits(ash).length,4);
  hits(ash).forEach((h,i)=>near(h.factors.vulnerability,1+e*[.24,.36,.36,0][i]));

  // Rin: bounces cost 3. 29 gems can pay for only 27. The shadow cast
  // must leave both a new supply of gems and excess SP untouched.
  const low=run('1508',e,'a.gems=29;regular(a);snap(a.gems,a.rinShadow||0,sp);');
  check(low,[2,0,2]);
  const rin=run('1508',e,`
    a.gems=30;regular(a);snap(a.gems,a.rinShadow||0,sp);
    if(a.rinShadow){gainSP(2,'refund',b);a.gems=17;const before=sp;
      regular(a);snap(a.gems,a.rinShadow,sp-before);}
  `);
  check(rin,e?[0,30,2,17,0,0]:[0,0,2]);
  assert.equal(hits(rin).filter(h=>h.attackLabel==='Рин · отскок камня').length,10*(1+e));

  // Gilgamesh shares 30% DEF ignore, receives 60% base ATK and 40 energy.
  const gil=run('1509',e,`
    a.kingBurst=true;const before=stat(a).atk;regular(a);
    snap(a.energy,stat(a).atk-before,defenseMultiplier(b,0,'basic'));
    a.turn+=4;snap(stat(a).atk-before,defenseMultiplier(b,0,'basic'));
  `);
  check(gil,[30+40*e,300*e,1/(2-.3*e),0,.5]);

  // Himeko: Nova. Verdict needs 2/1 ultimates and Decimation 9/6 charges.
  const verdict=run('1510',e,`
    a.protocol='verdict';finalAfterUlt(b);settleFinal();snap(a.novaProcs);
    for(let i=0;i<7;i++){finalAfterUlt(b);settleFinal();}snap(a.novaProcs);
  `);
  check(verdict,[e,2+e]);
  assert.equal(hits(verdict).filter(h=>h.attackLabel==='Звездопроходец · отскок').length,(2+e)*(4+e));
  const decimation=run('1510',e,`
    a.protocol='decimation';a.novaCount=5;
    finalAfterAttack(b,[0],'basic',false,false,true);settleFinal();snap(a.novaProcs,a.novaCount);
  `);
  check(decimation,e?[1,0]:[0,6]);

  // Robin: the musician records ordinary allied damage including its own
  // packet. True damage must not feed back into the bank.
  const robin=run('1512',e,`
    const m=spawnMemory(a.id);a.fever=true;a.mood=10;
    dummies[0].hp=10000;dummies[1].hp=1;
    hit(b,1,[2],'ally');hit(a,1,[0],'owner');trueHit(b,100,[0],'ignore');
    snap(a.summerBank||0);finalMemoryTurn(m);snap(a.summerBank||0);
  `,boss);
  const damage=rows=>rows.reduce((n,h)=>n+h.effectiveDamage,0);
  const before=damage(hits(robin).slice(0,2)),total=damage(hits(robin));
  check(robin,[before*e,total*.5*e]);
  const payout=robin.events.filter(ev=>ev.label==='Зарянка: Яснопея E1 · записанный урон');
  assert.equal(payout.length,e);
  if(e){assert.equal(payout[0].targets[0],2);near(payout[0].damage,total*.12);}
}
// Check the values actually used by the engine, beyond matching catalog rows.
for(const e of [2,3,4,5,6]){
  const cy=run('1415',e,'const m=spawnMemory(a.id);snap(stat(a).hp,memoStat(m).hp);');
  check(cy,e>=5?[3792,3792]:[3720,3720]);
  const music=run('1512',e,`
    const m=spawnMemory(a.id);a.fever=true;a.mood=10;snap(stat(a).damage,memoStat(m).damage);
    finalMemoryTurn(m);
  `);
  check(music,e>=3?[.88,.88]:[.8,.8]);
  near(hits(music)[0].factors.vulnerability,e>=3?1.088:1.08);
  near(hits(music)[0].baseDamage,2100*(e===6?2.65:e>=5?1.65:1.5));
  const cast=run('1407',e,'spawnMemory(a.id);regular(a);');
  const claws=hits(cast).filter(h=>h.attackLabel.includes('Костяной коготь')||h.attackLabel.includes('совместная атака'));
  assert.equal(claws.length,2);
  near(claws[0].baseDamage,e>=5?990:900);near(claws[1].baseDamage,e>=5?1650:1500);
  const ever=run('1413',e,`
    const m=spawnMemory(a.id);a.resource=4;snap(stat(a).damage);memoryTurn(m);
  `);
  check(ever,[e>=3?.55:.5]);
  near(hits(ever)[0].baseDamage,1500*(e>=5?.77:.7));
  const mem=run('8007',e,`
    const m=spawnMemory(a.id);m.charge=.2;memoryTurn(m);
    m.charge=1;memoryTurn(m);snap(stat(b).critDamage-b.s.critDamage,b.memRatio);
  `);
  check(mem,[e>=3?.33:.30,e>=5?.32:.30]);
  const bounces=hits(mem).filter(h=>h.attackLabel.includes('Злодеи!'));
  assert.equal(bounces.length,5);
  for(const h of bounces.slice(0,4))near(h.coefficient,e>=5?.396:.36);
  near(bounces[4].coefficient,e>=5?.99:.9);
}
// 4.8 Retarget rules from 13.01 and 13.03: single-target attacks stay
// locked, multi-target basics can select a Wind-weak enemy outside the blast.
function selection(seed){
  const r=probe(`
    dummies[0].weaknesses=[];dummies[1].weaknesses=[];dummies[2].weaknesses=['Wind'];
    function basic(){beginAction(a);a.actionKind='basic';hit(a,.01,[0,1],'pair');afterAttack(a);settleFinal();}
    basic();b.turn++;dummies[0].weaknesses=['Wind'];basic();
    ash(c,[1]);enemyDamage(1,1e9,a,'skill');
  `,['1002','1101','1218'],{...boss,seed},{1101:{eidolon:4},1218:{eidolon:6,effectHit:5}});
  const shots=hits(r).filter(h=>h.actor==='1101');
  assert.equal(shots.length,2);
  assert.equal(shots[0].targets[0],2);
  const transfers=r.events.filter(ev=>ev.label.includes('перенос Жаркого пепла'));
  assert.equal(transfers.length,1);
  return [shots[1].targets[0],transfers[0].targets[0]];
}
const choices=Array.from({length:12},(_,i)=>selection(i+1));
assert.deepEqual(selection(1),choices[0]);
for(const i of [0,1])assert.deepEqual(new Set(choices.map(row=>row[i])),new Set([0,2]));
// Six compositions, including the three EX variants alongside the last six forms.
for(const ids of [
  ['1415','1512','1504','1414'],['1508','1509','1510','1001'],
  ['1504','1510','1512','1304'],['1204','1510','1415','1217'],
  ['1308','1504','1509','1218'],['1213','1508','1512','1414']
])for(let eidolon=0;eidolon<=6;eidolon++){
  const p=Object.fromEntries(ids.map(id=>[id,{...T.defaults(id,D),eidolon,
    exEidolon:['1204','1308','1213'].includes(id)&&eidolon>0}]));
  const r=T.simulate(ids,p,{...scene,...boss,enemyHP:180000,initialSP:3,cycles:3,energyPercent:50,toughness:60},D,true);
  assert.ok(r.total>0);
  near(r.total,r.breakdown.reduce((n,a)=>n+a.damage,0));
}
console.log('Section 13.10 verified: final six forms and 42 battles.');
