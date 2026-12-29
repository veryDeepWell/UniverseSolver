// Section 06: independent numbers and production-handler lifecycle controls.
// Some overflow/turn-boundary assertions deliberately lock the documented
// model policy; they do not constitute an observation from the live game.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
global.window=global;
for(const file of ['data/game-data','data/supplements','data/aha','equipment-effects','team-engine'])require((file.startsWith('data/')?'../':'../src/')+file+'.js');
const T=HSR_TEAM,B=T.breakRules,L=3767.5533,D=HSR_DATA;
const source=fs.readFileSync(path.join(__dirname,'../src/team-engine.js'),'utf8');
const marker='const initialStats=Object.fromEntries(actors.map(a=>[a.id,stat(a)]));runUlts();';
const near=(a,b)=>assert.ok(Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)),a+' != '+b);
function probe(body,{ids=['1106'],scenario={},profiles={}}={}){
  assert.ok(source.includes(marker));
  const context={HSR_DATA:D,HSR_SUPPLEMENTS,HSR_EQUIPMENT,HSR_ENCOUNTERS,HSR_INCOMING};context.window=context;vm.createContext(context);
  const injected="const a=actors[0];beginAction(a);a.actionKind='skill';"+body+";record(a,'Break fixture end',0,'probe');runUlts();";
  vm.runInContext(source.replace(marker,marker.replace('runUlts();',injected)),context);
  const stats=Object.fromEntries(ids.map(id=>[id,{...T.defaults(id,D),hp:100000,baseHP:1000,atk:1000,baseAtk:500,speed:1,crit:0,critDamage:0,breakEffect:0,policy:'basic',...profiles[id]}]));
  const result=context.HSR_TEAM.simulate(ids,stats,{focus:ids[0],targets:1,cycles:1,enemyLevel:0,toughness:20,initialSP:0,energyPercent:0,seed:42,audit:true,allowPartial:true,...scenario},D,true);
  const end=result.events.findIndex(e=>e.label==='Break fixture end');assert.ok(end>=0);
  return result.events.slice(0,end);
}
const find=(events,label)=>{const e=events.find(e=>e.label===label);assert.ok(e,label);return e;};
near(B.efficiency(9),4);near(B.efficiency(-1),0);near(B.efficiency(2.5),2.5);
near(B.bleedBase(10000,20,false),1600);near(B.bleedBase(10000,20,true),700);
near(B.bleedBase(Infinity,20),7535.1066);
assert.equal(B.windStacks(0,true),3);assert.equal(B.windStacks(3,true),5);assert.equal(B.windStacks(0,false),1);
for(const amount of [0,19,20,25]){
  const events=probe("reduceToughness(a,0,"+amount+",{element:'Fire'});");
  const breaks=events.filter(e=>e.kind==='break');
  assert.equal(breaks.length,amount>=20?1:0);
  if(amount>=20)near(breaks[0].damage,6781.59594); // L × 2 × 1 × .9
  if(amount>0){const e=events.find(e=>e.kind==='toughness');near(e.after,Math.max(0,20-amount));near(e.overflow,Math.max(0,amount-20));}
}
// Element belongs to the packet, not to Pela's native Ice.
const fire=probe("reduceToughness(a,0,20,{element:'Fire'});record(a,'Status',0,'probe',null,{fire:!!dummies[0].breakStatuses.Fire,ice:!!dummies[0].breakStatuses.Ice});breakTick(0);");
assert.equal(find(fire,'Status').fire,true);assert.equal(find(fire,'Status').ice,false);
near(fire.find(e=>e.kind==='break-dot').damage,L);
// Type-specific RES must follow the persisted status after a mixed-element hit.
const resisted=probe("reduceToughness(a,0,20,{element:'Fire'});breakTick(0);",{scenario:{enemyResistances:{Fire:.5,Ice:0}}});
near(resisted.find(e=>e.kind==='break-dot').damage,L*.5);
// Failure of the 150% base-chance debuff does not prevent Break damage.
const immune=probe("reduceToughness(a,0,20,{element:'Fire'});record(a,'No status',0,'probe',null,{count:Object.keys(dummies[0].breakStatuses||{}).length});",{scenario:{enemyEffectRes:1}});
assert.equal(find(immune,'No status').count,0);near(immune.find(e=>e.kind==='break').damage,6781.59594);
// Detonation does not spend duration; the two natural ticks do.
const duration=probe("reduceToughness(a,0,20,{element:'Fire'});breakTick(0,.5,false);record(a,'After detonation',0,'probe',null,{remaining:dummies[0].breakStatuses.Fire.remaining});breakTick(0);breakTick(0);record(a,'Expired',0,'probe',null,{present:!!dummies[0].breakStatuses.Fire});");
assert.equal(find(duration,'After detonation').remaining,2);assert.equal(find(duration,'Expired').present,false);
assert.equal(duration.filter(e=>e.kind==='break-dot').length,3);
near(duration.filter(e=>e.kind==='break-dot')[0].damage,L*.5);
// Independent DoT records, element types and distinct owners are different counts.
const inventory=probe("const d=dummies[0];d.shock={owner:a.id,expires:2,coefficient:1};d.kafkaShock={owner:a.id,expires:2,coefficient:1};d.burn={owner:a.id,expires:-1,coefficient:1};d.breakStatuses={Fire:{owner:a.id,element:'Fire',remaining:2,stacks:1},Ice:{owner:a.id,element:'Ice',remaining:1,stacks:1}};record(a,'Inventory',0,'probe',null,{entries:dotInventory(0).length,types:[...dotTypes(0)].sort(),owners:new Set(dotInventory(0).map(x=>x.owner)).size,debuffs:debuffCount(0)});");
const inv=find(inventory,'Inventory');assert.equal(inv.entries,3);assert.equal(inv.owners,1);assert.deepEqual(Array.from(inv.types),['burn','shock']);assert.equal(inv.debuffs,4);
// Break Wind can stack; Freeze and Entanglement do not become DoTs.
const wind=probe("reduceToughness(a,0,20,{element:'Wind'});onBreak(a,0,true,'Wind');breakTick(0);");
near(wind.find(e=>e.kind==='break-dot').damage,2*L);
const quantum=probe("reduceToughness(a,0,20,{element:'Quantum'});beginAction(a);hit(a,0,[0],'No toughness attack',{toughness:0});record(a,'Quantum stacks',0,'probe',null,{stacks:dummies[0].breakStatuses.Quantum.stacks,types:dotTypes(0).size});breakTick(0);");
assert.equal(find(quantum,'Quantum stacks').stacks,2);assert.equal(find(quantum,'Quantum stacks').types,0);
near(quantum.filter(e=>e.kind==='break').at(-1).damage,1.2*L);
// Start-of-turn DoT sees the broken target, then recovery permits an action.
const recovery=probe("const d=dummies[0];d.toughness=0;d.shock={owner:a.id,expires:2,coefficient:1};enemyTurn(0);",{ids:['1001']}); // Neutral attacker without Pela's trace.
near(recovery.find(e=>e.kind==='damage-calculation'&&e.attackLabel==='Тик DoT').calculated,1000);
assert.equal(recovery.find(e=>e.kind==='enemy-turn').recovered,true);
const frozen=probe("dummies[0].toughness=0;dummies[0].breakFrozen=true;enemyTurn(0);record(a,'Frozen recovery',0,'probe',null,{observedToughness:dummies[0].toughness,distance:dummies[0].distance});");
assert.equal(find(frozen,'Frozen recovery').observedToughness,0);assert.equal(find(frozen,'Frozen recovery').distance,5000);
// Per-packet eligibility cannot leak from target 0 to target 1.
const targets=probe("reduceToughness(a,0,25,{element:'Fire'});reduceToughness(a,1,19,{element:'Fire'});record(a,'Two bars',0,'probe',null,{first:actorValue(0),second:actorValue(1)});function actorValue(i){return a.breakHits[i].broken;}",{scenario:{targets:2}});
assert.equal(find(targets,'Two bars').first,5);assert.equal(find(targets,'Two bars').second,0);
// HMC's active conversion: only the documented overflow bucket converts.
// Single target = 160%; native HMC BE buff = 30%; 5 eligible toughness.
const sb=probe("const h=find('8005');h.hmcUntil=2;reduceToughness(a,0,25,{element:'Fire'});superBreak(a);",{ids:['1106','8005']});
near(sb.find(e=>e.kind==='superbreak').damage,L*.5*1.6*1.3);
// With Dahlia's zone: 10 × 1.5 WBE = 15, all before break.
// Remove entry buffs to isolate BE=0 and her partner conversion rate .6.
const pre=probe("const dh=find('1321');a.buffs=[];dh.dahliaUntil=2;dh.partner=a.id;reduceToughness(a,0,10,{element:'Fire'});superBreak(a);",{ids:['1106','1321']});
near(pre.find(e=>e.kind==='superbreak').damage,L*1.5*.6*.9);
// Exo-toughness accepts a non-weak element. Separate packets exercise the
// rule independently of the unresolved same-packet overflow boundary.
const exo=probe("const d=dummies[0];d.toughness=0;d.exo=8;d.weaknesses=['Ice'];reduceToughness(a,0,8,{element:'Fire'});record(a,'Exo spent',0,'probe',null,{observedExo:d.exo,breaks:d.breaks});",{ids:['1106','1225'],scenario:{encounter:'gepard',enemyHP:100000}});
assert.equal(find(exo,'Exo spent').observedExo,0);assert.equal(find(exo,'Exo spent').breaks,1);
assert.ok(exo.some(e=>e.kind==='break'&&e.label.startsWith('Экзопробитие')));
// Ruan Mei's recovery delay must not bypass start-of-turn DoT.
const rebloom=probe("const d=dummies[0];d.toughness=0;d.rebloom={owner:'1303'};d.shock={owner:a.id,expires:2,coefficient:1};enemyTurn(0);record(a,'Rebloom state',0,'probe',null,{observedToughness:d.toughness,turn:d.turn});",{ids:['1106','1303']});
assert.ok(rebloom.some(e=>e.kind==='damage-calculation'&&e.attackLabel==='Тик DoT'));
assert.equal(find(rebloom,'Rebloom state').observedToughness,0);assert.equal(find(rebloom,'Rebloom state').turn,1);
assert.equal(rebloom.find(e=>e.kind==='enemy-turn').stalled,true);
// Application chronology crosses character/break DoTs; refresh keeps the
// original position. The fixed dotKeys array must not determine tick order.
const chronology=probe("const d=dummies[0];setDot(d,'burn',{owner:a.id,expires:2,coefficient:1});setDot(d,'shock',{owner:a.id,expires:2,coefficient:1});setDot(d,'burn',{owner:a.id,expires:3,coefficient:2});naturalDots(0);");
assert.deepEqual(Array.from(chronology.filter(e=>e.kind==='dot'),e=>e.label),['Тик Горения','Тик DoT']);
const mixed=probe("const d=dummies[0];setDot(d,'shock',{owner:a.id,expires:2,coefficient:1});reduceToughness(a,0,20,{element:'Fire'});setDot(d,'burn',{owner:a.id,expires:2,coefficient:1});naturalDots(0);");
assert.deepEqual(Array.from(mixed.filter(e=>e.kind==='dot'||e.kind==='break-dot'),e=>e.label),['Тик DoT','Эффект пробития · Fire · цель 1','Тик Горения']);
// Arcana is last even when it was inflicted before Shock.
const arcanaOrder=probe("const d=dummies[0];setDot(d,'arcana',{owner:'1307',expires:Infinity,coefficient:2.4});d.arcanaStacks=1;setDot(d,'shock',{owner:a.id,expires:2,coefficient:1});naturalDots(0);",{ids:['1106','1307']});
const naturalLabels=arcanaOrder.filter(e=>e.kind==='dot').map(e=>e.label);
assert.ok(naturalLabels.indexOf('Тик Аркана')>naturalLabels.indexOf('Тик DoT'));
// A lethal first DoT cancels the remaining queue, rather than logging extra
// zero-damage attacks (and triggering their talents) against a corpse.
const lethal=probe("const d=dummies[0];d.hp=1;setDot(d,'burn',{owner:a.id,expires:2,coefficient:1});setDot(d,'shock',{owner:a.id,expires:2,coefficient:1});naturalDots(0);",{scenario:{encounter:'gepard',enemyHP:100000}});
assert.equal(lethal.filter(e=>e.kind==='dot').length,1);
// Both natural ticks happen on the last active turn; break duration cleanup
// happens once, after the complete start-of-turn queue.
const lastTick=probe("const d=dummies[0];d.toughness=0;d.breakStatuses={Fire:{owner:a.id,element:'Fire',remaining:1,stacks:1,appliedOrder:1}};setDot(d,'shock',{owner:a.id,expires:1,coefficient:1});enemyTurn(0);record(a,'Last turn expired',0,'probe',null,{burn:!!d.breakStatuses.Fire,shock:!!d.shock});");
assert.equal(lastTick.filter(e=>e.kind==='dot'||e.kind==='break-dot').length,2);
assert.equal(find(lastTick,'Last turn expired').burn,false);assert.equal(find(lastTick,'Last turn expired').shock,false);
// DoT alone cannot apply Ruan Mei's on-attack recovery mark.
const noDotMark=probe("const m=find('1303');m.meiUltUntil=2;hit(a,1,[0],'Unmarked DoT',{dot:true});record(a,'DoT mark',0,'probe',null,{marked:!!dummies[0].rebloom});",{ids:['1106','1303']});
assert.equal(find(noDotMark,'DoT mark').marked,false);
// User-confirmed single packet: 5 primary + 8 exo + 7 superbreak.
// Remove passive entry buffs so base*WBE is exactly 20.
const both=probe("const d=dummies[0];a.buffs=[];d.toughness=5;d.exo=8;reduceToughness(a,0,20,{element:'Fire'});record(a,'Both bars',0,'probe',null,{primary:d.toughness,observedExo:d.exo,breaks:d.breaks,eligible:a.breakHits[0].broken});superBreak(a);",{ids:['1106','1225']});
const bothState=find(both,'Both bars');assert.equal(bothState.primary,0);assert.equal(bothState.observedExo,0);assert.equal(bothState.breaks,2);
// Fugue's new exo gauge is 40% of max toughness 20 = 8.
assert.equal(bothState.eligible,7);
const consumption=both.find(e=>e.kind==='toughness');assert.equal(consumption.exoSpent,8);assert.equal(consumption.superEligible,7);
assert.equal(consumption.removed+consumption.superEligible,20);
assert.ok(both.some(e=>e.kind==='superbreak'&&e.damage>0));
for(const amount of [5,13]){
  const boundary=probe("const d=dummies[0];a.buffs=[];d.toughness=5;reduceToughness(a,0,"+amount+",{element:'Fire'});record(a,'Boundary',0,'probe',null,{eligible:a.breakHits[0].broken});superBreak(a);",{ids:['1106','1225']});
  assert.equal(find(boundary,'Boundary').eligible,0);
  assert.equal(boundary.filter(e=>e.kind==='superbreak').length,0);
}
console.log('Section 06 numeric and lifecycle controls complete');
