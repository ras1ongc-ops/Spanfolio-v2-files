import "dotenv/config";
import express from "express";
import PDFDocument from "pdfkit";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHmac, timingSafeEqual, randomInt } from "node:crypto";

const app = express();
const digits = value => String(value || "").replace(/\D/g, "");
const cfg = {
  verifyToken: process.env.VERIFY_TOKEN,
  appSecret: process.env.META_APP_SECRET,
  token: process.env.WHATSAPP_TOKEN,
  phoneId: digits(process.env.PHONE_NUMBER_ID),
  api: (process.env.GRAPH_API_VERSION || "v27.0").replace(/^\/|\/$/g, ""),
  admin: digits(process.env.ADMIN_WHATSAPP_NUMBER),
  business: process.env.BUSINESS_NAME || "Spanfolio",
  publicUrl: process.env.RENDER_EXTERNAL_URL || ""
};

app.use(express.json({ limit: "10mb", verify(req, _res, buffer) { req.rawBody = Buffer.from(buffer); } }));

function verifyMetaSignature(req) {
  const sig = req.get("x-hub-signature-256");
  if (!cfg.appSecret || !req.rawBody || !sig?.startsWith("sha256=")) return false;
  const received = sig.slice(7);
  if (!/^[a-f0-9]{64}$/i.test(received)) return false;
  const expected = createHmac("sha256", cfg.appSecret).update(req.rawBody).digest();
  const actual = Buffer.from(received, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function apiUrl(p) { return `https://graph.facebook.com/${cfg.api}/${p}`; }
async function graphRequest(operation, p, options = {}) {
  if (!cfg.token || !cfg.phoneId) throw new Error("Missing WHATSAPP_TOKEN or PHONE_NUMBER_ID in Render.");
  const response = await fetch(apiUrl(p), { ...options, headers: { Authorization: `Bearer ${cfg.token}`, ...(options.headers || {}) } });
  const raw = await response.text();
  let data; try { data = raw ? JSON.parse(raw) : {}; } catch { data = { rawResponse: raw }; }
  if (!response.ok) throw new Error(`Meta ${operation} failed (${response.status}): ${data?.error?.message || raw}`);
  return data;
}
async function graphPost(operation, p, body) {
  return graphRequest(operation, p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
async function sendText(to, body) {
  return graphPost("SEND TEXT", `${cfg.phoneId}/messages`, { messaging_product: "whatsapp", recipient_type: "individual", to: digits(to), type: "text", text: { preview_url: false, body } });
}
async function sendMediaId(to, type, id, caption = "") {
  const t = type === "image" ? "image" : "document";
  return graphPost(`SEND ${t.toUpperCase()}`, `${cfg.phoneId}/messages`, { messaging_product: "whatsapp", recipient_type: "individual", to: digits(to), type: t, [t]: { id, ...(caption ? { caption } : {}) } });
}
async function uploadDocument(buffer, filename, mime = "application/pdf") {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", mime);
  form.append("file", new Blob([buffer], { type: mime }), filename);
  const result = await graphRequest("UPLOAD DOCUMENT", `${cfg.phoneId}/media`, { method: "POST", body: form });
  if (!result.id) throw new Error("Meta did not return a document media ID.");
  return result.id;
}

// The price catalogue below follows the user's approved conversation script.
const tenderServices = {
  "1": { name: "Tender Accessories / Tender Brief", docs: "Item of Work; Brief Specifications; Quotations; Rate Analysis Performa", rates: [[300,200,100],[500,300,200],[5000,3000,2000]], lump: false },
  "2": { name: "Tender Working", docs: "Summary of Items; Costing of Lump Sum Items; PDF and Excel Sheets", rates: [[3000,2000,1000],[5000,3000,2000],[5000,3000,2000]], lump: true },
  "3": { name: "Full Tender Quoting", docs: "Summary of Items; Costing of Lump Sum Items; PDF and Excel Sheets", rates: [[4000,3000,1500],[7000,5000,3000],[8000,5000,3500]], lump: true },
  "4": { name: "Building / Tender Cost Assessment", docs: "Costing Details", rates: [[200,150,100],[300,200,150],[1500,1000,800]], lump: true }
};
const tenderSlabs = ["Up to ₹50 lakh", "Above ₹50 lakh up to ₹200 lakh", "Above ₹200 lakh"];
const packageOptions = [
  { label: "5 Tenders", count: 5, index: 0 },
  { label: "10 Tenders", count: 10, index: 1 },
  { label: "100 Tenders / Unlimited (where available)", count: 100, index: 2 }
];
const contractServices = {
  "1": { name: "CPM Chart", deliverables: "AutoCAD File and PDF", rates: [[2000,3000],[5000,8000],[8000,10000]], type: true },
  "2": { name: "Escalation Cost", deliverables: "Excel and PDF", rates: null },
  "3": { name: "Steel and Material Calculation", deliverables: "Excel and PDF", rates: [[2000,3000],[5000,8000],[8000,10000]], type: true },
  "4": { name: "Completion Drawings", deliverables: "AutoCAD File and PDF", rates: [[2000,3000],[5000,8000],[8000,10000]], type: true },
  "5": { name: "PSMB", deliverables: "Excel Sheets and PDF", rates: [[2000,3000],[5000,8000],["8000 onwards","10000 onwards"]], type: true },
  "6": { name: "CA Correspondence", deliverables: "Excel Sheets and PDF", rates: null }
};

const sessions = new Map();
const requests = new Map();
const processed = new Map();
let requestCounter = 1;
function sessionFor(from, name) {
  if (!sessions.has(from)) sessions.set(from, { stage: "menu", name: name || "", docs: [], updated: Date.now() });
  const s = sessions.get(from); if (name) s.name = name; s.updated = Date.now(); return s;
}
function money(v) { return typeof v === "number" ? `₹${v.toLocaleString("en-IN")}` : v; }
function mainMenu() {
  return `*SPANFOLIO*\n*TENDER & CONTRACT CONSULTANCY*\n\nWelcome to Contractor Online Documentation & Consultancy Services.\n\nWe provide online assistance for tender preparation, tender quotation, contract documentation, technical calculations and related services.\n\n*Please select a service category:*\n\n*1*  Tender Related Services\n*2*  Contract Related Services\n\nReply with *1* or *2*.\n\nType *MENU* at any time to restart.`;
}
function tenderMenu() { return `*TENDER RELATED SERVICES*\n\nPlease select the required tender service:\n\n*1*  Tender Accessories / Tender Brief\n*2*  Tender Working\n*3*  Full Tender Quoting\n*4*  Building / Tender Cost Assessment\n\nReply with *1–4*. Type *MENU* to restart.`; }
function contractMenu() { return `*CONTRACT RELATED SERVICES*\n\nPlease select the contract documentation service:\n\n*1*  CPM Chart\n*2*  Escalation Cost\n*3*  Steel and Material Calculation\n*4*  Completion Drawings\n*5*  PSMB\n*6*  CA Correspondence\n\nReply with *1–6*. Type *MENU* to restart.`; }
function amountMenu(kind = "Tender") { return `*SELECT ${kind.toUpperCase()} AMOUNT*\n\n*1*  Up to ₹50 lakh\n*2*  Above ₹50 lakh up to ₹200 lakh\n*3*  Above ₹200 lakh\n\nReply with *1, 2 or 3*.`; }
function buildTenderPrice(s, packageIndex) {
  const svc = tenderServices[s.serviceKey]; const rate = svc.rates[Number(s.amountKey)-1][packageIndex];
  const pkg = packageOptions[packageIndex];
  const plus = svc.lump && (Number(s.amountKey) > 1) ? " + applicable lump-sum charges (to be confirmed after review)" : "";
  const special = (s.serviceKey === "2" || s.serviceKey === "3" || s.serviceKey === "4") && packageIndex === 2 && Number(s.amountKey) === 1
    ? "\nPackage note: 5 months, 3 GE Offices (as specified in the service package)." : "";
  return `*${svc.name.toUpperCase()} – CHARGES*\n\nTender amount: *${tenderSlabs[Number(s.amountKey)-1]}*\nPackage: *${pkg.label}*\nRate: *${money(rate)} per tender*${plus}${special}\n\n*Deliverables from Spanfolio:*\n${svc.docs.split("; ").map(x=>`• ${x}`).join("\n")}\n\nThese are catalogue rates. Any applicable lump-sum charges and final scope will be confirmed by our representative after document review.\n\nPlease send the *Tender ID / Name of Work* and upload relevant tender documents. When finished, reply *DONE*.`;
}
function buildContractPrice(s) {
  const svc = contractServices[s.serviceKey];
  let price = "";
  if (s.serviceKey === "2") price = Number(s.amountKey) === 3 ? "Escalation Calculation – *₹2,000 per Escalation*" : "This service is listed in the current catalogue for contract amounts above ₹200 lakh only. Our representative can review your requirement.";
  else if (s.serviceKey === "6") {
    const rows = [
      ["Per Letter – ₹2,000", "Unlimited Letters per Month – ₹3,000"],
      ["Per Letter – ₹1,000 to ₹5,000", "Unlimited Letters per Month – ₹8,000"],
      ["Per Letter – ₹2,000 to ₹8,000 onwards", "Unlimited Letters per Month – ₹10,000 onwards"]
    ];
    price = `*Available charge options:*\n${rows[Number(s.amountKey)-1].map(x=>`• ${x}`).join("\n")}\n\nPlease indicate whether you require *per-letter* or *unlimited monthly* assistance.`;
  } else {
    const [br, em] = svc.rates[Number(s.amountKey)-1];
    price = `*B&R:* ${money(br)}\n*E&M:* ${money(em)}\n\nPlease select:\n*1*  B&R\n*2*  E&M`;
  }
  return `*${svc.name.toUpperCase()} – CHARGES*\n\nContract amount: *${tenderSlabs[Number(s.amountKey)-1]}*\n${price}\n\n*Deliverables:* ${svc.deliverables}\n\nFinal charges and scope will be confirmed by our representative after document review.`;
}
function newRequestId() { return `SPF-${new Date().toISOString().slice(0,10).replaceAll("-","")}-${String(requestCounter++).padStart(4,"0")}`; }
async function forwardRequestToAdmin(r) {
  if (!cfg.admin) return;
  const summary = `*NEW SPANFOLIO ENQUIRY*\n\nRequest ID: *${r.id}*\nCustomer: ${r.customerName || "Not provided"}\nWhatsApp: +${r.from}\nCategory: ${r.category}\nService: ${r.service}\nAmount slab: ${r.amountSlab}\nPackage / type: ${r.package || r.workType || "Not applicable"}\nCatalogue price: ${r.cataloguePrice || "See enquiry details"}\nTender ID / Work: ${r.workName || "Not provided"}\nCustomer notes: ${r.notes || "None"}\nDocuments received: ${r.docs.length}\n\nReview the documents and send the customer the final approved charges.\nTo approve and generate the PDF, reply:\n*APPROVE ${r.id} <service-fee> <additional-charges> <GST>*\nExample: APPROVE ${r.id} 2500 500 0\nTo reject: *REJECT ${r.id} <reason>*\nTo view pending requests: *PENDING*`;
  await sendText(cfg.admin, summary);
  for (const doc of r.docs) {
    try { await sendMediaId(cfg.admin, doc.type, doc.id, `${r.id} – ${r.service} – customer document`); }
    catch (e) { console.error("Unable to forward customer document", r.id, e.message); }
  }
}
async function submitEnquiry(from, s) {
  const id = newRequestId();
  const r = {
    id, from, customerName: s.name, category: s.category, service: s.service,
    serviceKey: s.serviceKey, amountSlab: s.amountSlab, package: s.package,
    workType: s.workType, cataloguePrice: s.cataloguePrice, workName: s.workName,
    notes: s.notes || "", docs: [...s.docs], createdAt: new Date().toISOString(), status: "pending"
  };
  requests.set(id, r);
  s.requestId = id; s.stage = "submitted";
  await sendText(from, `*THANK YOU – YOUR ENQUIRY HAS BEEN RECEIVED*\n\nYour Spanfolio request has been registered successfully.\n\nRequest ID: *${id}*\nService: ${r.service}\nDocuments received: ${r.docs.length}\n\nOur representative will review your requirements and contact you regarding:\n1. Confirmation of selected service.\n2. Final service charges, including applicable lump-sum charges.\n3. Additional document requirements.\n4. Expected completion and delivery.\n\nYour final quotation PDF will be issued only after administrator approval.\n\nThank you for choosing *Spanfolio – Tender & Contract Consultancy*.\n\nType *MENU* to start another enquiry.`);
  await forwardRequestToAdmin(r);
}

function createQuotePdf(r, fees) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margins: { top: 52, bottom: 55, left: 48, right: 48 } });
    const chunks = []; doc.on("data", c => chunks.push(c)); doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject);
    const teal = "#10383A", orange = "#E45B24", pale = "#EAF4F2", grey = "#647276";
    doc.rect(0,0,595,112).fill(teal);
    const logoPath = path.join(process.cwd(), "spanfolio-logo.jpeg");
    if (fs.existsSync(logoPath)) doc.image(logoPath, 40, 23, { width: 62, height: 62 });
    doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(24).text("Spanfolio", 116, 28);
    doc.font("Helvetica-Bold").fontSize(9).text("TENDER & CONTRACT CONSULTANCY", 117, 58);
    doc.font("Helvetica-Bold").fontSize(11).text("QUOTATION", 430, 35, { width: 125, align: "right" });
    doc.font("Helvetica").fontSize(9).text(r.id, 430, 55, { width: 125, align: "right" });
    doc.rect(0,112,595,5).fill(orange);
    let y = 145;
    doc.fillColor(teal).font("Helvetica-Bold").fontSize(22).text("Quotation for services", 48, y); y += 36;
    doc.fillColor(grey).font("Helvetica").fontSize(9).text(`Issued ${new Date().toLocaleDateString("en-IN")}`,48,y); y += 28;
    const section = title => { doc.rect(48,y,4,18).fill(orange); doc.fillColor(teal).font("Helvetica-Bold").fontSize(12).text(title,60,y+2); y += 28; };
    section("Customer and project");
    doc.fillColor(teal).font("Helvetica-Bold").fontSize(10).text(`Prepared for ${r.customerName || "Customer"}`,48,y); y += 17;
    doc.fillColor("#26383A").font("Helvetica").fontSize(9).text(`Request reference: ${r.id}`,48,y); y += 15;
    doc.text(`Tender / contract amount: ${r.amountSlab || "As advised"}`,48,y); y += 27;
    section("Scope of work");
    doc.fillColor(teal).font("Helvetica-Bold").fontSize(12).text(r.service,48,y,{width:495}); y += 21;
    const scope = [`Category: ${r.category}`, `Package / type: ${r.package || r.workType || "As discussed"}`, `Tender ID / name of work: ${r.workName || "To be confirmed"}`, `Catalogue rate: ${r.cataloguePrice || "As reviewed"}`, `Deliverables: Subject to the approved scope and documents received.`];
    doc.fillColor("#26383A").font("Helvetica").fontSize(9);
    for (const line of scope) { doc.text(line,48,y,{width:495}); y += 15; }
    y += 12; section("Approved charges");
    const row = (label,value,bold=false,fill=null) => { if(fill){doc.rect(48,y-3,499,25).fill(fill);} doc.fillColor(bold?teal:"#26383A").font(bold?"Helvetica-Bold":"Helvetica").fontSize(bold?11:10).text(label,58,y+3,{width:340}); doc.text(`INR ${Number(value).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2})}`,398,y+3,{width:140,align:"right"}); y += 27; };
    row("Service fee",fees.serviceFee); row("Additional charges",fees.additional); row("GST",fees.gst); row("Approved total",fees.total,true,pale);
    y += 20; doc.fillColor(grey).font("Helvetica").fontSize(8).text("This quotation reflects the scope and charges approved by Spanfolio. Additional work or revisions outside the approved scope may require separate charges and approval.",{width:495});
    doc.moveTo(48,770).lineTo(547,770).strokeColor("#DDE7E5").stroke();
    doc.fillColor(grey).fontSize(8).text("SPANFOLIO / Tender & Contract Consultancy",48,780);
    doc.fillColor(teal).font("Helvetica-Bold").text("Thank you for choosing Spanfolio",330,780,{width:217,align:"right"});
    doc.end();
  });
}
async function handleAdminCommand(from, text) {
  if (!cfg.admin || from !== cfg.admin) return false;
  const p = text.trim().split(/\s+/); const cmd = (p[0] || "").toUpperCase();
  if (cmd === "PENDING") {
    const list = [...requests.values()].filter(x=>x.status==="pending");
    return sendText(from, list.length ? `*PENDING SPANFOLIO REQUESTS*\n\n${list.map(x=>`${x.id} – ${x.service} – +${x.from}`).join("\n")}` : "There are no pending requests.");
  }
  if (cmd === "APPROVE") {
    const id=p[1], r=requests.get(id);
    if (!r || r.status !== "pending") return sendText(from, "Request not found or it is no longer pending.");
    const serviceFee=Number(p[2]), additional=Number(p[3] || 0), gst=Number(p[4] || 0);
    if (![serviceFee,additional,gst].every(Number.isFinite) || [serviceFee,additional,gst].some(x=>x<0)) return sendText(from, `Use: APPROVE ${id} <service-fee> <additional-charges> <GST>`);
    const fees={serviceFee,additional,gst,total:serviceFee+additional+gst};
    const pdf=await createQuotePdf(r,fees);
    const mediaId=await uploadDocument(pdf,`${id}-Spanfolio-Quotation.pdf`);
    await sendMediaId(r.from,"document",mediaId,`Approved Spanfolio quotation ${id}`);
    await sendText(r.from,`*YOUR SPANFOLIO QUOTATION IS APPROVED*\n\nRequest ID: *${id}*\nApproved total: *₹${fees.total.toLocaleString("en-IN")}*\n\nPlease review the attached quotation PDF. Contact our representative if you need clarification.`);
    r.status="approved"; r.approvedAt=new Date().toISOString(); r.fees=fees;
    return sendText(from, `Quotation ${id} generated and sent to the customer. Approved total: ₹${fees.total.toLocaleString("en-IN")}.`);
  }
  if (cmd === "REJECT") {
    const id=p[1], r=requests.get(id); if(!r || r.status!=="pending") return sendText(from,"Request not found or no longer pending.");
    const reason=p.slice(2).join(" ") || "Please contact our representative.";
    r.status="review_required"; r.adminNote=reason;
    await sendText(r.from,`Your enquiry *${id}* requires further review. Our representative will contact you shortly.\n\nNote: ${reason}`);
    return sendText(from,`Request ${id} marked for follow-up. No quotation was generated.`);
  }
  return false;
}

async function handle(message, contact) {
  const from=digits(message.from); if(!from) return;
  const name=contact?.profile?.name || "";
  const s=sessionFor(from,name);
  const text=(message.text?.body || "").trim(); const normalized=text.toLowerCase();
  if (await handleAdminCommand(from,text)) return;
  if (["hi","hello","start","menu","0"].includes(normalized)) {
    Object.assign(s,{stage:"menu",docs:[],category:null,service:null,serviceKey:null,amountKey:null,package:null,workType:null,workName:null,notes:null,cataloguePrice:null});
    return sendText(from,mainMenu());
  }
  const media=message.image?{type:"image",id:message.image.id}:message.document?{type:"document",id:message.document.id}:null;
  if (s.stage==="menu") {
    if(text==="1"){s.category="Tender";s.stage="tender_service";return sendText(from,tenderMenu());}
    if(text==="2"){s.category="Contract";s.stage="contract_service";return sendText(from,contractMenu());}
    return sendText(from,`Please reply with *1* for Tender Related Services or *2* for Contract Related Services.\n\n${mainMenu()}`);
  }
  if(s.stage==="tender_service") {
    if(!tenderServices[text]) return sendText(from,"Please select a tender service from *1 to 4*.\n\n"+tenderMenu());
    s.serviceKey=text;s.service=tenderServices[text].name;s.stage="tender_amount";return sendText(from,amountMenu("Tender"));
  }
  if(s.stage==="tender_amount") {
    if(!["1","2","3"].includes(text)) return sendText(from,"Please select an amount slab using *1, 2 or 3*.\n\n"+amountMenu("Tender"));
    s.amountKey=text;s.amountSlab=tenderSlabs[Number(text)-1];s.stage="tender_package";
    return sendText(from,"*SELECT YOUR PACKAGE*\n\n*1*  5 Tenders\n*2*  10 Tenders\n*3*  100 Tenders / Unlimited Package (where available)\n\nReply with *1, 2 or 3*.");
  }
  if(s.stage==="tender_package") {
    if(!["1","2","3"].includes(text)) return sendText(from,"Please select package *1, 2 or 3*.");
    const pkg=packageOptions[Number(text)-1];s.package=pkg.label;
    const rate=tenderServices[s.serviceKey].rates[Number(s.amountKey)-1][pkg.index];
    s.cataloguePrice=`${money(rate)} per tender${tenderServices[s.serviceKey].lump && Number(s.amountKey)>1?" + lump-sum charges to be confirmed":""}`;
    s.stage="tender_documents";return sendText(from,buildTenderPrice(s,pkg.index));
  }
  if(s.stage==="contract_service") {
    if(!contractServices[text]) return sendText(from,"Please select a contract service from *1 to 6*.\n\n"+contractMenu());
    s.serviceKey=text;s.service=contractServices[text].name;s.stage="contract_amount";return sendText(from,amountMenu("Contract"));
  }
  if(s.stage==="contract_amount") {
    if(!["1","2","3"].includes(text)) return sendText(from,"Please select an amount slab using *1, 2 or 3*.\n\n"+amountMenu("Contract"));
    s.amountKey=text;s.amountSlab=tenderSlabs[Number(text)-1];
    if(s.serviceKey==="2") {
      s.cataloguePrice = text === "3" ? "₹2,000 per Escalation" : "Not listed for this amount slab; subject to review";
      s.stage="contract_documents";
      return sendText(from,buildContractPrice(s)+"\n\nPlease send the Tender ID / Name of Work and available contract documents. Reply *DONE* when finished.");
    }
    s.stage="contract_detail";return sendText(from,buildContractPrice(s));
  }
  if(s.stage==="contract_detail") {
    const svc=contractServices[s.serviceKey];
    if(s.serviceKey==="6") {
      if(!["1","2"].includes(text)) return sendText(from,"Please reply *1* for per-letter service or *2* for unlimited monthly service.");
      const rates=[["₹2,000 per letter","₹3,000 per month (unlimited letters)"],["₹1,000–₹5,000 per letter","₹8,000 per month (unlimited letters)"],["₹2,000–₹8,000 onwards per letter","₹10,000 onwards per month (unlimited letters)"]];
      s.workType=text==="1"?"Per letter":"Unlimited letters per month";s.cataloguePrice=rates[Number(s.amountKey)-1][Number(text)-1];
    } else if(svc.type) {
      if(!["1","2"].includes(text)) return sendText(from,"Please reply *1* for B&R or *2* for E&M.");
      s.workType=text==="1"?"B&R":"E&M";const rate=svc.rates[Number(s.amountKey)-1][Number(text)-1];s.cataloguePrice=typeof rate==="number"?money(rate):rate;
      if(s.serviceKey==="1") s.cataloguePrice += (s.workType==="B&R" ? " per CPM" : " per tender");
      if(s.serviceKey==="3" || s.serviceKey==="4" || s.serviceKey==="5") s.cataloguePrice += " (service charge)";
    }
    s.stage="contract_documents";
    const docs="Please provide, as applicable:\n1. Tender ID / Name of Work\n2. Copy of Contract Agreement (CA)\n3. Acceptance of Contract (AOC)\n4. Work Order\n5. CA Drawings (where applicable)" + (["4","5"].includes(s.serviceKey)?"\n\n*For Completion Drawings and PSMB, please upload the relevant CA Drawings also.*":"");
    return sendText(from,`*SELECTED:* ${s.workType}\n*Catalogue charge:* ${s.cataloguePrice}\n\n${docs}\n\nSend the Tender ID / Name of Work and upload available documents. Reply *DONE* when finished.`);
  }
  if(s.stage==="tender_documents" || s.stage==="contract_documents") {
    if(media){s.docs.push(media);return sendText(from,`Document ${s.docs.length} received successfully.\n\nUpload another document or send the Tender ID / Name of Work. Reply *DONE* when finished.`);}
    if(normalized==="done") {
      if(!s.workName && !s.docs.length) return sendText(from,"Please provide the Tender ID / Name of Work or upload at least one relevant document before replying DONE.");
      return submitEnquiry(from,s);
    }
    if(!s.workName){s.workName=text;return sendText(from,"Thank you. Now upload relevant tender / contract documents. When finished, reply *DONE*.");}
    s.notes=[s.notes,text].filter(Boolean).join(" | ");return sendText(from,"Additional details saved. Upload documents or reply *DONE* to submit your enquiry.");
  }
  if(s.stage==="submitted") return sendText(from,`Your enquiry *${s.requestId}* has been received and is pending administrator review. We will contact you with the confirmed charges.\n\nReply *MENU* for a new enquiry.`);
  return sendText(from,mainMenu());
}

// Premium Spanfolio landing page. WhatsApp is the interactive customer channel.
app.get("/",(_req,res)=>res.status(200).type("html").send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Spanfolio | Tender & Contract Consultancy</title><style>*{box-sizing:border-box}body{margin:0;background:#f5f8f7;color:#173b3c;font-family:Inter,Arial,sans-serif}.hero{background:#10383a;color:white;padding:48px 22px 58px;border-bottom:6px solid #e45b24}.wrap{max-width:980px;margin:auto}.brand{display:flex;align-items:center;gap:16px}.brand img{width:76px;height:76px;border-radius:12px;background:white}.brand h1{font-size:30px;margin:0}.brand p{margin:5px 0 0;letter-spacing:1.3px;font-size:12px}.hero h2{font-size:clamp(30px,5vw,48px);line-height:1.1;margin:44px 0 14px}.hero .lead{font-size:17px;line-height:1.7;color:#d9e9e6;max-width:720px}.btn{display:inline-block;margin-top:20px;padding:14px 22px;border-radius:8px;background:#e45b24;color:white;text-decoration:none;font-weight:700}.content{padding:42px 22px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:18px}.card{background:white;border:1px solid #e0e9e6;border-radius:14px;padding:24px;box-shadow:0 8px 25px #173b3c0a}.card h3{margin:0 0 10px;color:#10383a}.card p{color:#5c6f70;line-height:1.6;margin:0}.foot{padding:24px;text-align:center;color:#6c7d7c;font-size:13px}</style></head><body><header class="hero"><div class="wrap"><div class="brand"><img src="/spanfolio-logo.jpeg" alt="Spanfolio logo"><div><h1>Spanfolio</h1><p>TENDER &amp; CONTRACT CONSULTANCY</p></div></div><h2>Contractor documentation,<br>made simpler.</h2><p class="lead">Online assistance for tender preparation, tender quotation, contract documentation and technical calculations — with clear service options and administrator-reviewed quotations.</p><a class="btn" href="https://wa.me/${cfg.admin || ""}?text=Hello%20Spanfolio" target="_blank" rel="noopener">Enquire on WhatsApp</a></div></header><main class="content wrap"><div class="grid"><section class="card"><h3>Tender services</h3><p>Tender briefs, tender working, full tender quoting and building / tender cost assessment.</p></section><section class="card"><h3>Contract services</h3><p>CPM charts, escalation cost, steel and material calculation, completion drawings, PSMB and CA correspondence.</p></section><section class="card"><h3>Reviewed quotations</h3><p>Choose a service and view catalogue charges on WhatsApp. Final quotation PDFs are issued only after administrator approval.</p></section></div></main><footer class="foot">© ${new Date().getFullYear()} Spanfolio · Tender &amp; Contract Consultancy</footer></body></html>`));
app.get("/spanfolio-logo.jpeg",(_req,res)=>{const p=path.join(process.cwd(),"spanfolio-logo.jpeg");if(fs.existsSync(p))return res.sendFile(p);res.sendStatus(404);});
app.get("/health",(_req,res)=>res.json({ok:true,service:"Spanfolio WhatsApp Assistant",webhook:"/webhook",graphApi:cfg.api,adminConfigured:Boolean(cfg.admin),metaConfigured:Boolean(cfg.token&&cfg.phoneId&&cfg.appSecret&&cfg.verifyToken),pendingRequests:[...requests.values()].filter(x=>x.status==="pending").length,storage:"In-memory; pending enquiries reset when the service restarts"}));
app.get("/privacy",(_req,res)=>res.type("html").send(`<!doctype html><html><head><meta charset="utf-8"><title>Privacy Policy – Spanfolio</title></head><body style="font-family:Arial;max-width:760px;margin:40px auto;line-height:1.6;padding:0 18px"><h1>Privacy Policy</h1><p>Spanfolio uses WhatsApp to receive service selections, contact details, project information and documents voluntarily submitted by customers. Information is used to review enquiries, prepare quotations and deliver requested consultancy services. Information is not sold. Customers may request access, correction or deletion by contacting Spanfolio through its business WhatsApp number, subject to applicable legal record-keeping requirements.</p></body></html>`));
app.get("/data-deletion",(_req,res)=>res.type("html").send(`<h1>Data deletion request</h1><p>Send DELETE MY DATA to Spanfolio through the same WhatsApp number used for your enquiry. Requests are reviewed subject to applicable legal and record-keeping requirements.</p>`));
app.get("/webhook",(req,res)=>{const mode=req.query["hub.mode"],token=req.query["hub.verify_token"],challenge=req.query["hub.challenge"];if(mode==="subscribe"&&cfg.verifyToken&&token===cfg.verifyToken&&challenge!==undefined)return res.status(200).type("text/plain").send(String(challenge));return res.sendStatus(403);});
app.post("/webhook",(req,res)=>{if(!verifyMetaSignature(req))return res.sendStatus(403);res.sendStatus(200);for(const entry of req.body?.entry||[])for(const change of entry.changes||[]){const value=change.value||{};const contacts=value.contacts||[];for(const message of value.messages||[]){if(!message.id||processed.has(message.id))continue;processed.set(message.id,Date.now());const from=digits(message.from);const contact=contacts.find(c=>digits(c.wa_id)===from);handle(message,contact).catch(e=>console.error("MESSAGE HANDLER ERROR",e.stack||e));}}});
app.use((_req,res)=>res.status(404).type("text/plain").send("Not Found"));
setInterval(()=>{const cutoff=Date.now()-24*60*60*1000;for(const [k,v] of sessions)if(v.updated<cutoff)sessions.delete(k);const old=Date.now()-60*60*1000;for(const [k,v] of processed)if(v<old)processed.delete(k);},15*60*1000).unref();
const PORT=process.env.PORT||10000;
app.listen(PORT,"0.0.0.0",()=>console.log(`Spanfolio WhatsApp assistant listening on ${PORT}; Meta configured: ${Boolean(cfg.token&&cfg.phoneId&&cfg.appSecret&&cfg.verifyToken)}; admin configured: ${Boolean(cfg.admin)}`));
