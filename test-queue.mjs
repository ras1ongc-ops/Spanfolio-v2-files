import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const s=fs.readFileSync('server.js','utf8');const code=s.slice(s.indexOf('let busy=false,rerun=false,stopping=false;'),s.indexOf('// Drain queued events'));
let allowed=true,row={id:'x',payload:{m:{id:'x'}}},fail=false,events=[],tasks=[];
const client={query:async(q)=>{events.push(q);if(q.includes('pg_try_advisory_xact_lock'))return {rows:[{locked:allowed}]};return {rows:[]}},release:()=>events.push('release')};
const ctx=vm.createContext({db:{connect:async()=>client,query:async q=>{events.push(q);return {rows:q.includes("RETURNING *")&&row?[row]:[]}}},console:{error:()=>{}},handle:async()=>{events.push('handle');if(fail)throw Error('test');},setImmediate:f=>tasks.push(f)});vm.runInContext(code,ctx);
await ctx.pump();assert(events.some(x=>x.includes("state='done'")));assert(events.indexOf('handle')<events.findIndex(x=>x==='ROLLBACK'));assert.equal(tasks.length,1);tasks=[];events=[];allowed=false;await ctx.pump();assert(!events.includes('handle'));assert(events.includes('release'));assert.equal(tasks.length,0);
allowed=true;fail=true;events=[];await ctx.pump();assert(events.some(x=>x.includes("state='failed'")));assert(!events.some(x=>x.includes("state='done'")));assert(events.some(x=>x.includes("state='queued' AND next_try<=now()")));events=[];row=null;await ctx.pump();assert(!events.includes('handle'));assert(events.includes('release'));
console.log('PASS: single worker lock, lock release, queued-only processing, failure quarantine and no automatic replay (mock SQL).');
