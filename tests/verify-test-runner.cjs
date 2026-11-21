const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {catalog,parse,groups,run}=require('../tester.cjs');
async function main(){
 const tests=catalog();assert.equal(new Set(tests.map(t=>t.id)).size,tests.length);
 for(const t of tests){assert.ok(groups[t.category],t.id);assert.ok(fs.existsSync(path.join(__dirname,'..',t.file)),t.file);assert.ok(Array.isArray(t.args));}
 assert.deepEqual(parse(['--test','a,b','--category','data','--all','--network','--timeout','1000']).tests,['a','b']);
 assert.throws(()=>parse(['--timeout','-1']));assert.throws(()=>parse(['--category']));assert.throws(()=>parse(['--typo']));
 const fixture=kind=>({id:'fixture-'+kind,file:'tests/fixtures/runner-fixture.cjs',args:[kind],category:'tooling'});
 const good=await run(fixture('pass'),3000);assert.equal(good.status,'PASS');assert.equal(good.exitCode,0);assert.match(good.stdout,/fixture stdout/);assert.match(good.stderr,/fixture stderr/);assert.deepEqual(good.input.args,['pass']);assert.match(good.input.testSource,/Intentionally failing/);
 const bad=await run(fixture('fail'),3000);assert.equal(bad.status,'FAIL');assert.equal(bad.exitCode,7);assert.match(bad.stderr,/expected fixture failure/);
 const late=await run(fixture('timeout'),200);assert.equal(late.status,'TIMEOUT');assert.ok(late.durationMs>=190);
 console.log('Runner catalogue, selection validation, isolated PASS/FAIL/TIMEOUT, stdout/stderr and input provenance verified.');
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
