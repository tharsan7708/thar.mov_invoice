import { auth, db } from "./firebase.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { collection, addDoc, getDocs, doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp, runTransaction } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const $ = s => document.querySelector(s);
const money = n => new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(Number(n)||0);
const safe = v => String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const today = () => new Date().toISOString().slice(0,10);
let currentUser=null, clients=[], invoices=[], settings={}, activeView="dashboard", toastTimer, invoiceSaving=false;
let clientCol, invoiceCol, settingsRef;

function notify(message, error=false){
  const el=$("#toast"); el.textContent=message; el.classList.toggle("error",error); el.classList.add("show");
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove("show"),3200);
}
function showView(name){
  activeView=name;
  document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id==="view-"+name));
  document.querySelectorAll("[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===name));
  const titles={dashboard:"Dashboard","new-invoice":"New invoice",invoices:"Invoices",clients:"My clients",settings:"Settings"};
  $("#page-title").textContent=titles[name]||"Workspace";
  $("#sidebar").classList.remove("open");
  if(name==="new-invoice" && !$("#invoice-date").value) $("#invoice-date").value=today();
  if(name==="new-invoice" && !$("#invoice-number").value) $("#invoice-number").value=nextInvoiceNumber();
}
function nextInvoiceNumber(){
  const prefix=(!settings.invoicePrefix||settings.invoicePrefix==="THAR")?"TM":settings.invoicePrefix;
  const max=invoices.reduce((m,x)=>Math.max(m,Number(String(x.number||"").match(/(\d+)$/)?.[1]||0)),0);
  return prefix+String(max+1).padStart(3,"0");
}
function invoiceStatus(inv){
  const total=Number(inv.total)||0, paid=Number(inv.paid)||0;
  if(paid>=total && total>0) return "Paid";
  if(paid>0) return "Partially paid";
  return "Pending";
}
function invoiceBalance(inv){return Math.max(0,(Number(inv.total)||0)-(Number(inv.paid)||0));}
// Older versions could save the same bill number under different Firestore document IDs.
// Keep one visible record per invoice number without deleting any stored data.
function deduplicateInvoices(rows){
  const byNumber=new Map(), withoutNumber=[];
  const timestamp=inv=>{
    const value=inv.updatedAt||inv.createdAt;
    if(value&&typeof value.toMillis==="function")return value.toMillis();
    if(value&&Number.isFinite(value.seconds))return value.seconds*1000;
    const parsed=Date.parse(value||"");
    return Number.isFinite(parsed)?parsed:0;
  };
  for(const inv of rows){
    const key=String(inv.number||"").trim().toUpperCase();
    if(!key){withoutNumber.push(inv);continue;}
    const previous=byNumber.get(key);
    if(!previous||timestamp(inv)>timestamp(previous)||
      (timestamp(inv)===timestamp(previous)&&(Number(inv.paid)||0)>(Number(previous.paid)||0))){
      byNumber.set(key,inv);
    }
  }
  return [...byNumber.values(),...withoutNumber];
}
function renderClientOptions(selected=""){
  $("#invoice-client").innerHTML='<option value="">Choose a client</option>'+clients.map(c=>'<option value="'+safe(c.id)+'" '+(c.id===selected?"selected":"")+'>'+safe(c.name)+'</option>').join("");
}
function filteredInvoices(){
  const term=$("#invoice-search").value.trim().toLowerCase(), status=$("#invoice-status-filter").value;
  return invoices.filter(inv=>{
    const client=clients.find(c=>c.id===inv.clientId);
    return (!term || String(inv.number||"").toLowerCase().includes(term) || String(client?.name||inv.clientName||"").toLowerCase().includes(term)) && (status==="all"||invoiceStatus(inv)===status);
  }).sort((a,b)=>(b.date||"").localeCompare(a.date||""));
}
function renderInvoiceRows(target, rows, withActions=true){
  if(!rows.length){target.innerHTML='<tr><td colspan="'+(withActions?8:7)+'" class="empty-cell">No invoices found. Create your first invoice to get started.</td></tr>';return;}
  target.innerHTML=rows.map(inv=>{
    const client=clients.find(c=>c.id===inv.clientId);
    return '<tr><td><strong>'+safe(inv.number)+'</strong></td><td>'+safe(client?.name||inv.clientName||"—")+'</td><td>'+safe(inv.date||"—")+'</td><td>'+money(inv.total)+'</td><td>'+money(inv.paid)+'</td><td>'+money(invoiceBalance(inv))+'</td><td><span class="status '+invoiceStatus(inv).toLowerCase().replace(" ","-")+'">'+invoiceStatus(inv)+'</span></td>'+
    (withActions?'<td class="actions-cell"><button class="table-action" data-edit-invoice="'+safe(inv.id)+'">Edit</button><button class="table-action" data-print-invoice="'+safe(inv.id)+'">PDF</button><button class="table-action danger-text" data-delete-invoice="'+safe(inv.id)+'">Delete</button></td>':"")+'</tr>';
  }).join("");
}
function renderDashboard(){
  const period=$("#period-filter").value, from=$("#date-from").value, to=$("#date-to").value, now=new Date();
  const rows=invoices.filter(inv=>{
    const d=new Date((inv.date||today())+"T00:00:00");
    if(period==="month") return d.getFullYear()===now.getFullYear()&&d.getMonth()===now.getMonth();
    if(period==="year") return d.getFullYear()===now.getFullYear();
    if(period==="custom") return (!from||inv.date>=from)&&(!to||inv.date<=to);
    return true;
  });
  const billed=rows.reduce((s,x)=>s+(Number(x.total)||0),0), paid=rows.reduce((s,x)=>s+(Number(x.paid)||0),0);
  $("#total-billed").textContent=money(billed); $("#total-paid").textContent=money(paid); $("#total-pending").textContent=money(Math.max(0,billed-paid));
  $("#filter-caption").textContent=period==="all"?"Showing all recorded invoices":period==="month"?"Showing invoices from this month":period==="year"?"Showing invoices from this year":"Showing invoices in the selected date range";
  const pending=rows.filter(x=>invoiceBalance(x)>0).sort((a,b)=>(a.dueDate||a.date||"").localeCompare(b.dueDate||b.date||""));
  $("#pending-count").textContent=pending.length+" pending";
  $("#pending-invoices").innerHTML=pending.length?pending.map(inv=>'<tr><td><strong>'+safe(inv.number)+'</strong></td><td>'+safe(clients.find(c=>c.id===inv.clientId)?.name||inv.clientName||"—")+'</td><td>'+safe(inv.date||"—")+'</td><td>'+money(inv.total)+'</td><td>'+money(inv.paid)+'</td><td>'+money(invoiceBalance(inv))+'</td><td><span class="status '+invoiceStatus(inv).toLowerCase().replace(" ","-")+'">'+invoiceStatus(inv)+'</span></td></tr>').join(""):'<tr><td colspan="7" class="empty-cell">No outstanding invoices. Great work!</td></tr>';
  const buckets=Array.from({length:6},(_,i)=>{const d=new Date();d.setMonth(d.getMonth()-(5-i));return {label:d.toLocaleString("en-IN",{month:"short"}),year:d.getFullYear(),month:d.getMonth(),value:0};});
  invoices.forEach(inv=>{const d=new Date((inv.date||"2000-01-01")+"T00:00:00");const b=buckets.find(x=>x.year===d.getFullYear()&&x.month===d.getMonth());if(b)b.value+=Number(inv.total)||0;});
  const max=Math.max(1,...buckets.map(x=>x.value));
  $("#billing-chart").innerHTML='<div class="bar-chart">'+buckets.map(b=>'<div class="bar-column"><span class="bar-value">'+(b.value?money(b.value):"")+'</span><div class="bar-track"><i style="height:'+Math.max(3,b.value/max*100)+'%"></i></div><span class="bar-label">'+b.label+'</span></div>').join("")+'</div>';
}
function renderInvoices(){renderInvoiceRows($("#invoice-list"),filteredInvoices(),true);}
function renderClients(){
  const term=$("#client-search").value.trim().toLowerCase();
  const rows=clients.filter(c=>[c.name,c.email,c.phone,c.address].some(v=>String(v||"").toLowerCase().includes(term)));
  $("#client-list").innerHTML=rows.length?rows.map(c=>'<tr><td><strong>'+safe(c.name)+'</strong></td><td>'+safe(c.email||"—")+'</td><td>'+safe(c.phone||"—")+'</td><td>'+safe(c.address||"—")+'</td><td class="actions-cell"><button class="table-action" data-edit-client="'+safe(c.id)+'">Edit</button><button class="table-action danger-text" data-delete-client="'+safe(c.id)+'">Delete</button></td></tr>').join(""):'<tr><td colspan="5" class="empty-cell">No clients yet. Add a client above.</td></tr>';
}
function renderAll(){renderClientOptions($("#invoice-client").value);renderDashboard();renderInvoices();renderClients();}
async function loadData(){
  const [cs,is,ss]=await Promise.all([getDocs(clientCol),getDocs(invoiceCol),getDoc(settingsRef)]);
  clients=cs.docs.map(d=>({id:d.id,...d.data()})); invoices=deduplicateInvoices(is.docs.map(d=>({id:d.id,...d.data()})));
  settings=ss.exists()?ss.data():{};
  $("#business-name").value=settings.businessName||"Thar.mov";$("#owner-name").value=settings.ownerName||"Tharsan";
  $("#business-email").value=settings.email||currentUser.email||"";$("#business-phone").value=settings.phone||"";
  $("#business-address").value=settings.address||"";$("#business-currency").value=settings.currency||"INR";
  $("#logo-url").value=settings.logoUrl||"";$("#signature-url").value=settings.signatureUrl||"";$("#invoice-prefix").value=(!settings.invoicePrefix||settings.invoicePrefix==="THAR")?"TM":settings.invoicePrefix;
  $("#business-phone2").value=settings.phone2||"";$("#phonepe-qr-url").value=settings.phonepeQrUrl||"";$("#bank-holder").value=settings.bankHolder||"";$("#bank-name").value=settings.bankName||"";$("#bank-account").value=settings.bankAccount||"";$("#bank-ifsc").value=settings.bankIfsc||"";$("#bank-branch").value=settings.bankBranch||"";$("#upi-id").value=settings.upiId||"";
  $("#account-email").textContent=currentUser.email||"Signed in";renderAll();
}
function updateItemSerials(){
  document.querySelectorAll(".invoice-item-row").forEach((row,index)=>{row.querySelector(".item-serial").textContent=String(index+1);});
}
function addItemRow(item={description:"",length:"",qty:1,rate:0}){
  const tr=document.createElement("tr");tr.className="invoice-item-row";
  tr.innerHTML='<td class="item-serial"></td><td><input class="item-description" required placeholder="Service or product"></td><td><input class="item-length" placeholder="e.g. 3 min"></td><td><input class="item-rate" type="number" min="0" step="0.01" value="'+safe(item.rate)+'"></td><td><input class="item-qty" type="number" min="0.01" step="0.01" value="'+safe(item.qty)+'"></td><td class="item-amount">₹0.00</td><td><button class="remove-item" type="button" aria-label="Remove item">×</button></td>';
  tr.querySelector(".item-description").value=item.description||"";
  tr.querySelector(".item-length").value=item.length||"";
  tr.querySelectorAll("input").forEach(i=>i.addEventListener("input",calculateInvoice));
  tr.querySelector(".remove-item").addEventListener("click",()=>{tr.remove();updateItemSerials();calculateInvoice();});
  $("#invoice-items").append(tr);updateItemSerials();calculateInvoice();
}
function collectItems(){
  return [...document.querySelectorAll(".invoice-item-row")].map(r=>({description:r.querySelector(".item-description").value.trim(),length:r.querySelector(".item-length").value.trim(),qty:Number(r.querySelector(".item-qty").value)||0,rate:Number(r.querySelector(".item-rate").value)||0})).filter(x=>x.description&&x.qty>0);
}
function calculateInvoice(){
  const items=collectItems(), subtotal=items.reduce((s,x)=>s+x.qty*x.rate,0), tax=Math.max(0,Number($("#invoice-tax").value)||0), total=subtotal*(1+tax/100);
  $("#invoice-subtotal").textContent=money(subtotal);$("#invoice-total").textContent=money(total);
  document.querySelectorAll(".invoice-item-row").forEach(r=>{const q=Number(r.querySelector(".item-qty").value)||0,rate=Number(r.querySelector(".item-rate").value)||0;r.querySelector(".item-amount").textContent=money(q*rate);});
  return {items,subtotal,tax,total};
}
function resetInvoice(){
  $("#invoice-form").reset();$("#invoice-id").value="";$("#invoice-date").value=today();$("#invoice-number").value=nextInvoiceNumber();$("#invoice-tax").value=0;$("#invoice-paid").value=0;
  $("#invoice-items").innerHTML="";addItemRow();$("#save-invoice").textContent="Save invoice";
}
async function editInvoice(id){
  const inv=invoices.find(x=>x.id===id);if(!inv)return;
  showView("new-invoice");$("#invoice-id").value=id;$("#invoice-number").value=inv.number||"";$("#invoice-date").value=inv.date||today();$("#due-date").value=inv.dueDate||"";renderClientOptions(inv.clientId||"");$("#invoice-notes").value=inv.notes||"";$("#invoice-tax").value=inv.tax||0;$("#invoice-paid").value=inv.paid||0;
  $("#invoice-items").innerHTML="";(inv.items||[]).forEach(addItemRow);if(!(inv.items||[]).length)addItemRow();$("#save-invoice").textContent="Update invoice";
}
function printInvoice(inv){
  const client=clients.find(c=>c.id===inv.clientId)||{name:inv.clientName||"",email:"",phone:"",address:""};
  const w=window.open("","_blank","width=1000,height=800");
  if(!w){notify("Please allow pop-ups to print or save invoices as PDF.",true);return;}
  const s=settings, logo=s.logoUrl||new URL("assets/tharmov-logo.webp",location.href).href;
  const businessName=s.businessName||"Thar.mov";
  const billedBy=["THARSAN","+91 93458 49630","+91 73583 90770","tharsan7708@gmail.com",s.address].filter(Boolean).join("\n");
  const billedTo=[client.phone,client.email,client.address].filter(Boolean).join("\n");
  const itemRows=(inv.items||[]).map((x,i)=>'<tr><td class="serial">'+(i+1)+'</td><td><div class="description-box">'+safe(x.description)+'</div></td><td>'+safe(x.length||"—")+'</td><td class="number">'+money(x.rate)+'</td><td class="number">'+safe(x.qty)+'</td><td class="number amount">'+money((Number(x.qty)||0)*(Number(x.rate)||0))+'</td></tr>').join("");
  const total=Number(inv.total)||0, paid=Number(inv.paid)||0, balance=Math.max(0,total-paid);
  const status=balance<=0?"PAID":paid>0?"PARTIALLY PAID":"PAYMENT PENDING", statusColor=balance<=0?"#29966b":"#c85b55";
  const documentTitle=balance<=0?"PAYMENT RECEIPT":paid>0?"PART PAYMENT RECEIPT":"INVOICE";
  const paymentDetails=[s.bankHolder,s.bankName,s.bankAccount,s.bankIfsc,s.bankBranch,s.upiId].filter(Boolean);
  const paymentBlock=(s.phonepeQrUrl||paymentDetails.length)?`<section class="payment-block">${s.phonepeQrUrl?`<div class="qr-wrap"><img src="${safe(s.phonepeQrUrl)}" alt="PhonePe payment QR"><strong>SCAN TO PAY VIA PHONEPE</strong></div>`:""}${paymentDetails.length?`<div class="bank-details"><strong>PAY VIA UPI / BANK TRANSFER</strong>${s.bankHolder?`<p>A/C Holder: ${safe(s.bankHolder)}</p>`:""}${s.bankName?`<p>Bank: ${safe(s.bankName)}</p>`:""}${s.bankAccount?`<p>A/C No: ${safe(s.bankAccount)}</p>`:""}${s.bankIfsc?`<p>IFSC: ${safe(s.bankIfsc)}</p>`:""}${s.bankBranch?`<p>Branch: ${safe(s.bankBranch)}</p>`:""}${s.upiId?`<p>UPI ID: ${safe(s.upiId)}</p>`:""}</div>`:""}</section>`:"";
  const signature=s.signatureUrl?'<img class="signature-image" src="'+safe(s.signatureUrl)+'" alt="Authorized signature">':'<div class="signature-line"></div>';
  w.document.open();
  w.document.write(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${documentTitle} ${safe(inv.number)} - ${safe(businessName)}</title>
<style>
@page{size:A4 portrait;margin:0}*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff;color:#242424;font-family:Arial,Helvetica,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-size:10px;line-height:1.45}.invoice-sheet{width:210mm;min-height:297mm;margin:0 auto;padding:15mm 15mm 13mm;background:#fff}
.invoice-head{display:flex;justify-content:space-between;align-items:center;padding-bottom:9mm;border-bottom:1px solid #c99a42;gap:15px}
.brand{display:flex;align-items:center;gap:12px}.brand img{width:48px;height:48px;object-fit:contain}
.brand-name{font-size:20px;font-weight:800;letter-spacing:-.5px;color:#a87921}.brand-tag{font-size:8px;letter-spacing:2px;color:#777;margin-top:3px}
.invoice-meta{text-align:right}.invoice-meta h1{font-size:21px;letter-spacing:1px;margin:0 0 3px}.invoice-meta p{margin:2px 0;color:#777;font-size:9px}.invoice-meta strong{color:#b27c1d}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:18mm;margin:8mm 0}
.party-label{font-size:8px;letter-spacing:1.3px;font-weight:700;color:#999;margin:0 0 5px}
.party-name{font-size:11px;font-weight:700;color:#292929;margin:0 0 4px;text-transform:uppercase}
.party-details{font-size:9px;line-height:1.55;color:#777;white-space:pre-line;margin:0}.party-right{text-align:right}
.items-title{font-size:9px;letter-spacing:1px;color:#999;text-transform:uppercase;font-weight:700;margin:0 0 7px}
table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}
th{background:#171717;color:#d9a43c;font-size:8px;font-weight:700;text-align:left;padding:9px 7px}
td{padding:7px;border-bottom:1px solid #e6e6e6;font-size:9px;vertical-align:middle;overflow-wrap:anywhere}
tbody tr{break-inside:avoid}th:nth-child(1),td.serial{width:8%;text-align:center}th:nth-child(2){width:38%}th:nth-child(3){width:15%}th:nth-child(4){width:14%}th:nth-child(5){width:9%}th:nth-child(6){width:16%}
.serial{text-align:center;color:#555}.description-box{display:block;width:100%;min-height:9mm;padding:7px 8px;border:1px solid #dedede;border-radius:4px;background:#fff;color:#252525;white-space:pre-wrap;overflow-wrap:anywhere}
.number{text-align:right;white-space:nowrap}.amount{font-weight:700}
.summary-wrap{display:flex;justify-content:flex-end;margin-top:8mm}.totals{width:75mm}
.total-line{display:flex;justify-content:space-between;gap:15px;padding:4px 2px;font-size:9px;color:#777}.total-line strong{color:#333;font-weight:600}
.total-line.grand{background:#171717;color:#dca63b;border-radius:4px;padding:8px 9px;margin:4px 0;font-size:12px;font-weight:700}.total-line.grand strong{color:#e6ad3e;font-size:13px}
.payment-status{text-align:right;margin-top:7px;font-size:9px;font-weight:700;letter-spacing:.5px;color:${statusColor}}
.notes{margin-top:8mm;color:#777;font-size:9px;white-space:pre-line}
.payment-block{display:flex;align-items:center;gap:12mm;margin-top:10mm;break-inside:avoid}.qr-wrap{width:35mm;display:flex;flex-direction:column;align-items:center;gap:4px;font-size:7px;text-align:center}.qr-wrap img{width:30mm;height:30mm;object-fit:contain}.bank-details{font-size:8px;line-height:1.5;color:#666}.bank-details strong{display:block;color:#333;margin-bottom:4px}.bank-details p{margin:1px 0}
.footer{display:flex;justify-content:space-between;align-items:flex-end;gap:20px;margin-top:16mm;break-inside:avoid}
.thanks{font-size:9px;color:#999;max-width:90mm}.signature{width:54mm;text-align:center;color:#777;font-size:9px}
.signature-image{display:block;max-width:48mm;max-height:18mm;object-fit:contain;margin:0 auto 3px}.signature-line{height:16mm;border-bottom:1px solid #999;margin-bottom:4px}
.signature-label{font-size:8px;color:#999}.bottom-line{border-top:1px solid #eee;margin-top:10mm;padding-top:5mm;text-align:center;font-size:8px;color:#aaa}
@media screen{body{background:#eee;padding:18px 0}.invoice-sheet{box-shadow:0 4px 24px #0002}}
@media print{html,body{width:210mm;min-height:297mm;background:#fff}.invoice-sheet{margin:0;width:210mm;min-height:297mm;box-shadow:none;page-break-after:always}.invoice-sheet:last-child{page-break-after:auto}}
</style></head><body><main class="invoice-sheet">
<header class="invoice-head"><div class="brand"><img src="${safe(logo)}" alt="Thar.mov logo"><div><div class="brand-name">${safe(businessName)}</div><div class="brand-tag">SHOOT / EDIT / CREATE</div></div></div>
<div class="invoice-meta"><h1>${documentTitle}</h1><p>No. <strong>${safe(inv.number)}</strong></p><p>${safe(inv.date||"—")}</p></div></header>
<section class="parties"><div><p class="party-label">BILLED BY</p><p class="party-name">THARSAN</p><p class="party-details">${safe(billedBy)}</p></div>
<div class="party-right"><p class="party-label">BILLED TO</p><p class="party-name">${safe(client.name||"—")}</p><p class="party-details">${safe(billedTo)}</p></div></section>
<p class="items-title">Invoice items</p>
<table><thead><tr><th>S.No</th><th>Description</th><th>Length</th><th class="number">Price</th><th class="number">Qty</th><th class="number">Amount</th></tr></thead><tbody>${itemRows}</tbody></table>
<div class="summary-wrap"><div class="totals">
<div class="total-line"><span>Subtotal</span><strong>${money(inv.subtotal)}</strong></div>
<div class="total-line"><span>Tax (${Number(inv.tax)||0}%)</span><strong>${money(total-(Number(inv.subtotal)||0))}</strong></div>
<div class="total-line grand"><span>Total due</span><strong>${money(total)}</strong></div>
<div class="total-line"><span>${paid>0?"Amount received":"Amount paid"}</span><strong>${money(paid)}</strong></div>
<div class="total-line"><span>Balance</span><strong>${money(balance)}</strong></div>
<div class="payment-status">${status}</div></div></div>
<p class="notes">${inv.notes?safe(inv.notes):""}</p>${paymentBlock}
<footer class="footer"><div class="thanks">Thank you for the opportunity to work together.<br>Generated via Thar.mov Invoice Studio.</div><div class="signature">${signature}<div class="signature-label">${safe(s.ownerName||"Authorized signature")}</div></div></footer>
<div class="bottom-line">${safe(businessName)}${s.phone?" · "+safe(s.phone):""}${s.email?" · "+safe(s.email):""}</div>
</main><script>window.addEventListener("load",()=>setTimeout(()=>window.print(),400));<\/script></body></html>`);
  w.document.close();
}
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
$("#top-new-invoice").addEventListener("click",()=>{resetInvoice();showView("new-invoice");});
$("#mobile-menu").addEventListener("click",()=>$("#sidebar").classList.toggle("open"));
document.addEventListener("click",e=>{if(window.innerWidth<=650&&!e.target.closest("#sidebar")&&!e.target.closest("#mobile-menu"))$("#sidebar").classList.remove("open");});
$("#period-filter").addEventListener("change",()=>{const c=$("#period-filter").value==="custom";$("#from-wrap").hidden=!c;$("#to-wrap").hidden=!c;renderDashboard();});
$("#date-from").addEventListener("change",renderDashboard);$("#date-to").addEventListener("change",renderDashboard);
$("#reset-filters").addEventListener("click",()=>{$("#period-filter").value="all";$("#date-from").value="";$("#date-to").value="";$("#from-wrap").hidden=true;$("#to-wrap").hidden=true;renderDashboard();});
$("#invoice-search").addEventListener("input",renderInvoices);$("#invoice-status-filter").addEventListener("change",renderInvoices);$("#client-search").addEventListener("input",renderClients);
$("#add-item").addEventListener("click",()=>addItemRow());$("#invoice-tax").addEventListener("input",calculateInvoice);
$("#clear-invoice").addEventListener("click",resetInvoice);
$("#invoice-form").addEventListener("submit",async e=>{
  e.preventDefault();
  if(invoiceSaving)return;
  const calc=calculateInvoice(), client=clients.find(c=>c.id===$("#invoice-client").value);
  if(!client){notify("Please choose a client.",true);return;}if(!calc.items.length){notify("Add at least one valid invoice item.",true);return;}
  const paid=Math.max(0,Number($("#invoice-paid").value)||0);if(paid>calc.total){notify("Amount paid cannot exceed the invoice total.",true);return;}
  const id=$("#invoice-id").value, number=$("#invoice-number").value.trim();
  if(!id&&invoices.some(inv=>String(inv.number||"").toLowerCase()===number.toLowerCase())){notify("This invoice number already exists. The existing invoice was not duplicated.",true);return;}
  const data={number,date:$("#invoice-date").value,dueDate:$("#due-date").value,clientId:client.id,clientName:client.name,items:calc.items,subtotal:calc.subtotal,tax:calc.tax,total:calc.total,paid,notes:$("#invoice-notes").value.trim(),updatedAt:serverTimestamp()};
  const saveButton=$("#save-invoice");invoiceSaving=true;saveButton.disabled=true;saveButton.dataset.originalText=saveButton.textContent;saveButton.textContent="Saving…";
  try{
    if(id)await updateDoc(doc(invoiceCol,id),data);
    else await runTransaction(db,async transaction=>{
      const invoiceRef=doc(invoiceCol,encodeURIComponent(number)),existing=await transaction.get(invoiceRef);
      if(existing.exists())throw new Error("INVOICE_ALREADY_EXISTS");
      transaction.set(invoiceRef,{...data,createdAt:serverTimestamp()});
    });
    await loadData();notify(id?"Invoice updated.":"Invoice saved.");resetInvoice();showView("invoices");
  }catch(err){console.error(err);notify(err.message==="INVOICE_ALREADY_EXISTS"?"This invoice number already exists. The existing invoice was not duplicated.":"Could not save invoice. Check your Firestore rules and try again.",true);}
  finally{invoiceSaving=false;saveButton.disabled=false;saveButton.textContent=saveButton.dataset.originalText||"Save invoice";delete saveButton.dataset.originalText;}
});
$("#preview-invoice").addEventListener("click",()=>{
  const calc=calculateInvoice(),client=clients.find(c=>c.id===$("#invoice-client").value);
  if(!client||!calc.items.length){notify("Choose a client and add at least one item before previewing.",true);return;}
  printInvoice({number:$("#invoice-number").value,date:$("#invoice-date").value,dueDate:$("#due-date").value,clientId:client.id,items:calc.items,subtotal:calc.subtotal,tax:calc.tax,total:calc.total,paid:Number($("#invoice-paid").value)||0,notes:$("#invoice-notes").value});
});
$("#invoice-list").addEventListener("click",async e=>{
  const edit=e.target.closest("[data-edit-invoice]"),del=e.target.closest("[data-delete-invoice]"),pdf=e.target.closest("[data-print-invoice]");
  if(edit)editInvoice(edit.dataset.editInvoice);
  if(pdf){const inv=invoices.find(x=>x.id===pdf.dataset.printInvoice);if(inv)printInvoice(inv);}
  if(del&&confirm("Delete this invoice permanently?")){try{await deleteDoc(doc(invoiceCol,del.dataset.deleteInvoice));await loadData();notify("Invoice deleted.");}catch(err){notify("Could not delete invoice. Check Firestore rules.",true);}}
});
$("#client-form").addEventListener("submit",async e=>{
  e.preventDefault();const id=$("#client-id").value,data={name:$("#client-name").value.trim(),email:$("#client-email").value.trim(),phone:$("#client-phone").value.trim(),address:$("#client-address").value.trim(),updatedAt:serverTimestamp()};
  try{if(id)await updateDoc(doc(clientCol,id),data);else await addDoc(clientCol,{...data,createdAt:serverTimestamp()});$("#client-form").reset();$("#client-id").value="";$("#client-form-title").textContent="Add a client";$("#save-client").textContent="Save client";$("#cancel-client-edit").hidden=true;await loadData();notify(id?"Client updated.":"Client added.");}catch(err){console.error(err);notify("Could not save client. Check your Firestore rules.",true);}
});
$("#cancel-client-edit").addEventListener("click",()=>{$("#client-form").reset();$("#client-id").value="";$("#client-form-title").textContent="Add a client";$("#save-client").textContent="Save client";$("#cancel-client-edit").hidden=true;});
$("#client-list").addEventListener("click",async e=>{
  const edit=e.target.closest("[data-edit-client]"),del=e.target.closest("[data-delete-client]");
  if(edit){const c=clients.find(x=>x.id===edit.dataset.editClient);if(!c)return;$("#client-id").value=c.id;$("#client-name").value=c.name||"";$("#client-email").value=c.email||"";$("#client-phone").value=c.phone||"";$("#client-address").value=c.address||"";$("#client-form-title").textContent="Edit client";$("#save-client").textContent="Update client";$("#cancel-client-edit").hidden=false;window.scrollTo({top:0,behavior:"smooth"});}
  if(del){if(invoices.some(i=>i.clientId===del.dataset.deleteClient)){notify("This client has invoices. Keep the client record so invoice history stays intact.",true);return;}if(confirm("Delete this client?")){try{await deleteDoc(doc(clientCol,del.dataset.deleteClient));await loadData();notify("Client deleted.");}catch(err){notify("Could not delete client.",true);}}}
});
$("#settings-form").addEventListener("submit",async e=>{
  e.preventDefault();settings={businessName:$("#business-name").value.trim(),ownerName:$("#owner-name").value.trim(),email:$("#business-email").value.trim(),phone:$("#business-phone").value.trim(),phone2:$("#business-phone2").value.trim(),address:$("#business-address").value.trim(),phonepeQrUrl:$("#phonepe-qr-url").value.trim(),bankHolder:$("#bank-holder").value.trim(),bankName:$("#bank-name").value.trim(),bankAccount:$("#bank-account").value.trim(),bankIfsc:$("#bank-ifsc").value.trim(),bankBranch:$("#bank-branch").value.trim(),upiId:$("#upi-id").value.trim(),currency:$("#business-currency").value,logoUrl:$("#logo-url").value.trim(),signatureUrl:$("#signature-url").value.trim(),invoicePrefix:$("#invoice-prefix").value.trim()||"TM",updatedAt:serverTimestamp()};
  try{await setDoc(settingsRef,settings,{merge:true});const logo=settings.logoUrl;if(logo){$("#brand-logo").src=logo;$("#brand-logo").style.display="block";}else{$("#brand-logo").style.display="none";}notify("Settings saved.");}catch(err){console.error(err);notify("Could not save settings. Check your Firestore rules.",true);}
});
const logoutModal=$("#logout-modal");
document.querySelectorAll("[data-logout]").forEach(b=>b.addEventListener("click",()=>logoutModal.hidden=false));
$("#cancel-logout").addEventListener("click",()=>logoutModal.hidden=true);
$("#confirm-logout").addEventListener("click",async()=>{try{await signOut(auth);location.replace("index.html");}catch(err){notify("Could not sign out. Please try again.",true);}});
onAuthStateChanged(auth,async user=>{
  if(!user){location.replace("index.html");return;}
  currentUser=user;clientCol=collection(db,"users",user.uid,"clients");invoiceCol=collection(db,"users",user.uid,"invoices");settingsRef=doc(db,"users",user.uid,"settings","profile");
  const now=new Date();$("#greeting").textContent=now.getHours()<12?"Good morning":now.getHours()<17?"Good afternoon":"Good evening";
  $("#today-date").textContent=new Intl.DateTimeFormat("en-IN",{weekday:"short",day:"numeric",month:"short",year:"numeric"}).format(now);
  try{await loadData();if($("#invoice-items").children.length===0)addItemRow();if(!$("#invoice-number").value)$("#invoice-number").value=nextInvoiceNumber();}catch(err){console.error(err);notify("Firebase is connected, but Firestore access was denied. Review the rules for users/{uid}/…",true);}
});
