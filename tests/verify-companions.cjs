// Section 11. Isolate real casts at the first legal ultimate window.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
global.window=global;
for(const f of ['data/game-data','data/supplements','data/aha','src/equipment-effects','src/team-engine'])require('../'+f);
const T=HSR_TEAM,D=HSR_DATA,source=fs.readFileSync(require.resolve('../src/team-engine'),'utf8');
const marker='const initialStats=Object.fromEntries(actors.map(a=>[a.id,stat(a)]));runUlts();';
const scene={targets:1,cycles:1,enemyLevel:80,toughness:0,initialSP:0,energyPercent:0,seed:42,audit:true,allowPartial:true};
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
function probe(body,ids=['1106'],options={},profiles={}){
  const c={HSR_DATA,HSR_SUPPLEMENTS,HSR_EQUIPMENT,HSR_ENCOUNTERS,HSR_INCOMING};c.window=c;
  const injected="const [a,b,c,d]=actors;"+body+";return {events,actors,sp,maxSP,turnSPSpent,initialStats,spirits:memories,aha,dummies,breakdown:[],memories:[]};";
  assert.ok(source.includes(marker));
  vm.runInNewContext(source.replace(marker,marker.replace('runUlts();',injected)),c);
  const p=Object.fromEntries(ids.map(id=>[id,{...T.defaults(id,D),hp:3000,baseHP:3000,def:0,baseDef:0,atk:1000,baseAtk:500,crit:0,speed:30,policy:'basic',...profiles[id]}]));
  return c.HSR_TEAM.simulate(ids,p,{...scene,...options},D,true);
}
const events=(r,kind)=>Array.from(r.events.filter(e=>e.kind===kind));
const run=(id,setup='',charge=6,profiles={})=>probe("b.merit=a.id;b.cCharge=b.resource="+charge+";"+setup+";beginAction(a);"+(['1505','1506','1510','1513'].includes(id)?'final':'sixth')+"Regular(a);",[id,'1412'],{initialSP:3,focus:id},{[id]:{policy:'skill',...profiles}});
const variants={'1504':'','1505':'','1506':'','1507':'a.rageUntil=100','1508':'a.gems=21','1509':'a.kingBurst=true','1510':'','1513':'','8009':''};

for(const [id,setup] of Object.entries(variants)){
  const r=run(id,setup),base=run(id,setup,0),[a,c]=r.actors,casts=events(r,'skill-copy');
  assert.equal(events(base,'skill-copy').length,0);
  assert.equal(a.energy,base.actors[0].energy,id);
  assert.equal(a.actionSPSpent,base.actors[0].actionSPSpent,id);
  assert.equal(a.currentHP,base.actors[0].currentHP,id);
  if(id==='1510'){
    assert.equal(casts.length,0);assert.equal(c.cCharge,6);assert.ok(a.navUntil>0);continue;
  }
  assert.equal(casts.length,1,id);
  assert.equal(casts[0].skillId,id+(id==='1508'?'09':'02'));
  assert.equal(c.cCharge,1,id);
  assert.equal(c.energy,10);
  const hits=events(r,'damage-calculation').filter(e=>e.actor===id);
  assert.equal(hits[0].copyOf,id);
  assert.ok(hits.some(e=>!e.copyOf&&e.action!==hits[0].action));
  assert.ok(!events(r,'sp-cost').some(e=>e.copyOf));
  assert.equal(r.sp,id==='1504'||id==='1507'?3:2);
  if(id==='1504')assert.equal(a.gluttony,2);
  if(id==='1507')near(a.currentHP,2700);
  if(id==='1508')assert.equal(a.gems,base.actors[0].gems);
  if(id==='1513')assert.equal(a.fervor,8);
}
assert.equal(events(run('1508','a.gems=0'),'skill-copy')[0].skillId,'150802');
for(const [id,setup] of [['1506','a.godmode=true'],['1509',''],['1507',''],['1504','b.defeated=true']])
  assert.equal(events(run(id,setup),'skill-copy').length,0);
assert.equal(events(probe('b.merit=a.id;b.cCharge=6;mortSkill(a,true)',['1507','1412']),'skill-copy').length,0);
const gear={equipment:{cavern:Array(4).fill('131'),planar:'318'}};
const sunday=probe("sharkDistance=6000;beginAction(b);castRegularSkill(b);record(a,'test',0,'xx',null,{sharkDistance})",['1514','1313'],{focus:'1514'},{1514:gear});
assert.equal(sunday.events.at(-1).sharkDistance,0);
near(sunday.actors[0].buffs.find(x=>x.key==='sundaySkill').values.damage,.8);
near(sunday.initialStats['1514'].critDamage,.98);
for(const n of [0,6])assert.equal(run('1513','a.eq.guide=0',n,gear).actors[0].eq.guide,n?2:1);

const bases={'1402':[2700,10.5,true],'1407':[34000,165,false],'1409':[1500,0,true],
  '1413':[1500,160,true],'1415':[3000,0,false],'1512':[2100,54,true],'8007':[3040,130,true]};
assert.deepEqual(Object.keys(T.companionRules.memories),Object.keys(bases));
for(const [id,[hp,speed,body]] of Object.entries(bases)){
  const r=probe(`const m=spawnMemory(a.id),has=()=>livingAllies().includes(m.unit);
    const included=has(),initialSpeed=memoSpeed(m);a.departed=true;memoryTurn(m);
    record(a,'check',0,'xx',null,{included,initialSpeed,gone:!has()})`,[id]);
  const m=r.spirits[0],check=r.events.at(-1);
  near(m.baseHP,hp);near(m.baseSpeed,speed);near(check.initialSpeed,id==='1512'?0:speed);
  assert.equal(check.included,body);assert.ok(check.gone);assert.equal(m.turn,0);
}
for(const [id,hp] of [['1402',2940],['8007',3268]])near(probe('spawnMemory(a.id)',[id],{},{[id]:{eidolon:6}}).spirits[0].baseHP,hp);
const buffs=probe(`const m=spawnMemory(a.id),base=memoStat(m);
  buff(a,a.id,'personal',{crit:.7},2);buff(a,a.id,'sundayCrit',{crit:.2},2);
  buff(m.unit,a.id,'addressed',{crit:.1,atk:.2,flatAtk:30,damage:.4,speed:5},1);
  const current=memoStat(m);m.unit.turn++;expireMemoryRelics(m);
  record(a,'check',0,'xx',null,{base,current,end:memoStat(m),hero:stat(a)})`,['1402']).events.at(-1);
near(buffs.current.crit-buffs.base.crit,.3);near(buffs.hero.crit,.9);near(buffs.end.crit,.2);
near(buffs.current.atk-buffs.base.atk,130);near(buffs.current.speed-buffs.end.speed,5);
near(buffs.current.damage-buffs.end.damage,.4);
const joint=(id)=>probe("const m=spawnMemory(a.id);a.supremeUntil=100;a.epic=1;b.concertoATK=0;b.concertoUntil=100;c.debtor=a.id;c.debtUntil=5;beginAction(a);"+(id==='8007'?'sixth':'fifth')+"Regular(a)",[id,'1309','1314','1513'],{initialSP:2},{[id]:{policy:id==='1407'?'skill':'basic',equipment:{cavern:Array(4).fill('123'),planar:'318'}}});

for(const id of ['1402','1407','8007']){
  const r=joint(id),hits=events(r,'damage-calculation'),own=hits.filter(e=>e.actor===id);
  assert.equal(new Set(own.map(e=>e.jointKey)).size,1);assert.ok(own[0].jointKey);
  assert.equal(new Set(own.map(e=>e.action)).size,2);
  assert.equal(own[0].executorType,'hero');assert.equal(own.at(-1).executorId,'1'+id);
  assert.equal(hits.filter(e=>e.actor==='1309').length,2);near(r.actors[1].energy,4);
  assert.equal(r.actors[2].jadeCharges,1);assert.equal(r.actors[0].currentHP,id==='1407'?1740:2940);
  assert.equal(r.actors[3].waveCredits,1);assert.equal(r.actors[3].fervor,4);assert.equal(r.aha.punchline,4);
  assert.equal(events(r,'buff').filter(e=>e.label.endsWith('memoryCrit')).length,1);
}
// A copied joint skill has two attack pairs, one HP debit and one charge.
const fifth=(id,setup)=>probe("b.merit=a.id;b.cCharge=6;"+setup+";beginAction(a);fifthRegular(a)",[id,'1412'],{initialSP:3},{[id]:{policy:'skill'}});
const cast=fifth('1407','spawnMemory(a.id)');
assert.equal(events(cast,'skill-copy')[0].skillId,'140709');
assert.equal(new Set(events(cast,'damage-calculation').map(e=>e.jointKey)).size,2);
assert.equal(cast.actors[0].currentHP,1800);assert.equal(cast.actors[1].cCharge,1);
const misha=fifth('1312','a.mishaRefund=true');
assert.equal(misha.sp,3);assert.equal(misha.actors[0].mishaRefund,false);
assert.equal(misha.actors[0].mishaHits,misha.actors[0].resource);
const jy=probe(`b.merit=a.id;b.cCharge=6;beginAction(a);a.actionKind='skill';spendSP();
  coup(a,()=>castRegularSkill(a));castRegularSkill(a);finishSkill(a);
  record(a,'check',0,'xx',null,{hits:lord.hits})`,['1204','1412'],{initialSP:3});
assert.equal(jy.events.at(-1).hits,7);assert.equal(jy.sp,2);
assert.equal(events(run('1504','',5),'skill-copy').length,0);
assert.equal(run('1504','',8).actors[1].cCharge,3);
const frozen=probe("a.debuffs=[{kind:statusRules.controls[0],expires:10}];lordTurn()",['1204']);
assert.equal(events(frozen,'damage-calculation').length,0);
const gone=probe("const m=spawnMemory(a.id);defeat(a,'test');memoryTurn(m)",['1402','1313']);
assert.equal(gone.spirits[0].active,false);assert.equal(gone.actors[0].memoryActive,false);
assert.equal(gone.spirits[0].turn,0);
const e6=probe("spawnMemory(a.id);record(a,'check',0,'xx',null,{pen:stat(a).resPen,spirit:memoStat(memo(a.id)).resPen})",['1402'],{},{1402:{eidolon:6}});
near(e6.events.at(-1).pen,0);near(e6.events.at(-1).spirit,0);
const typed=probe(`buff(a,b.id,'sundayDef',{},2);beginAction(a);
  hit(a,1,[0],'Повелитель молний',{toughness:0});
  hit(a,1,[0],'X',{summon:'lord',toughness:0})`,['1204','1313']);
const [hero,lord]=events(typed,'damage-calculation');
assert.equal(hero.executorType,'hero');assert.equal(lord.executorType,'summon');
near(hero.factors.defense,1/1.84);near(lord.factors.defense,1/1.6);
require('../src/optimizer-engine');
const ids=['1514','1515','1503','1513'];
const fight=T.simulate(ids,Object.fromEntries(ids.map(i=>[i,HSR_OPT.level80TraceProfile(i,D)])),
  {...scene,focus:'1514',targets:3,toughness:120,enemyLevel:95,enemyEffectRes:.4,initialSP:3,cycles:5,energyPercent:50,encounter:'memory15',rollCrits:true},D,true);
const sharks=events(fight,'sharkboo'),waves=events(fight,'wave-start');
assert.deepEqual(sharks.map(e=>e.wave),[1,2]);
for(const [i,e] of sharks.entries()){
  near(e.time-waves[i].time,50);
  assert.ok(waves[i].enemyIds.includes(e.enemyIds[e.targets[0]]));
  assert.ok(events(fight,'damage-calculation').some(x=>x.wave===e.wave&&x.executorId==='sharkboo'));
}
console.log('Companions verified: 9 copy routes, resources and gear, 7 spirits, 3 joint attacks, Sunday and Sharkboo across two waves.');
