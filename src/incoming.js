/* One incoming packet, independent of the action queue and mutable combat state. */
(function installIncoming(root){
  const shields=['shield','avenShield','marchShield','trailShield','dragonShield','luochaShield'];
  function hit({power,level,defense,resistance=0,penetration=0,vulnerability=0,reductions=[],layers=[]}){
    if(!Number.isFinite(power)||power<0||!Number.isInteger(level)||level<0||level>100||
       !Number.isFinite(defense)||!Number.isFinite(resistance)||!Number.isFinite(penetration)||
       !Number.isFinite(vulnerability)||vulnerability<0||
       reductions.some(n=>!Number.isFinite(n)||n<0||n>1)||
       layers.some(n=>!Number.isFinite(n)||n<0))throw Error('Некорректные параметры входящего урона.');
    const constant=200+10*level;
    const factors={
      defense:constant/(constant+Math.max(0,defense)),
      resistance:1-Math.max(-1,Math.min(.9,resistance-penetration)),
      reduction:reductions.reduce((value,r)=>value*(1-r),1),
      vulnerability:1+vulnerability
    };
    const damage=power*factors.defense*factors.resistance*factors.reduction*factors.vulnerability;
    if(!Number.isFinite(damage))throw Error('Неконечный входящий урон.');
    // Independent shields lose the same damage concurrently. Only the largest
    // absorbed portion counts toward HP protection; it is never summed.
    const blocked=Math.min(damage,Math.max(0,...layers));
    return {factors,damage,blocked,remaining:damage-blocked,layers:layers.map(n=>Math.max(0,n-damage))};
  }
  const api={hit,shields:Object.freeze(shields),rulesSource:()=>installIncoming.toString()};
  root.HSR_INCOMING=api;
  if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
