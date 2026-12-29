// Section 13.01
const assert=require('node:assert/strict'),vm=require('node:vm');
const {T,D,source,scene,near,probe,events,samples,hits,boss}=require('./roster-probe.cjs');

// Validate the simulation's runtime table too. A cast with hard-coded scaling
// still needs its own damage control even if this lookup succeeds.
{
  const c={HSR_DATA,HSR_SUPPLEMENTS,HSR_EQUIPMENT,HSR_ENCOUNTERS,HSR_INCOMING};c.window=c;
  const rankMarker='    function params(id,suffix,base=';
  assert.ok(source.includes(rankMarker));
  vm.runInNewContext(source.replace(rankMarker,'    return {skillLevels,initialStats:{},breakdown:[],memories:[],events:[]};\n'+rankMarker),c);
  const ids=Object.keys(T.models).filter(id=>T.canonical(id)===id);
  assert.equal(ids.length,96);
  let count=0;
  for(const id of ids)for(const novaflare of T.novaflareModels.has(id)?[false,true]:[false]){
    const expected={};
    for(let eidolon=0;eidolon<=6;eidolon++){
      if(eidolon){
        const rank=D.characters[id].ranks[eidolon-1];
        for(const row of D.character_ranks[novaflare?'1'+rank:rank].level_up_skills)
          expected[row.id]=(expected[row.id]||0)+row.num;
      }
      const profiles={[id]:{...T.defaults(id,D),eidolon,novaflare}};
      const r=c.HSR_TEAM.simulate([id],profiles,scene,D,true);
      assert.deepEqual({...r.skillLevels},expected,id+' E'+eidolon+(novaflare?' Nova':''));
      count++;
    }
  }
  assert.equal(count,106*7);
}

// 1002. HP is read per enemy, including the boundary and the next hit.
{
  const r=probe(`
    const e=dummies[0];e.hp=e.maxHP/2;
    beginAction(a);hit(a,.01,[0,1],'pair');hit(a,.01,[0],'next');
    a.distance=9000;a.actionKind='ultimate';dummies[1].hp=1;
    hit(a,1,[1],'kill');
  `,['1002'],boss,{1002:{eidolon:4}});
  assert.deepEqual(hits(r).map(e=>e.stats.crit),[.12,.12,0,0]);
  assert.equal(r.initialStats['1002'].crit,0);
  assert.equal(r.actors[0].distance,0);
  const phase=probe("a.distance=9000;enemyDamage(0,1e9,a,'ultimate')",['1002'],boss,{1002:{eidolon:4}});
  assert.equal(phase.actors[0].distance,9000);
  for(const [eidolon,cooldown] of [[1,2],[2,1]]){
    const t=probe("assist(a,b);hit(a,1,[0],'dummy')",['1002','1101'],{},{1002:{eidolon}});
    assert.equal(t.actors[0].danReadyTurn,cooldown);
    near(hits(t)[0].stats.crit,.12);
  }
}

// 1101. A non-weak enemy must not spend the follow-up for this turn.
{
  const r=probe(`
    function fire(i){
      beginAction(a);a.actionKind='basic';hit(a,.01,[i],'t');
      afterAttack(a,false,'basic');settleFinal();snap(b.followups,b.energy);
    }
    dummies[0].weaknesses=[];dummies[1].weaknesses=['Wind'];
    fire(0);fire(1);fire(1);b.turn++;fire(1);
  `,['1002','1101'],boss,{1101:{eidolon:4}});
  assert.deepEqual(samples(r),[[0,0],[1,5],[1,5],[2,10]]);
  for(const e of hits(r).filter(x=>x.actor==='1101')){
    assert.equal(e.targets[0],1);near(e.coefficient,.8);
  }
}

// 1106. One successful dispel arms just the next attack. A locked buff cannot arm it.
for(const removable of [true,false]){
  const r=probe(`
    dummies[0].buffs=[{kind:'atk',expires:3,dispellable:${removable}}];
    a.actionKind='skill';beginAction(a);castRegularSkill(a);
    snap(stat(a).speed,!!a.pelaNext);regular(a);regular(a);
  `,['1106'],{initialSP:3},{1106:{eidolon:2,baseSpeed:100,speed:100}});
  assert.deepEqual(samples(r),[[removable?110:100,removable]]);
  assert.deepEqual(hits(r).map(e=>e.factors.damageBoost),[1,removable?1.2:1,1]);
  near(r.initialStats['1106'].effectHit,.1);
}
{
  const r=probe("a.actionKind='skill';beginAction(a);castRegularSkill(a)",['1106'],{initialSP:3},{1106:{eidolon:6,effectHit:1}});
  assert.equal(r.dummies[0].pelaIceUntil,2);
  assert.equal(hits(r).at(-1).coefficient,.4);
  near(hits(r).at(-1).factors.damageBoost,1.2);
}

// 1202 E2 belongs to the killer, 1106 E1 to Pela. Two kills, one turn.
{
  const r=probe(`
    beginAction(b);castRegularSkill(b);
    enemyDamage(1,1e9,a,'basic');snap(a.energy,c.energy);
    enemyDamage(2,1e9,a,'basic');snap(a.energy,c.energy);
  `,['1002','1202','1106'],{...boss,focus:'1002',initialSP:3},{1202:{eidolon:2},1106:{eidolon:1}});
  assert.deepEqual(samples(r),[[15,5],[25,10]]);
}

// 1303. The trace adds 20% BE. Only completed increments count.
{
  const r=probe(`b.meiSkillUntil=2;
    for(const value of [1.099,1.10,1.60,1.80]){b.s.breakEffect=value;snap(stat(a).damage)}
  `,['1002','1303']);
  samples(r).forEach(([v],i)=>near(v,[.32,.38,.68,.68][i]));
}

// 1309. Control only, resistance during Concerto only.
{
  const r=probe(`
    ult(b);snap(stat(a).effectRes,controlled(a));now=b.concertoUntil;snap(stat(a).effectRes);
  `,['1002','1309'],{initialDebuffs:[{id:'1002',kind:'freeze',turns:2,value:0},
    {id:'1002',kind:'defDown',turns:2,value:.1}],energyPercent:100},{1309:{eidolon:4}});
  assert.deepEqual(samples(r),[[.5,false],[0]]);
  assert.equal(r.actors[0].debuffs[0].kind,'defDown');
}

// 1503. Two points of Certified Banger cover 400 HP across two party members.
{
  const r=probe(`
    addBanger(a,2);
    receiveEnemyDamage(b,500,{name:'test'},1,1,0);snap(banger(a),b.currentHP,stat(b).effectRes);
    a.currentHP=1500;receiveEnemyDamage(a,500,{name:'test'},1,1,0);snap(banger(a),a.currentHP,stat(a).effectRes);
  `,['1503','1002']);
  assert.deepEqual(samples(r),[[.5,2800,.5],[0,1250,0]]);
  assert.deepEqual(events(r,'incoming').map(e=>[e.damageBeforeShield,e.pearlAbsorbed,e.hpLoss]),[[500,300,200],[350,100,250]]);
  const shield=probe(`addBanger(a,2);giveShield(b,'avenShield',{amount:200,expires:3});
    receiveEnemyDamage(b,500,{name:'test'},1,1,0);snap(banger(a),b.currentHP)`,['1503','1002']);
  assert.deepEqual(samples(shield),[[1.1,2880]]);
  const rescue=probe("for(let i=0;i<3;i++){b.currentHP=0;resolveLethals();snap(b.currentHP,a.pearlRevives)}",['1503','1002'],{},{1503:{eidolon:1}});
  assert.deepEqual(samples(rescue),[[1500,1],[1500,2],[0,2]]);
  assert.equal(rescue.actors[1].defeated,true);
  const budget=probe(`for(let i=0;i<13;i++){sixthStartTurn(b);if(i===0)a.bangers=[]}
    snap(banger(a));sixthStartTurn(a);snap(banger(a));`,['1503','1002']);
  assert.deepEqual(samples(budget),[[45],[50]]);
  const thresholds=probe("for(const v of [2399,2400,2499,2500,6000,6200]){a.s.def=v;snap(elation(a))}",['1503']);
  samples(thresholds).forEach(([v],i)=>near(v,[0,.32,.32,.35,1.4,1.4][i]));
  const refund=probe("sixthAfterUlt(b);sixthAfterUlt(b)",['1503','1513'],{focus:'1513',prebattle:[{id:'1503',ally:'1513'}]});
  assert.equal(refund.actors[0].energy,90);
  const last=probe(`a.pearlLearn=1;a.pearlModel=b.id;regular(a);snap(a.pearlLearn,a.energy,stat(b).resPen);regular(a)`,
    ['1503','1002'],{initialDebuffs:[{id:'1002',kind:'defDown',turns:2,value:.1}]},{1503:{def:1000,eidolon:6}});
  assert.deepEqual(samples(last),[[0,30,0]]);
  assert.equal(events(last,'cleanse').length,1);
  near(hits(last)[0].baseDamage,1100);near(hits(last).at(-1).baseDamage,990);
  assert.equal(hits(last).filter(e=>e.attackLabel.includes('E6')).length,1);
}

// 1513. The first two skills are ordinary. E6 preserves Fervor on the third,
// then the Aha Instant consumes it before the new E2 grant.
{
  const r=probe(`
    waveFervor(a,10);settleFinal();waveFervor(a,6);settleFinal();waveFervor(a,6);settleFinal();
    snap(a.fervor,a.waveSkills,a.energy);ahaTurn(5);snap(a.fervor,a.waveSkills,a.energy);
  `,['1513','1503'],{},{1513:{eidolon:6}});
  assert.deepEqual(samples(r),[[34,3,15],[4,4,20]]);
  assert.deepEqual(events(r,'wave-skill').map(e=>[e.instant,e.enhanced,e.fervorHits]),
    [[false,false,0],[false,false,0],[false,true,30],[true,true,34]]);
  const count=label=>hits(r).filter(e=>e.attackLabel===label).length;
  assert.equal(count('Прибой · Поднимем бокалы!'),4);
  assert.equal(count('Прибой · Ставлю всё!'),10);
  assert.equal(count('Прибой · расход Пыла'),64);
  const cap=probe("waveFervor(a,60);settleFinal()",['1513'],{},{1513:{eidolon:2}});
  assert.equal(cap.actors[0].fervor,50);
  assert.equal(events(cap,'wave-skill').length,5);
  const speed=probe("for(const v of [139,140.9,141,350]){a.s.speed=v;snap(elation(a))}",['1513']);
  samples(speed).forEach(([v],i)=>near(v,[0,.3,.31,2.3][i]));
}

// 1514 and 1515. Count each provider once and transfer the mark before
// Sharkboo selects a target. The two link orders are in verify-release48.
{
  const buffs=probe(`
    const observe=()=>snap(stat(a).critDamage,stat(a).damage);
    observe();b.meiSkillUntil=2;b.meiUltUntil=2;observe();
    c.robinSkillUntil=2;observe();c.turn=2;observe();
  `,['1514','1303','1309']);
  const [start,one,two,end]=samples(buffs);
  near(one[0],start[0]);near(two[0]-one[0],.64);near(two[1]-one[1],.5+.48);
  assert.deepEqual(end,one);
  const mark=probe(`
    for(const i of allTargets())delete dummies[i].biteMark;
    dummies[0].hp=100;dummies[1].hp=200;dummies[2].hp=300;sharkAttack();
  `,['1514','1515'],boss);
  assert.equal(events(mark,'sharkboo')[0].targets[0],2);
  const duo=probe("syncopate(4);snap(stat(a).critDamage);syncopate(10);snap(stat(a).critDamage)",['1514','1515'],{},{1515:{eidolon:2}});
  const [first,second]=samples(duo);near(second[0]-first[0],.24);
}

console.log('Section 13.01 verified: target HP, kills, dispels, thresholds, control, Pearl, Waveflair and link partners.');
