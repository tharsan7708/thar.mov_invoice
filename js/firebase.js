// Firebase web app configuration for Thar.mov Invoice Studio.
// This client configuration is public by design; protect app data with Firestore Security Rules.
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAO-mx2tI5kcswGh3Atp9LLHmTe5VLcLHw",
  authDomain: "tharmov-invoice-studio.firebaseapp.com",
  projectId: "tharmov-invoice-studio",
  storageBucket: "tharmov-invoice-studio.firebasestorage.app",
  messagingSenderId: "576298232159",
  appId: "1:576298232159:web:c543d9cba79b351a27aeea"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const firebaseConfigured = true;
