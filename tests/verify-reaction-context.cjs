const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
global.window=global;
for(const file of ['data/game-data','data/supplements','data/aha','equipment-effects','team-engine'])require((file.startsWith('data/')?'../':'../src/')+file+'.js');
const source=fs.readFileSync(path.join(__dirname,'../src/team-engine.js'),'utf8');
const marker='const initialStats=Object.fromEntries(actors.map(a=>[a.id,stat(a)]));runUlts();';
assert.ok(source.includes(marker));
function probe(body,ids=['1106','1220'],profiles={},scenario={}){
  const context=vm.createContext({HSR_DATA,HSR_SUPPLEMENTS,HSR_EQUIPMENT,HSR_ENCOUNTERS,HSR_INCOMING});context.window=context;
  vm.runInContext(source.replace(marker,marker.replace('runUlts();',body+';runUlts();')),context);
  const stats=Object.fromEntries(ids.map(id=>[id,{...HSR_TEAM.defaults(id,HSR_DATA),hp:100000,baseHP:1000,atk:1000,baseAtk:500,crit:0,speed:1,policy:'basic',...profiles[id]}]));
  return context.HSR_TEAM.simulate(ids,stats,{focus:ids[0],targets:1,cycles:1,toughness:0,initialSP:0,energyPercent:0,seed:42,audit:true,allowPartial:true,...scenario},HSR_DATA,true);
}
const setup="const a=actors[0];a.actionKind='skill';beginAction(a);turnOwner=a;turnSPSpent=2;const key=a.actionKey;a.arcanaProcs={0:2};a.breakHits={0:7};a.attackTargets=new Set([0]);";
// Acheron's EX reaction is spent on execution. Control blocks the first
// opportunity, cleansing permits the next one, and a third cannot proc it again.
const ex=probe(`
  const a=actors[0],w=actors[1];
  w.debuffs=[{kind:'freeze',value:0,expires:2}];
  function attempt(){
    dummies[0].knots=1;
    beginAction(a);a.actionKind='basic';hit(a,1,[0],'EX trigger');afterAttack(a);settleFinal();
  }
  attempt();cleanseControl(w,a);attempt();attempt();
`,['1002','1308'],{'1308':{exEidolon:true}});
assert.deepEqual(Array.from(ex.events.filter(e=>e.reaction==='acheronEX'&&['reaction-skipped','reaction-start'].includes(e.kind)),e=>e.reason||e.kind),['controlled','reaction-start']);
assert.equal(ex.breakdown.find(x=>x.id==='1308').followups,1);
// Production 4.8 regressions. Rin has 24 gems, converts two SP (2 x 3),
// then copy and original each bounce 30/3 times. Only one E1 grant.
const rinCode=`const a=actors[0],c=actors[1];c.merit=a.id;c.cCharge=6;a.gems=24;beginAction(a);sixthRegular(a);
record(a,'Gem ledger',0,'probe',null,{gems:a.gems,shadow:a.rinShadow,sp});`;
const rinPair=probe(rinCode,['1508','1412'],{1508:{eidolon:1,policy:'skill'}},{initialSP:4});
const ledger=rinPair.events.find(e=>e.label==='Gem ledger');
assert.deepEqual([ledger.gems,ledger.shadow,ledger.sp,ledger.energy],[0,30,2,30]);
assert.equal(rinPair.events.filter(e=>e.label==='Рин · отскок камня').length,20);
assert.equal(rinPair.events.filter(e=>e.label==='Рин E1 · теневые камни').length,1);
const swan=probe("dummies[1].arcana={owner:'1307'};dotHit(1,'arcana',1,'probe',true)",['1307'],{1307:{novaflare:true}},{targets:3,enemyLevel:80});
const arcana=swan.events.filter(e=>e.kind==='damage-calculation').slice(0,3);
assert.equal(arcana.length,3);
for(const hit of arcana)assert.ok(Math.abs(hit.factors.defense-1/(2-.208-.20))<1e-8);
const yao=probe("sixthUlt(actors[1]);record(actors[0],'Immediate SP',0,'probe')",['1502','8009']);
const immediate=yao.events.filter(e=>e.time===0&&e.actor==='1502'&&e.kind==='damage-calculation');
assert.equal(immediate.filter(e=>e.attackLabel==='Яо Гуан · огни счастья').length,1);
assert.equal(immediate.filter(e=>e.attackLabel==='Яо Гуан · отскок Радости').length,5);
assert.equal(yao.events.find(e=>e.label==='Immediate SP').sp,2);
const archer=probe('', ['1015'],{},{targets:3,prebattle:[{id:'1015'}]});
assert.equal(archer.events.filter(e=>e.kind==='damage-calculation'&&e.attackLabel==='Техника · Арчер').length,3);
// Real nested Feixiao FUA commits damage but resumes the original action.
const nested=probe(setup+"feixiaoFollow(actors[1],0);settleFinal();record(a,'Context restored',0,'probe',null,{sameActor:activeActor===a,sameOwner:turnOwner===a,key:a.actionKey,expected:key,arcana:a.arcanaProcs[0],breakHits:a.breakHits[0],targetCount:a.attackTargets.size,spent:turnSPSpent});");
const resumed=nested.events.find(e=>e.label==='Context restored');
assert.equal(resumed.sameActor,true);assert.equal(resumed.sameOwner,true);
assert.equal(resumed.key,resumed.expected);assert.equal(resumed.sourceAction,resumed.expected);
assert.equal(resumed.arcana,2);assert.equal(resumed.breakHits,7);assert.equal(resumed.targetCount,1);assert.equal(resumed.spent,2);
assert.ok(nested.events.some(e=>e.label==='Бонус-атака Фэйсяо'&&e.damage>0));
// Same-actor interruption must also restore its original action key and maps.
const same=probe(setup+"withActionContext(()=>{beginAction(a);a.arcanaProcs[0]=99;hit(a,1,[0],'Nested packet');});record(a,'Same actor resumed',0,'probe',null,{key:a.actionKey,expected:key,arcana:a.arcanaProcs[0]});");
const own=same.events.find(e=>e.label==='Same actor resumed');
assert.equal(own.key,own.expected);assert.equal(own.arcana,2);
assert.notEqual(same.events.find(e=>e.label==='Nested packet').sourceAction,own.sourceAction);
// Cleanup must run even when a reaction fails; combat outcomes are not rolled back.
const failed=probe(setup+"try{withActionContext(()=>{beginAction(a);gainSP();throw Error('probe');});}catch(error){if(error.message!=='probe')throw error;}record(a,'Exception cleanup',0,'probe',null,{key:a.actionKey,expected:key,owner:turnOwner===a});");
const clean=failed.events.find(e=>e.label==='Exception cleanup');
assert.equal(clean.key,clean.expected);assert.equal(clean.owner,true);assert.equal(clean.sp,1);
const queue=probe(setup+"queueFinal('acheronEX',actors[1]);settleFinal();record(a,'Queue resumed',0,'probe',null,{key:a.actionKey,expected:key,owner:turnOwner===a,active:activeActor===a});",['1106','1308']);
const queued=queue.events.find(e=>e.label==='Queue resumed');
assert.equal(queued.key,queued.expected);assert.equal(queued.owner,true);assert.equal(queued.active,true);
assert.ok(queue.events.some(e=>e.label==='Ахерон EX · бонус-атака'));
// Ready off-turn ultimate + its hooks cannot steal the interrupted actor's context.
const ults=probe(setup+"actors[1].energy=HSR_DATA.characters[actors[1].id].max_sp;runUlts();record(a,'Ultimate resumed',0,'probe',null,{key:a.actionKey,expected:key,owner:turnOwner===a,active:activeActor===a});",['1106','1009']);
const ult=ults.events.find(e=>e.label==='Ultimate resumed');
assert.equal(ult.key,ult.expected);assert.equal(ult.owner,true);assert.equal(ult.active,true);
// A FUA handler and hit() may both call this hook: exactly one Duran stack.
const equipment=probe(setup+"const f=actors[1];beginAction(f);G.followupStart(f,actors);hit(f,1,[0],'Hook probe',{followup:true});record(f,'Duran once',0,'probe',null,{stacks:actors[0].eq.duran});",['1106','1220'],{'1106':{equipment:{cavern:['102','102','102','102'],planar:'315'}}});
assert.equal(equipment.events.find(e=>e.label==='Duran once').stacks,1);
const resumedHook=probe(setup+"const f=actors[1];beginAction(f);G.followupStart(f,actors);withActionContext(()=>{beginAction(f);G.followupStart(f,actors);});G.followupStart(f,actors);record(f,'Resumed FUA hook',0,'probe',null,{stacks:actors[0].eq.duran});",['1106','1220'],{'1106':{equipment:{cavern:['102','102','102','102'],planar:'315'}}});
assert.equal(resumedHook.events.find(e=>e.label==='Resumed FUA hook').stacks,2);
// An ordinary recipient buff applied off turn lasts through its next action.
const outside=probe("const a=actors[0];buff(a,'probe','duration',{damage:.5},1);playTurn(a);record(a,'Off-turn expiry',0,'probe',null,{retained:a.buffs.some(b=>b.key==='duration')});",['1106']);
assert.equal(outside.events.find(e=>e.label==='Off-turn expiry').retained,false);
assert.equal(outside.events.find(e=>e.kind==='damage-calculation').factors.damageBoost,1.5);
// Applied after the recipient's current turn has begun: the same generic
// duration survives this end, and expires at the end of its next normal turn.
const inside=probe("const a=actors[0];a.turn=1;turnOwner=a;beginAction(a);buff(a,'probe','duration',{damage:.5},1);finishTurn(a);record(a,'Own-turn retained',0,'probe',null,{retained:a.buffs.some(b=>b.key==='duration')});playTurn(a);record(a,'Next-turn expiry',0,'probe',null,{retained:a.buffs.some(b=>b.key==='duration')});",['1106']);
assert.equal(inside.events.find(e=>e.label==='Own-turn retained').retained,true);
assert.equal(inside.events.find(e=>e.label==='Next-turn expiry').retained,false);
// The final turn's buff is still present for an Ultimate inserted after BA.
const last=probe("const a=actors[0];buff(a,'probe','last',{damage:.5},1);a.turn=1;turnOwner=a;beginAction(a);a.energy=HSR_DATA.characters[a.id].max_sp;finishTurn(a);",['1106']);
assert.equal(last.events.find(e=>e.kind==='damage-calculation'&&e.damageKind==='ultimate').factors.damageBoost,1.5);
assert.ok(last.events.findIndex(e=>e.kind==='damage-calculation')<last.events.findIndex(e=>e.kind==='buff-expired'));
// Seele's pending extra action retains external character AND equipment
// buffs. Neither gets a free additional ordinary turn after Resurgence.
const resurgence=probe("const a=actors[0];a.turn=1;turnOwner=a;beginAction(a);a.buffs.push({source:'probe',key:'last',values:{critDamage:.5},expires:1});a.eq.timed.ice={critDamage:.25,expires:1};a.seeleExtraPending=true;finishTurn(a);record(a,'Before resurgence',0,'probe',null,{gear:!!a.eq.timed.ice,external:a.buffs.some(b=>b.key==='last')});seeleExtraTurn(a);record(a,'After resurgence',0,'probe',null,{gear:!!a.eq.timed.ice,external:a.buffs.some(b=>b.key==='last'),turn:a.turn});",['1102']);
const beforeExtra=resurgence.events.find(e=>e.label==='Before resurgence'),afterExtra=resurgence.events.find(e=>e.label==='After resurgence');
assert.equal(beforeExtra.gear,true);assert.equal(beforeExtra.external,true);
assert.equal(afterExtra.gear,false);assert.equal(afterExtra.external,false);assert.equal(afterExtra.turn,1);
// Opening aura calculations independent of lineup for these untargeted effects.
const openingA=probe('', ['1106','1303']),openingB=probe('', ['1303','1106']);
for(const id of ['1106','1303'])assert.equal(JSON.stringify(openingA.initialStats[id]),JSON.stringify(openingB.initialStats[id]));
// A recognized follow-up action may pass a pending Resurgence, even behind a
// extra turn. The dormant Godslayer is a queue control, not a Seele ability.
// Its handler never executes in this fixture. A ready Ultimate also waits.
const priority=probe("const a=actors[0];a.seeleExtraPending=true;a.energy=HSR_DATA.characters[a.id].max_sp;queueFinal('godslayer',a);queueFinal('acheronEX',actors[1]);runUlts();record(a,'Priority probe',0,'probe',null,{queued:finalQueue.map(e=>e.kind),ults:a.ults,pending:a.seeleExtraPending});finalQueue.length=0;a.seeleExtraPending=false;a.energy=0;",['1102','1308']);
const priorityEvent=priority.events.find(e=>e.label==='Priority probe');
assert.deepEqual(Array.from(priorityEvent.queued),['godslayer']);assert.equal(priorityEvent.ults,0);assert.equal(priorityEvent.pending,true);
assert.ok(priority.events.some(e=>e.label==='Ахерон EX · бонус-атака'));
// Three incoming hits are ONE action: an Ultimate becoming ready on the
// first hit cannot execute until the action closes. It can Freeze before a
// second separate action, cancelling it. Synthetic attacks are not Gepard data.
const windowBody="const a=actors[0],original=incomingHit;incomingHit=function(...args){original(...args);a.energy=HSR_DATA.characters[a.id].max_sp;runUlts();};enemyActionSequence(0,[{name:'First enemy action',power:10},{name:'Second enemy action',power:10}]);";
const frozenWindow=probe(windowBody,['1312'],{'1312':{effectHit:10}},{incomingHits:3});
const firstHits=frozenWindow.events.map((e,index)=>[e,index]).filter(([e])=>e.kind==='incoming'&&e.label.startsWith('First enemy action'));
assert.equal(firstHits.length,3);
const firstUltimate=frozenWindow.events.findIndex(e=>e.kind==='damage-calculation'&&e.damageKind==='ultimate');
assert.ok(firstUltimate>firstHits[2][1]);
assert.ok(!frozenWindow.events.some(e=>e.kind==='incoming'&&e.label.startsWith('Second enemy action')));
assert.equal(frozenWindow.events.find(e=>e.kind==='enemy-actions-cancelled').reason,'freeze');
const openWindow=probe(windowBody,['1106'],{}, {incomingHits:3});
assert.equal(openWindow.events.filter(e=>e.kind==='incoming'&&e.label.startsWith('Second enemy action')).length,3);
const brokenWindow=probe(windowBody,['1106'],{}, {incomingHits:3,toughness:10});
assert.equal(brokenWindow.events.find(e=>e.kind==='enemy-actions-cancelled').reason,'break');
const replaced=probe("const original=trainingAttack;trainingAttack=function(...args){original(...args);dummies[0]={...dummies[0]};};enemyActionSequence(0,[{name:'Old phase',power:1},{name:'Invalid continuation',power:1}]);",['1106']);
assert.equal(replaced.events.find(e=>e.kind==='enemy-actions-cancelled').reason,'phase');
// A ready FUA outranks a lower-priority queued action even without Resurgence.
const ordered=probe("seeleAutomaticSkill=function(a){record(a,'Deferred control');};queueFinal('seeleSkill',actors[0],{actionType:'deferred-action'});queueFinal('acheronEX',actors[1]);settleFinal();",['1106','1308']);
assert.deepEqual(Array.from(ordered.events.filter(e=>e.kind==='reaction-start').slice(0,2),e=>e.reaction),['acheronEX','seeleSkill']);
// Above uses an explicit synthetic low-priority override. Actual automatic
// actions now follow the user-authorized standard policy and retain FIFO.
const standard=probe("const a=actors[0];a.seeleExtraPending=true;seeleAutomaticSkill=function(a){record(a,'Automatic control');};queueFinal('seeleSkill',a);queueFinal('acheronEX',actors[1]);settleFinal();a.seeleExtraPending=false;",['1102','1308']);
const standardStarts=standard.events.filter(e=>e.kind==='reaction-start');
assert.deepEqual(Array.from(standardStarts.slice(0,2),e=>e.reaction),['seeleSkill','acheronEX']);
assert.equal(standardStarts[0].orderingBasis,'standard-model-policy');
// Queue scheduling must not reclassify the actual ability's damage. Wave's
// solo FUA exception remains its kit rule, not a consequence of queue type.
for(const fixture of [
  {kind:'seeleSkill',ids:['1102'],profiles:{'1102':{novaflare:true}},expected:'skill'},
  {kind:'nova',ids:['1510'],profiles:{},expected:'skill'},
  {kind:'wave',ids:['1513'],profiles:{},expected:'followup'},
  {kind:'wave',ids:['1513','1506'],profiles:{},expected:'elation'}
]){
  const result=probe("queueFinal('"+fixture.kind+"',actors[0],{index:0});settleFinal();record(actors[0],'Automatic fixture end',0,'probe');",fixture.ids,fixture.profiles);
  const end=result.events.findIndex(e=>e.label==='Automatic fixture end');
  const hits=result.events.slice(0,end).filter(e=>e.kind==='damage-calculation'&&e.actor===fixture.ids[0]);
  assert.ok(hits.length>0,fixture.kind+' must execute');
  assert.ok(hits.every(e=>e.damageKind===fixture.expected),fixture.kind+' keeps its ability damage classification');
}
// A real SP-triggered box waits until the paid ability has finished. Each
// box is a separate additional-damage action; gifts must not finance that
// ability early or count as a FUA for Duran. Two ready boxes keep FIFO.
const boxes=probe("const a=actors[0],w=actors[1];w.godmode=true;w.bangers=[{value:20,expires:99}];a.actionKind='skill';beginAction(a);const paid=a.actionKey;sp=1;spendSP();record(a,'Paid skill began',0,'probe',null,{boxes:w.boxCounter||0,queued:finalQueue.length});hit(a,1,[0],'Paid skill packet');record(a,'Paid skill ended',0,'probe',null,{boxes:w.boxCounter||0});queueFinal('box',w);settleFinal();record(a,'Boxes completed',0,'probe',null,{boxes:w.boxCounter,paid,restored:a.actionKey,stacks:a.eq.duran||0});",['1106','1506'],{'1106':{equipment:{cavern:Array(4).fill('103'),planar:'315'}}},{wolfBoxGift:'sp'});
assert.equal(boxes.events.find(e=>e.label==='Paid skill began').queued,1);
assert.equal(boxes.events.find(e=>e.label==='Paid skill ended').boxes,0);
const boxStarts=boxes.events.filter(e=>e.kind==='reaction-start'&&e.reaction==='box');
const boxEnd=boxes.events.find(e=>e.label==='Boxes completed');
const boxHits=boxes.events.slice(0,boxes.events.indexOf(boxEnd)).filter(e=>e.kind==='damage-calculation'&&e.actor==='1506');
assert.equal(boxEnd.boxes,2);assert.equal(boxEnd.restored,boxEnd.paid);assert.equal(boxEnd.stacks,0);
assert.equal(boxes.finalSP,4);
assert.equal(boxStarts.length,2);assert.equal(boxHits.length,2);
assert.ok(boxes.events.indexOf(boxStarts[0])>boxes.events.findIndex(e=>e.label==='Paid skill ended'));
assert.ok(boxStarts.every(e=>e.triggerAction===boxEnd.paid));
assert.ok(boxHits.every(e=>e.damageKind==='additional'&&e.sourceAction!==boxEnd.paid));
assert.notEqual(boxHits[0].sourceAction,boxHits[1].sourceAction);
// On its final remaining turn, Certified Banger still powers the reaction
// caused by that action. Expire it after the reaction window, not before.
const lastBanger=probe("const w=actors[0];w.turn=1;w.godmode=true;w.bangers=[{value:20,expires:1}];w.actionKind='skill';turnOwner=w;beginAction(w);sp=1;spendSP();hit(w,1,[0],'Final Banger skill');finishTurn(w);record(w,'Final Banger completed',0,'probe',null,{boxes:w.boxCounter||0,banger:banger(w)});",['1506'],{}, {wolfBoxGift:'sp'});
const bangerEnd=lastBanger.events.find(e=>e.label==='Final Banger completed');
assert.equal(bangerEnd.boxes,1);assert.equal(bangerEnd.banger,0);
// A reaction made ready by one Ultimate must resolve before the next ready
// Ultimate. A nested attempt to run Ults inside that reaction must wait for
// the entire automatic action, not interrupt it between its packets.
const betweenUlts=probe("for(const a of actors.slice(0,2))a.energy=HSR_DATA.characters[a.id].max_sp;const original=afterUlt;afterUlt=function(a){original(a);if(a===actors[0])queueFinal('acheronEX',actors[2]);};acheronEX=function(a){beginAction(a);record(a,'Reaction packet one');runUlts();record(a,'Reaction packet two');};runUlts();",['1106','1103','1308']);
const firstReaction=betweenUlts.events.findIndex(e=>e.label==='Reaction packet one');
const lastReaction=betweenUlts.events.findIndex(e=>e.label==='Reaction packet two');
const secondUlt=betweenUlts.events.findIndex(e=>e.kind==='damage-calculation'&&e.damageKind==='ultimate'&&e.actor==='1103');
assert.ok(firstReaction>=0&&lastReaction>firstReaction&&secondUlt>lastReaction);
// Demiurge's Story action is an extra turn: its duration clock stays fixed,
// an expiring external buff survives, and no Ultimate interrupts that action.
const demi=probe("const c=actors[0],m=spawnMemory(c.id),ally=actors[1];m.unit.turn=2;m.unit.buffs.push({source:'probe',key:'memoryCrit',values:{critDamage:.3},expires:2});ally.energy=HSR_DATA.characters[ally.id].max_sp;const original=memoHit;memoHit=function(...args){original(...args);runUlts();};queueFinal('demi',c,{attack:true});settleFinal();record(c,'Demi extra completed',0,'probe',null,{clock:m.unit.turn,buff:m.unit.buffs.some(b=>b.key==='memoryCrit'),allyUlts:ally.ults,extra:m.extraTurns});runUlts();",['1415','1106']);
const demiCompleted=demi.events.find(e=>e.label==='Demi extra completed');
assert.equal(demiCompleted.clock,2);assert.equal(demiCompleted.buff,true);
assert.equal(demiCompleted.allyUlts,0);assert.equal(demiCompleted.extra,1);
assert.ok(demi.events.findIndex(e=>e.kind==='damage-calculation'&&e.damageKind==='ultimate')>demi.events.indexOf(demiCompleted));
const controlledOwner=probe("const c=actors[0],m=spawnMemory(c.id);c.debuffs=[{kind:'freeze',expires:5}];queueFinal('demi',c,{attack:true});settleFinal();record(c,'Independent executor',0,'probe',null,{extra:m.extraTurns||0});",['1415']);
assert.equal(controlledOwner.events.find(e=>e.label==='Independent executor').extra,1,'Owner control is not the memosprite control state');
// Nova Assist is an ordinary action choice, after the user's start-of-turn
// processing. A companion's continuation is extra and explicitly allows Ult.
const novaStart="const a=actors[0],n=actors[1];a.energy=HSR_DATA.characters[a.id].max_sp-4;const original=novaAssist;novaAssist=function(...args){record(a,'Assist clock',0,'probe',null,{normal:a.normal,turn:a.turn});return original(...args);};playTurn(a);while(extraTurns.length)takeExtraTurn(extraTurns.shift());record(a,'Assist completed',0,'probe',null,{normal:a.normal,turn:a.turn,distance:a.distance,uses:n.assistUses});";
const companion=probe(novaStart,['1002','1510']);
const assistClock=companion.events.find(e=>e.label==='Assist clock');
assert.equal(assistClock.normal,1);assert.equal(assistClock.turn,1);
const continuation=companion.events.find(e=>e.kind==='extra-turn'&&e.actor==='1002');
assert.equal(continuation.normalTurns,1);assert.equal(continuation.turnCounter,1);assert.equal(continuation.allowsUltimate,true);
const assistEnd=companion.events.find(e=>e.label==='Assist completed');
assert.equal(assistEnd.normal,1);assert.equal(assistEnd.turn,1);assert.equal(assistEnd.distance,10000);
const basicIndex=companion.events.findIndex(e=>e.kind==='damage-calculation'&&e.damageKind==='basic'&&e.actor==='1002');
const ultimateIndex=companion.events.findIndex(e=>e.kind==='damage-calculation'&&e.damageKind==='ultimate'&&e.actor==='1002');
assert.ok(ultimateIndex>companion.events.indexOf(continuation)&&ultimateIndex<basicIndex,'Ultimate permitted in Nova continuation before BA');
const replacedTurn=probe(novaStart,['1106','1510'],{}, {novaAssistPolicy:'all'});
assert.equal(replacedTurn.events.find(e=>e.label==='Assist completed').normal,1);
assert.equal(replacedTurn.events.find(e=>e.label==='Assist completed').turn,1);
assert.ok(!replacedTurn.events.some(e=>e.kind==='extra-turn'&&e.actor==='1106'));
assert.equal(replacedTurn.finalSP,0,'A non-companion E0 Assist spends the action without a BA');
const novaE2=probe(novaStart,['1106','1510'],{'1510':{eidolon:2}},{novaAssistPolicy:'all'});
assert.ok(novaE2.events.some(e=>e.kind==='extra-turn'&&e.actor==='1106'));
assert.equal(novaE2.finalSP,1);
const frozenAssist=probe("const a=actors[0],n=actors[1];a.debuffs=[{kind:'freeze',expires:5}];playTurn(a);record(a,'Frozen Assist',0,'probe',null,{uses:n.assistUses,normal:a.normal});",['1002','1510']);
assert.equal(frozenAssist.events.find(e=>e.label==='Frozen Assist').uses,1);
assert.ok(!frozenAssist.events.some(e=>e.label==='Звездопроходец · поддержка'));
// Both protocol-triggered Assist abilities generate 18 base Energy. ERR
// applies; only an ally actively choosing Assist receives the extra 4 Energy.
for(const automatic of [true,false]){
  const energyResult=probe(`const n=actors[1],a=actors[0];novaAssist(n,${automatic?'n':'a'},${automatic});record(n,'Assist Energy',0,'probe',null,{owner:n.energy,user:a.energy,uses:n.assistUses});`,['1106','1510'],{'1510':{energyRegen:1.5}});
  const value=energyResult.events.find(e=>e.label==='Assist Energy');
  assert.equal(value.owner,27);assert.equal(value.user,automatic?0:4);assert.equal(value.uses,1);
  assert.equal(energyResult.finalSP,0);
}
const twoSubspace=probe("record(actors[0],'Subspace nonstack',0,'probe',null,{be:breakValue(actors[0])});",['1106','1105'],Object.fromEntries(['1106','1105'].map(id=>[id,{speed:150,baseSpeed:100,equipment:{cavern:Array(4).fill('103'),planar:'330'}}])));
assert.equal(twoSubspace.events.find(e=>e.label==='Subspace nonstack').be,.18);
assert.equal(twoSubspace.events.filter(e=>e.label.startsWith('Подпространственный центр')).length,1);
console.log('Verified reaction contexts, Nova Assist clocks/Ultimate/Energy and entry-only nonstacking Subspace bonus.');
