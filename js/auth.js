import { auth, firebaseConfigured } from "./firebase.js";
import { signInWithEmailAndPassword, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

const USERNAME = "thar.mov";
// Create this Firebase Authentication email/password user in Firebase Console.
// The password is never stored in this source file.
const AUTH_EMAIL = "thar.mov@login.tharmov.app";

const form = document.querySelector("#login-form");
const usernameInput = document.querySelector("#username");
const passwordInput = document.querySelector("#password");
const errorBox = document.querySelector("#login-error");
const submitButton = document.querySelector("#login-submit");
const toggleButton = document.querySelector("#toggle-password");

document.querySelector("#year").textContent = new Date().getFullYear();

onAuthStateChanged(auth, user => {
  if (user && location.pathname.endsWith("index.html") || user && location.pathname === "/") {
    location.replace("dashboard.html");
  }
});

toggleButton.addEventListener("click", () => {
  const show = passwordInput.type === "password";
  passwordInput.type = show ? "text" : "password";
  toggleButton.textContent = show ? "Hide" : "Show";
  toggleButton.setAttribute("aria-label", show ? "Hide password" : "Show password");
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  errorBox.textContent = "";
  const username = usernameInput.value.trim();
  const password = passwordInput.value;

  if (username !== USERNAME || !password) {
    errorBox.textContent = "Incorrect username or password.";
    return;
  }
  if (!firebaseConfigured) {
    errorBox.textContent = "Firebase is not connected yet. Add your Firebase configuration first.";
    return;
  }

  submitButton.disabled = true;
  submitButton.querySelector("span").textContent = "Signing in…";
  try {
    await signInWithEmailAndPassword(auth, AUTH_EMAIL, password);
    location.replace("dashboard.html");
  } catch (error) {
    console.error("Sign-in failed:", error.code);
    errorBox.textContent = "Incorrect username or password.";
    passwordInput.value = "";
    passwordInput.focus();
  } finally {
    submitButton.disabled = false;
    submitButton.querySelector("span").textContent = "Sign in";
  }
});