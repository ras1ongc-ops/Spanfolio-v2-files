// V18.1: shared startup and HTTP hardening; no external services.
export function publicOrigin(value){
 const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('PUBLIC_URL / RENDER_EXTERNAL_URL must be an HTTPS origin, without a path or credentials');return u.origin;
}
export function browserWriteAllowed(req,origin){
 if(['GET','HEAD','OPTIONS'].includes(req.method)||req.path==='/webhook')return true;
 const supplied=req.get('origin'),site=req.get('sec-fetch-site');
 if(supplied&&supplied!==origin)return false;
 if(site==='cross-site')return false;
 return true; // non-browser clients still require route-level credentials or bearer token
}
export const securityHeaders={
 'Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
 'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
 'Strict-Transport-Security':'max-age=31536000',
 'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Cache-Control':'no-store'
};
export function boundedLimiter({limit,windowMs,maxKeys=5000,clock=Date.now}){
 const records=new Map();return key=>{const now=clock();for(const [k,v] of records)if(v.until<=now)records.delete(k);let v=records.get(key);if(!v){if(records.size>=maxKeys)return false;v={n:0,until:now+windowMs};records.set(key,v)}if(v.n>=limit)return false;v.n++;return true};
}
export async function boundedBytes(response,max){
 const length=response.headers.get('content-length');if(length&&Number(length)>max){await response.body?.cancel().catch(()=>{});throw Error('Media exceeds download limit')}
 if(!response.body)throw Error('Media body unavailable');const reader=response.body.getReader();let n=0;const parts=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>max)throw Error('Media exceeds download limit');parts.push(Buffer.from(value))}return Buffer.concat(parts)}finally{await reader.cancel().catch(()=>{})}
}
export function queueSummary(rows){const counts={queued:0,processing:0,interrupted:0,failed:0,done:0};for(const row of rows)if(Object.hasOwn(counts,row.state))counts[row.state]=Number(row.n)||0;return counts;}
