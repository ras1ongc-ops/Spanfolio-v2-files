// Spanfolio fixed-price WhatsApp ordering. Existing website, DB and admin are injected.
import {createHash,randomBytes} from 'node:crypto';
export const SERVICES=Object.freeze({
  boq:{category:'Tender',service:'BOQ Ready – Item Rate Estimate with Rates',price:1000,deliverables:'BOQ with item-wise estimated rates and total estimated cost'},
  cpm:{category:'Contract',service:'CPM Chart',price:500,deliverables:'Critical Path Method chart and project schedule'}
});
export const HOME=[['simple:boq','BOQ Ready – ₹1,000'],['simple:cpm','CPM Chart – ₹500'],['main:more','Order & Support']];
export const NAV=[['main:menu','Main Menu'],['main:track','Order Status'],['main:more','Order & Support']];
export const EXAMPLE='2026_MES_786661_1';
export const SUPPORT=[['main:track','Order Status'],['main:help','Talk to Representative'],['main:menu','Back to Main Menu']];
export const dueAt=r=>r.paidAt?new Date(new Date(r.paidAt).getTime()+86400000).toISOString():null;
const localTime=v=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(v))+' IST';
const clean=v=>String(v??'').replace(/[\r\n*~`]/g,' ').trim();
export function paidMessage(r){return `*ORDER CONFIRMED*\n\nThank you for choosing Spanfolio.\nOrder ID: ${r.id}\nService: ${r.service}\nMES Tender No.: ${clean(r.workName)}\nPayment: ₹${r.fees.total.toLocaleString('en-IN')} confirmed.\n\nYour order is under preparation and will be delivered within the next *24 hours* of payment confirmation.${r.paidAt?'\nDelivery due: '+localTime(dueAt(r)):''}\n\nThank you.\n*Team Spanfolio*`;}
export function statusMessage(r){const status={'Pending review':'Under review','Review required':'Information required','Awaiting payment':'Awaiting Payment','Payment submitted':'Verification Pending','Paid':'Order Confirmed','In progress':'Under Preparation','Completed':'Completed','Cancelled':'Cancelled'}[r.status]||r.status;return `*SPANFOLIO — ORDER STATUS*\n\nOrder ID: ${r.id}\nService: ${r.service}\nMES Tender No.: ${clean(r.workName||'Not recorded')}\n${r.fees?'Amount: ₹'+Number(r.fees.total).toLocaleString('en-IN')+'\n':''}Status: *${status}*${r.status==='Payment submitted'?'\nPayment details received. Do not pay again.':''}${r.paidAt&&r.simpleService&&!['Completed','Cancelled'].includes(r.status)?'\nDelivery due: '+localTime(dueAt(r)):''}`;}
export function createSimpleHandler(d){
 const {digits,db,base,admin,env,menu,text,websiteCTA,showMain,getSession,saveSession,getRequest,customerRequests,currentQr,paymentUrl,orderUrl,invitations,cardMenu,cardCTA}=d;
 const cm=cardMenu||((c,title,details,body,choices)=>menu(c,body,choices));
 const ct=cardCTA||((c,title,details,body,url,label)=>websiteCTA(c,body,url,label));
 const nav=c=>menu(c,'Quick navigation',NAV);
 const support=c=>cm(c,'Order & Support',['Order Status: track your requests and payments.','Talk to Representative: get direct assistance.'],'How can we help?',SUPPORT);
 const home=async(c,s)=>{await saveSession(c,{stage:'main',name:s.name,docs:[]});return showMain(c,s);};
 const status=async(c,r)=>{if(!r||r.customer!==c||r.archivedAt)return cm(c,'Order not found',['Check your own orders or contact our team.'],'Order not found.',NAV);const body=statusMessage(r);const details=[r.service,'Order ID: '+r.id,'MES Tender ID: '+(r.workName||'Not recorded'),'Status: '+r.status,...(r.fees?['Amount: ₹'+Number(r.fees.total).toLocaleString('en-IN')]:[]),...(r.status==='Payment submitted'?['Verification pending — do not pay again.']:[]),...(r.paidAt&&r.simpleService&&!['Completed','Cancelled'].includes(r.status)?['Delivery due: '+localTime(dueAt(r))]:[])];if(!r.payToken)return cm(c,'Order Status',details,body,NAV);await ct(c,'Order Status',details,body,r.status==='Awaiting payment'&&r.fees?paymentUrl(r):orderUrl(r),r.status==='Awaiting payment'&&r.fees?'Pay Now':'View Order');return nav(c);};
 const orders=async(c)=>{const rows=(await customerRequests(c)).filter(r=>!r.archivedAt);if(!rows.length)return cm(c,'Order Status',['No orders found for your WhatsApp number.'],'No orders found for your WhatsApp number.',NAV);if(rows.length===1)return status(c,rows[0]);return cm(c,'Order Status',['Select an order to view payment and delivery status.'],'Select your order to see its current status.',[...rows.slice(0,7).map(r=>['req:'+r.id,r.id.slice(0,24),`${r.service} · ${r.status}`]),...NAV]);};
 const representative=async(c,s)=>{const rows=await customerRequests(c);const r=rows.find(x=>!x.archivedAt);const n=digits(env.REPRESENTATIVE_WHATSAPP_NUMBER||admin);const message=`Hello Spanfolio, I need assistance.${s.name?'\nName: '+clean(s.name):''}\nWhatsApp: +${c}${r?'\nOrder ID: '+r.id:''}`;if(!/^\d{8,15}$/.test(n)||n===c){await saveSession(c,{stage:'simple_support',name:s.name,docs:[]});return cm(c,'Representative',['Type your message below.'],'Please type your message for the representative.',NAV);}await ct(c,'Representative',['Direct assistance for your service or order.'],'For order or service assistance, connect with our representative directly.',`https://wa.me/${n}?text=${encodeURIComponent(message)}`,'Chat with Our Team');return nav(c);};
 return async function handle(m,contact){
  const c=digits(m.from);if(!c)return;let s=await getSession(c);s.name=contact?.profile?.name||s.name||'';
  const raw=(m.text?.body||'').trim(),low=raw.toLowerCase(),payload=m.button?.payload||'';
  const a=m.interactive?.button_reply?.id||m.interactive?.list_reply?.id||payload;
  if(a==='invite:stop'||/^(stop|stop messages|unsubscribe|opt out|no more messages)$/i.test(raw)){await invitations.stop(c);return text(c,'You have been opted out of promotional invitations. You can still contact Spanfolio for existing orders or support.');}
  if(/^(hi|hello|start|menu|main menu|home|back|cancel|0)$/i.test(raw)||/^hi[, !]/i.test(raw)||['main:menu','main:new','nav:cancel','nav:back'].includes(a))return home(c,s);
  if(a==='main:more'||/^(support|order & support|orders & support|3)$/i.test(raw)){await saveSession(c,{stage:'main',name:s.name,docs:[]});return support(c);}
  if(a==='main:track'||a==='main:payment'||/^(orders|order status|track|status)$/i.test(raw)){await saveSession(c,{stage:'main',name:s.name,docs:[]});return orders(c);}
  if(a==='main:help'||/^(talk to representative|representative|help)$/i.test(raw)){await saveSession(c,{stage:'main',name:s.name,docs:[]});return representative(c,s);}
  if(a.startsWith('req:'))return status(c,await getRequest(a.slice(4)));
  if(a.startsWith('order:open:'))return status(c,await getRequest(a.slice(11)));
  if(/^payment\s+/i.test(raw))return status(c,await getRequest(raw.split(/\s+/)[1]));
  const key=({'simple:boq':'boq','simple:cpm':'cpm','main:t':'boq','main:c':'cpm','invite:tender':'boq','invite:contract':'cpm'}[a])||(!a&&s.stage!=='simple_reference'?(/^(1|boq|boq ready)$/i.test(raw)?'boq':/^(2|cpm|cpm chart)$/i.test(raw)?'cpm':''):'');
  if(key){const svc=SERVICES[key];await saveSession(c,{stage:'simple_reference',name:s.name,serviceKey:key,docs:[]});await cm(c,key==='boq'?'BOQ Ready':'CPM Chart',[svc.deliverables,'Fixed service fee: ₹'+svc.price.toLocaleString('en-IN'),'Delivery: within 24 hours of verified payment','Example Tender ID: '+EXAMPLE],`*${key==='boq'?'BOQ Ready':'CPM Chart'} – ₹${svc.price.toLocaleString('en-IN')}*\nEnter your MES Tender ID. Copy and edit the example below.`,NAV);return text(c,EXAMPLE);}
  if(s.stage==='simple_support'&&raw&&!a){if(!admin||admin===c)return text(c,'Representative contact is not configured. Please try again later.');await text(admin,`Spanfolio support request\nCustomer: ${clean(s.name)} (+${c})\nMessage: ${raw.slice(0,1500)}\nReply directly: https://wa.me/${c}`);await saveSession(c,{stage:'main',name:s.name,docs:[]});return cm(c,'Message received',['Your request has been forwarded to our representative.'],'Your message has been received and forwarded to our representative. Thank you.',NAV);}
  if(s.stage==='simple_reference'&&!a){const svc=SERVICES[s.serviceKey];if(!svc)return home(c,s);if(!raw||raw.length<3||raw.length>200||/[\r\n]/.test(raw)){await cm(c,'Enter Tender ID',['Example: '+EXAMPLE],'Please enter a valid MES Tender ID / Number as a single line (3–200 characters).',NAV);return text(c,EXAMPLE);}
   // A stable ID for the inbound message prevents duplicate records on replay.
   const eventTime=Number(m.timestamp)>0&&Number(m.timestamp)<8640000000000?new Date(Number(m.timestamp)*1000):new Date();
   const id='SPF-'+eventTime.toISOString().slice(0,10).replaceAll('-','')+'-'+createHash('sha256').update(c+'|'+(m.id||s.serviceKey+'|'+raw)).digest('hex').slice(0,16).toUpperCase();
   let r=await getRequest(id);let created=false;
   if(!r){const q=await currentQr();r={id,customer:c,name:s.name,category:svc.category,service:svc.service,deliverables:svc.deliverables,workName:raw,docs:[],source:'WhatsApp',simpleService:s.serviceKey,cataloguePrice:'₹'+svc.price.toLocaleString('en-IN'),launchOffer:false,status:'Awaiting payment',fees:{serviceFee:svc.price,additional:0,gst:0,discount:0,total:svc.price},createdAt:new Date().toISOString(),payToken:randomBytes(24).toString('hex'),...(q?{qrId:q.id}:{}),adminNote:'Delivery within 24 hours of verified payment.',notification:'Payment link pending'};
    const insert=await db.query('INSERT INTO spf3_requests(id,customer,data) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING',[r.id,c,r]);created=!!insert.rowCount;if(!created)r=await getRequest(id);}
   if(!r||r.customer!==c)throw Error('Order ownership mismatch');
   await saveSession(c,{stage:'main',name:s.name,requestId:r.id,docs:[]});
   if(r.status!=='Awaiting payment')return status(c,r);
   const msg=`*SPANFOLIO — ORDER RECEIVED*\n\nService: ${r.service}\nMES Tender No.: ${clean(r.workName)}\nOrder ID: ${r.id}\nAmount Payable: *₹${r.fees.total.toLocaleString('en-IN')}*\n\nPlease complete your payment on our website and submit your transaction reference. Delivery within 24 hours after payment confirmation.\n\n*Team Spanfolio*`;
   try{await ct(c,'Order received',[r.service,'MES Tender ID: '+r.workName,'Order ID: '+r.id,'Amount payable: ₹'+r.fees.total.toLocaleString('en-IN'),'Delivery within 24 hours of verified payment'],msg,paymentUrl(r),'Pay Now');}catch(e){console.error('Automatic payment link failed:',e.message);await text(c,msg+'\n'+paymentUrl(r));}try{await db.query("UPDATE spf3_requests SET data=jsonb_set(data,'{notification}',to_jsonb($2::text)) WHERE id=$1",[r.id,'Payment link sent to Meta']);}catch(e){console.warn('Notification status update failed:',e.message);}
   if(created&&admin&&admin!==c){try{await text(admin,`New Spanfolio order: ${r.id}\n${r.service}\nMES Tender No.: ${clean(r.workName)}\nAmount: ₹${r.fees.total}\nAwaiting payment.\n${base}/admin/request/${encodeURIComponent(r.id)}`);}catch(e){console.warn('New order alert failed:',e.message);}}
   return nav(c);
  }
  return home(c,s);
 };
}
