// Section 13.04. Compare the rank immediately before each unlock with the unlock itself.
const assert=require('node:assert/strict');
const {probe,near,samples}=require('./roster-probe.cjs');
const cases=[
  [1014,2,'resonanceEarned',[['skill',0,0],['basic',1,1],['ultimate',15,15],['skill',16,15]]],
  [1015,6,null,[['skill',0,20],['basic',0,0]]],
  [1221,2,null,[['followup',0,20],['basic',0,0]]],
  [1302,6,null,[['ultimate',0,30],['skill',0,0]]],
  [1310,1,'fireflySkill',[['skill',0,0],['skill',1,15],['break',1,15],['superbreak',1,15],['basic',1,0]]],
  [1315,1,null,[['basic',0,16],['break',0,16]]],
  [1317,1,'ink',[['basic',0,0],['basic',1,15],['superbreak',1,15]]],
  [1402,2,'aglaeaChain',[['basic',0,0],['basic',1,14],['basic',3,42]]],
  [1404,2,'vendetta',[['skill',0,0],['skill',1,15]]]
];
for(const [id,rank,key,rows] of cases){
  const body=rows.map(([kind,value])=>
    (key?'a.'+key+'='+value+';':'')+'snap(defenseMultiplier(a,0,"'+kind+'"));').join('');
  const run=eidolon=>samples(probe(body,[String(id)],{},{[id]:{eidolon}})).flat();
  const before=run(rank-1),after=run(rank);
  assert.equal(after.length,rows.length);
  rows.forEach(([, ,percent],i)=>near(1/before[i]-1/after[i],percent/100));
}
// Yukong's E4 applies to herself while Bowstrings has at least one stack.
for(const eidolon of [3,4]){
  const r=probe('for(const n of [0,2,1,0]){a.bow=n;snap(stat(a).damage,stat(b).damage);}', ['1207','1106'],{},{1207:{eidolon}});
  const values=samples(r);
  values.forEach(([self,ally],i)=>{
    near(self-values[0][0],eidolon===4&&(i===1||i===2)?.3:0);
    near(ally,values[0][1]);
  });
}
console.log('Section 13.04 verified: nine DEF ignore conditions and Yukong E4.');
