import { auth, db } from "./firebase.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { collection, addDoc, getDocs, doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const $ = s => document.querySelector(s);
const money = n => new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(Number(n)||0);
const safe = v => String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const today = () => new Date().toISOString().slice(0,10);
let currentUser=null, clients=[], invoices=[], settings={}, activeView="dashboard", toastTimer;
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
  clients=cs.docs.map(d=>({id:d.id,...d.data()})); invoices=is.docs.map(d=>({id:d.id,...d.data()}));
  settings=ss.exists()?ss.data():{};
  $("#business-name").value=settings.businessName||"Thar.mov";$("#owner-name").value=settings.ownerName||"Tharsan";
  $("#business-email").value=settings.email||currentUser.email||"";$("#business-phone").value=settings.phone||"";
  $("#business-address").value=settings.address||"";$("#business-currency").value=settings.currency||"INR";
  $("#logo-url").value=settings.logoUrl||"";$("#invoice-prefix").value=(!settings.invoicePrefix||settings.invoicePrefix==="THAR")?"TM":settings.invoicePrefix;
  $("#account-email").textContent=currentUser.email||"Signed in";renderAll();
}
function addItemRow(item={description:"",qty:1,rate:0}){
  const tr=document.createElement("tr");tr.className="invoice-item-row";
  tr.innerHTML='<td><input class="item-description" required placeholder="Service or product"></td><td><input class="item-qty" type="number" min="0.01" step="0.01" value="'+safe(item.qty)+'"></td><td><input class="item-rate" type="number" min="0" step="0.01" value="'+safe(item.rate)+'"></td><td class="item-amount">₹0.00</td><td><button class="remove-item" type="button" aria-label="Remove item">×</button></td>';
  tr.querySelector(".item-description").value=item.description||"";
  tr.querySelectorAll("input").forEach(i=>i.addEventListener("input",calculateInvoice));
  tr.querySelector(".remove-item").addEventListener("click",()=>{tr.remove();calculateInvoice();});
  $("#invoice-items").append(tr);calculateInvoice();
}
function collectItems(){
  return [...document.querySelectorAll(".invoice-item-row")].map(r=>({description:r.querySelector(".item-description").value.trim(),qty:Number(r.querySelector(".item-qty").value)||0,rate:Number(r.querySelector(".item-rate").value)||0})).filter(x=>x.description&&x.qty>0);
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
  const w=window.open("","_blank","width=900,height=700");if(!w){notify("Please allow pop-ups to preview or print invoices.",true);return;}
  const itemRows=(inv.items||[]).map(x=>'<tr><td>'+safe(x.description)+'</td><td>'+x.qty+'</td><td>'+money(x.rate)+'</td><td>'+money(x.qty*x.rate)+'</td></tr>').join("");
  const s=settings;
  w.document.write('<!doctype html><html><head><title>'+safe(inv.number)+'</title><style>body{font:14px Arial;color:#222;padding:40px}header{display:flex;justify-content:space-between;border-bottom:2px solid #c18a2b;padding-bottom:20px}h1{color:#b27a1c}table{width:100%;border-collapse:collapse;margin-top:35px}th,td{text-align:left;padding:12px;border-bottom:1px solid #ddd}.totals{margin:25px 0 0 auto;width:260px}.totals p{display:flex;justify-content:space-between}.grand{font-size:20px;font-weight:bold;border-top:2px solid #333;padding-top:12px}.muted{color:#666}button{padding:10px 18px;background:#b27a1c;color:#fff;border:0;border-radius:5px}@media print{button{display:none}}</style></head><body><header><div><h1>'+safe(s.businessName||"Thar.mov")+'</h1><p>'+safe(s.ownerName||"")+'</p><p>'+safe(s.address||"")+'</p><p>'+safe(s.email||"")+' '+safe(s.phone||"")+'</p></div><div><h2>INVOICE</h2><p><b>'+safe(inv.number)+'</b></p><p>Date: '+safe(inv.date||"")+'</p><p>Due: '+safe(inv.dueDate||"—")+'</p></div></header><h3>Bill to</h3><p><b>'+safe(client.name)+'</b><br>'+safe(client.address||"")+'<br>'+safe(client.email||"")+' '+safe(client.phone||"")+'</p><table><thead><tr><th>Description</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead><tbody>'+itemRows+'</tbody></table><div class="totals"><p><span>Subtotal</span><b>'+money(inv.subtotal)+'</b></p><p><span>Tax ('+(inv.tax||0)+'%)</span><b>'+money((inv.total||0)-(inv.subtotal||0))+'</b></p><p class="grand"><span>Total</span><b>'+money(inv.total)+'</b></p><p><span>Paid</span><b>'+money(inv.paid)+'</b></p><p><span>Balance due</span><b>'+money(invoiceBalance(inv))+'</b></p></div><p class="muted">'+safe(inv.notes||"Thank you for your business.")+'</p><p style="margin-top:65px">For '+safe(s.businessName||"Thar.mov")+'<br><br><br>________________________<br>Authorized signature</p><button onclick="window.print()">Print / Save as PDF</button></body></html>');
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
  e.preventDefault();const calc=calculateInvoice(), client=clients.find(c=>c.id===$("#invoice-client").value);
  if(!client){notify("Please choose a client.",true);return;}if(!calc.items.length){notify("Add at least one valid invoice item.",true);return;}
  const paid=Math.max(0,Number($("#invoice-paid").value)||0);if(paid>calc.total){notify("Amount paid cannot exceed the invoice total.",true);return;}
  const data={number:$("#invoice-number").value.trim(),date:$("#invoice-date").value,dueDate:$("#due-date").value,clientId:client.id,clientName:client.name,items:calc.items,subtotal:calc.subtotal,tax:calc.tax,total:calc.total,paid,notes:$("#invoice-notes").value.trim(),updatedAt:serverTimestamp()};
  try{const id=$("#invoice-id").value;if(id)await updateDoc(doc(invoiceCol,id),data);else await addDoc(invoiceCol,{...data,createdAt:serverTimestamp()});await loadData();notify(id?"Invoice updated.":"Invoice saved.");resetInvoice();showView("invoices");}catch(err){console.error(err);notify("Could not save invoice. Check your Firestore rules and try again.",true);}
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
  e.preventDefault();settings={businessName:$("#business-name").value.trim(),ownerName:$("#owner-name").value.trim(),email:$("#business-email").value.trim(),phone:$("#business-phone").value.trim(),address:$("#business-address").value.trim(),currency:$("#business-currency").value,logoUrl:$("#logo-url").value.trim(),invoicePrefix:$("#invoice-prefix").value.trim()||"TM",updatedAt:serverTimestamp()};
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
