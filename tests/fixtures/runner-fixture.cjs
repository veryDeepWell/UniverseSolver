// Intentionally failing/hanging child processes for the runner's own controls.
switch(process.argv[2]){
 case 'pass': console.log('fixture stdout');console.error('fixture stderr');break;
 case 'fail': console.error('expected fixture failure');process.exitCode=7;break;
 case 'timeout': setInterval(()=>{},1000);break;
 default: throw Error('Unknown runner fixture');
}
