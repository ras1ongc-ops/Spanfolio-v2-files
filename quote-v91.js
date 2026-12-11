// V9.1 quotation artwork and single-page PDF; no additional dependencies.
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const W=1240,H=1754, A4W=595.28,A4H=841.89;
const C={teal:'#09494B',dark:'#07383C',gold:'#E5B74B',cream:'#FBF6E9',pale:'#E9F3EE',ink:'#18373C',muted:'#486369',line:'#CDDCD7',white:'#FFFFFF'};
const clean=v=>String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();
const esc=v=>clean(v).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[x]));
const amount=v=>{const n=Number(v);return Number.isFinite(n)?'INR '+n.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}):'Not recorded'};
const t=(x,y,s,size=26,weight=400,fill=C.ink,anchor='start',maxWidth=0)=>{const estimate=Array.from(clean(s)).reduce((a,c)=>a+(/[WM@%]/.test(c)?1.02:/[ilI1.,:;!|' ]/.test(c)?0.38:/[A-Z0-9]/.test(c)?0.75:0.65),0)*size;const fit=maxWidth&&estimate>maxWidth?Math.max(12,Math.floor(size*maxWidth/estimate)):size;return `<text x="${x}" y="${y}" font-family="DejaVu Sans, Liberation Sans, sans-serif" font-size="${fit}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${maxWidth&&estimate*fit/size>maxWidth?` textLength="${maxWidth}" lengthAdjust="spacingAndGlyphs"`:''}>${esc(s)}</text>`};
const rect=(x,y,w,h,fill,rx=0,stroke='none')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
const line=(x,y,x2,y2,col=C.line)=>`<path d="M${x} ${y} L${x2} ${y2}" fill="none" stroke="${col}" stroke-width="2"/>`;
function wrap(v,n,max){const a=[];let s='';for(let word of clean(v||'Not provided').split(' ')){while(word.length>n){if(s){a.push(s);s=''}a.push(word.slice(0,n));word=word.slice(n)}if(!word)continue;if(s&&s.length+word.length+1>n){a.push(s);s=word}else s+=(s?' ':'')+word}if(s)a.push(s);if(a.length>max){a.length=max;a[max-1]=a[max-1].slice(0,n-3)+'...'}return a}
function texts(x,y,v,n,max,size=25,leading=31,weight=400,fill=C.ink,maxWidth=0){return wrap(v,n,max).map((s,i)=>t(x,y+i*leading,s,size,weight,fill,'start',maxWidth)).join('')}
function safeUrl(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}}
function pdfEscape(s){return s.replace(/([\\()])/g,'\\$1')}
// Wrap the rendered 1-page artwork into a standards-compliant PDF with a clickable CTA.
function pdf(jpeg,width,height,link){const objects=[];const stream=(dict,b)=>Buffer.concat([Buffer.from(`<< ${dict} /Length ${b.length} >>\nstream\n`),b,Buffer.from('\nendstream')]);const anno=link?` /Annots [6 0 R]`:'';objects.push(Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4W} ${A4H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R${anno} >>`),stream(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,jpeg),stream('',Buffer.from(`q ${A4W} 0 0 ${A4H} 0 0 cm /Im0 Do Q`)));if(link){let x=76,y=1050,w=1088,h=62;objects.push(Buffer.from(`<< /Type /Annot /Subtype /Link /Rect [${x/W*A4W} ${A4H-(y+h)/H*A4H} ${(x+w)/W*A4W} ${A4H-y/H*A4H}] /Border [0 0 0] /A << /S /URI /URI (${pdfEscape(link)}) >> >>`))}const parts=[Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n','latin1')],offsets=[0];let pos=parts[0].length;objects.forEach((o,i)=>{offsets.push(pos);const b=Buffer.concat([Buffer.from(`${i+1} 0 obj\n`),o,Buffer.from('\nendobj\n')]);parts.push(b);pos+=b.length});parts.push(Buffer.from(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`));return Buffer.concat(parts)}
export async function quotationPdf(r,{orderLink='',paymentLink='',qrImage=null,generatedAt=new Date(),preview=false}={}){
 const sharp=require('sharp'), f=r.fees||{}, due=r.status==='Awaiting payment', pending=r.status==='Payment submitted', link=safeUrl(due?paymentLink:orderLink)||safeUrl(orderLink);let qr=null;
 if(due&&qrImage&&(link||preview)){try{const b=await sharp(qrImage,{limitInputPixels:16000000}).resize(230,230,{fit:'inside',withoutEnlargement:true}).flatten({background:'#fff'}).png().toBuffer();qr='data:image/png;base64,'+b.toString('base64')}catch{/* payment page remains the source of truth */}}
 const header=fs.readFileSync(new URL('./wa-poster-header.jpg',import.meta.url));
 const hdr='data:image/jpeg;base64,'+header.toString('base64');
 let b=rect(0,0,W,H,C.white)+`<image href="${hdr}" x="0" y="0" width="1240" height="116" preserveAspectRatio="none"/>`+rect(0,116,W,7,C.gold);
 b+=rect(0,139,W,116,C.teal)+t(48,184,'QUOTATION',23,700,'#F2D38D')+t(48,224,'Tender & Contract Services',26,400,C.white)+t(1192,195,'Approved Quotation',42,700,C.white,'end')+t(1192,228,preview?'DESIGN PREVIEW - NOT FOR PAYMENT':'Generated '+new Intl.DateTimeFormat('en-IN',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(generatedAt),22,400,C.white,'end');
 // Client and fee panels.
 b+=rect(40,280,568,520,C.pale,18,C.line)+rect(628,280,572,520,C.cream,18,'#E3CB8E');
 b+=t(64,324,'Client & request details',32,700,C.dark)+t(652,324,'Pricing summary',32,700,C.dark)+line(64,342,584,342)+line(652,342,1176,342,'#E2CF9B');
 let y=378;const fields=[['Request ID',r.id,1],['Customer',r.name,2],['Service',r.service,2],['Work',r.workName,2],['Work value',r.amountSlab,1],['Package / type',r.package||r.workType,1]];
 for(const [k,v,max] of fields){b+=t(64,y,k,20,700,C.muted);const ls=wrap(v,29,max);ls.forEach((s,i)=>b+=t(252,y+i*22,s,20,500,C.ink,'start',325));y+=46}
 // Scope uses a concise preview; private order page retains the full saved note.
 b+=line(64,664,584,664)+t(64,691,'Scope / delivery',22,700,C.muted)+texts(64,721,r.adminNote||'Not specified',45,2,22,27,400,C.ink,520)+t(64,782,'Full details: see the saved order / contact Spanfolio.',17,400,C.muted);
 const fees=[['Service fee',f.serviceFee],['Additional charges',f.additional],...(Number(f.discount)>0?[['Discount',-Number(f.discount)]]:[]),['GST (approved amount)',f.gst]];
 y=389;for(const [k,v] of fees){b+=t(652,y,k,22,500,C.ink,'start',250)+t(1176,y,amount(v),23,700,C.ink,'end',255)+line(652,y+17,1176,y+17,'#E4D8B9');y+=65}
 b+=rect(650,663,528,114,C.teal,13)+t(671,703,'APPROVED TOTAL',23,700,'#F4D58D')+t(1157,752,amount(f.total),36,700,C.white,'end',470);
 // Payment instructions use only the saved order state and verified QR.
 b+=rect(40,824,1160,313,C.pale,18,C.line)+t(64,870,'Payment details & instructions',32,700,C.dark)+t(1176,869,clean(r.status||'Status not recorded'),23,700,C.teal,'end')+line(64,888,1176,888);
 if(due){b+=t(76,927,'Amount approved: '+amount(f.total),27,700,C.dark)+texts(76,964,(link||preview)?'Open the payment page and confirm the current status before paying. Verify the recipient, pay the exact amount and submit your transaction reference (UTR).':'Contact Spanfolio to confirm the current payment status and obtain secure payment instructions.',qr?58:80,3,22,28);if(qr){b+=rect(950,901,225,140,C.white,9)+`<image href="${qr}" x="998" y="901" width="130" height="130" preserveAspectRatio="xMidYMid meet"/>`+t(1062,1040,preview?'Demo QR - not payable':'Check status before scan',15,500,C.muted,'middle')}}
 else {b+=t(76,927,pending?'Payment reference submitted - verification pending.':'Check the current order status before taking further action.',26,700,C.dark)+texts(76,966,pending?'Do not pay again while verification is pending.':'No additional payment is requested by this PDF.',83,2,22,28)}
 b+=rect(76,1050,1088,62,C.teal,12)+t(620,1090,preview?'Payment / order button (preview)':link?(due?'OPEN SECURE PAYMENT PAGE':'VIEW PRIVATE ORDER'):'Contact Spanfolio for payment / order details',26,700,C.white,'middle');
 // Suggested process terms only: no invented validity/refund policies or tax rates.
 b+=t(48,1193,'Terms & conditions',32,700,C.dark)+line(435,1183,1192,1183,C.gold);
 const terms=['Quotation covers the approved service, package and recorded scope only.','Additional work or changes require a separately agreed quotation.','Payment confirmation is subject to verification of actual credit.','Delivery is subject to agreed scope and receipt of required documents.','Check the current order status before payment; never share your UPI PIN or OTP.'];
 terms.forEach((s,i)=>{const yy=1238+i*38;b+=`<circle cx="62" cy="${yy-7}" r="5" fill="${C.teal}"/>`+t(80,yy,s,23,400)});
 // Branded service cards.
 b+=rect(40,1440,1160,251,C.dark,18)+t(64,1487,'Our services',33,700,C.white)+t(1176,1486,'Professional support from tender to delivery',21,400,'#F3D68E','end');
 const services=[['Tender','Services','M4 2 H25 L34 11 V35 H4 Z M25 2 V11 H34 M10 17 H27 M10 24 H27 M10 30 H21'],['Contract','Services','M2 15 L12 5 L20 11 L27 5 L38 15 L29 27 L20 34 L10 27 Z M12 5 L24 17 L20 21 L14 16 M22 24 L28 29'],['BOQ &','Estimation','M3 29 H37 V34 H3 Z M7 29 V23 A13 13 0 0 1 33 23 V29 M16 9 V22 M24 9 V22'],['Rate','Analysis','M4 34 V24 H10 V34 Z M15 34 V17 H21 V34 Z M26 34 V9 H32 V34 Z M3 15 L13 8 L22 11 L35 2 M27 2 H35 V10'],['Documentation','Support','M9 4 H32 V34 H9 Z M4 9 V38 H27 M14 12 H27 M14 19 H27 M14 26 H24']];
 services.forEach(([a,c,d],i)=>{const x=62+i*226;b+=rect(x,1510,212,153,C.cream,13)+`<g transform="translate(${x+85} 1525)" fill="none" stroke="${C.teal}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"><path d="${d}"/></g>`+t(x+106,1592,a,22,700,C.dark,'middle')+t(x+106,1625,c,22,700,C.dark,'middle')});
 b+=t(620,1730,'SPANFOLIO  |  Independent tender & contract consultancy',20,500,C.muted,'middle');
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1860" height="2631" viewBox="0 0 ${W} ${H}">${b}</svg>`;
 // librsvg supports xlink:href consistently for inline raster assets.
 const jpg=await sharp(Buffer.from(svg.replace(/<image href=/g,'<image xlink:href='))).flatten({background:'#fff'}).jpeg({quality:95,chromaSubsampling:'4:4:4'}).toBuffer();
 return pdf(jpg,1860,2631,preview?'':link);
}
