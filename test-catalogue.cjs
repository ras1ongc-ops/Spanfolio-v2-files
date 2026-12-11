const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'server.js'),'utf8');
const cut=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
const waCatalogues=JSON.parse(fs.readFileSync(path.join(__dirname,'wa-catalogues.json')));
let calls=[],fail='',missing=false;
const ctx={waCatalogues,FormData,Blob,Buffer,env:{PHONE_NUMBER_ID:'123'},digits:x=>x,console:{warn:()=>{}},money:v=>'₹'+Number(v).toLocaleString('en-IN'),graph:async(p,form)=>{assert.equal(p,'123/media');assert.equal(form.get('type'),'image/jpeg');assert(form.get('file').size>0);calls.push(['upload',form.get('file').name]);if(fail==='upload')throw Error('upload rejected');return missing?{}:{id:'media-1'}},send:async(c,p)=>{calls.push(['image',p]);if(fail==='send')throw Error('send rejected')},text:async(c,b)=>calls.push(['text',b]),listMenu:async(c,b,sections,button,heading)=>calls.push(['list',sections,button,heading])};
vm.createContext(ctx);vm.runInContext(cut('const tender=','const main=')+cut('const packageNames=','function chooseCombined')+cut('const waService=','async function browseCatalogues')+cut('async function sendSelectionCatalogue','function waRequestSummary'),ctx);
(async()=>{
for(const key of Object.keys(waCatalogues)){calls=[];const s={category:key[0]==='t'?'Tender':'Contract',index:Number(key[1])};await ctx.showSelection('1',s);assert.deepEqual(calls.map(x=>x[0]),['upload','image','list']);assert.equal(calls[0][1],`spanfolio-${key}.jpg`);assert.equal(calls[1][1].image.id,'media-1');assert.equal(calls[2][2],'Select plan');assert(calls[2][1].flatMap(x=>x[1]).length<=10);}
for(const f of ['upload','send']){calls=[];fail=f;await ctx.showSelection('1',{category:'Tender',index:2});assert.deepEqual(calls.slice(-2).map(x=>x[0]),['text','list']);assert.match(calls.at(-2)[1],/Full Tender Quoting/);}fail='';missing=true;calls=[];await ctx.showSelection('1',{category:'Tender',index:2});assert.deepEqual(calls.map(x=>x[0]),['upload','text','list']);missing=false;
calls=[];const art=waCatalogues.t2;delete waCatalogues.t2;await ctx.showSelection('1',{category:'Tender',index:2});assert.deepEqual(calls.map(x=>x[0]),['text','list']);waCatalogues.t2=art;
calls=[];await ctx.showSelection('1',{category:'Tender',index:2},false);assert.deepEqual(calls.map(x=>x[0]),['list']);
console.log('PASS: 10 service catalogues before list, correct media key, <=10 rows, upload/send/missing ID/missing asset fallbacks, no duplicate catalogue for Choose plan.');
})().catch(e=>{console.error(e);process.exit(1)});
