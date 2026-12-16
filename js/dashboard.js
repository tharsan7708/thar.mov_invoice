import { auth, db, firebaseConfigured } from "./firebase.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

const $ = selector => document.querySelector(selector);
const modal = $("#logout-modal");
const dateNow = new Date();
const hour = dateNow.getHours();
$("#greeting").textContent = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
$("#today-date").textContent = new Intl.DateTimeFormat("en-IN", { weekday:"short", day:"numeric", month:"short", year:"numeric" }).format(dateNow);

onAuthStateChanged(auth, user => {
  if (!user) {
    location.replace("index.html");
    return;
  }
  if (!firebaseConfigured) {
    $("#filter-caption").textContent = "Firebase configuration is pending. Dashboard data will load after connection.";
  }
});

document.querySelectorAll("[data-logout]").forEach(button => button.addEventListener("click", () => {
  modal.hidden = false;
  $("#confirm-logout").focus();
}));
$("#cancel-logout").addEventListener("click", () => { modal.hidden = true; });
modal.addEventListener("click", event => { if (event.target === modal) modal.hidden = true; });
$("#confirm-logout").addEventListener("click", async () => {
  const button = $("#confirm-logout");
  button.disabled = true;
  try {
    await signOut(auth);
    location.replace("index.html");
  } catch (error) {
    console.error("Logout failed:", error);
    button.disabled = false;
  }
});

$("#mobile-menu").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
document.addEventListener("click", event => {
  if (window.innerWidth <= 650 && !event.target.closest("#sidebar") && !event.target.closest("#mobile-menu")) {
    $("#sidebar").classList.remove("open");
  }
});

const period = $("#period-filter");
const fromWrap = $("#from-wrap");
const toWrap = $("#to-wrap");
const caption = $("#filter-caption");
function updateFilterView() {
  const custom = period.value === "custom";
  fromWrap.hidden = !custom;
  toWrap.hidden = !custom;
  const labels = {all:"Showing all recorded invoices",month:"Showing invoices from this month",year:"Showing invoices from this year",custom:"Choose a date range to filter invoice totals"};
  caption.textContent = labels[period.value];
}
period.addEventListener("change", updateFilterView);
$("#reset-filters").addEventListener("click", () => {
  period.value = "all";
  $("#date-from").value = "";
  $("#date-to").value = "";
  updateFilterView();
});
updateFilterView();

// Invoice aggregation, charts and outstanding invoice rows will be connected to
// Firestore once the owner adds the Firebase project configuration and rules.