# Thar.mov Invoice Studio

Responsive freelance billing and invoice management for Thar.mov.

## Current build

- Responsive dark-and-gold login page.
- Username gate for `thar.mov`; Firebase Authentication validates the password.
- Dashboard shell with morning/afternoon/evening greeting.
- Responsive sidebar and logout confirmation.
- Period filter controls (all time, month, year, custom range).
- Metric cards, billing chart placeholder and outstanding-invoice table placeholder.

## Technology

- HTML, CSS and JavaScript modules
- Firebase Authentication and Cloud Firestore
- Chart.js (planned for dashboard analytics)
- jsPDF / HTML-to-PDF (planned for invoices and receipts)
- GitHub Pages hosting

## Firebase setup

1. Create a Firebase project and register a Web App.
2. Enable **Authentication → Email/Password**.
3. Create the single sign-in user with email `thar.mov@login.tharmov.app` and the password you choose for the Thar.mov login.
4. Add your Firebase web app configuration to `js/firebase.js`, replacing each `YOUR_...` placeholder.
5. Create Firestore and apply restrictive security rules so only the authenticated owner can read/write the app data.
6. Keep passwords and service-account keys out of GitHub. Firebase web config is client-side configuration; Firestore security rules are what protect the data.

The website login accepts the username `thar.mov` and passes the entered password to Firebase Authentication. Incorrect usernames and passwords display **Incorrect username or password**.

## GitHub Pages

In repository Settings → Pages, choose **Deploy from a branch**, select `main` and `/ (root)`. Save and wait for the Pages deployment. The site uses relative paths and can be served from a GitHub Pages project URL.

## Planned next modules

1. Firestore schema and dashboard totals with month/year/custom date filtering.
2. Clients directory and reusable client selection.
3. Invoice editor, calculations, preview and PDF download.
4. Instalment payment ledger and receipts showing transaction amount, cumulative paid amount and remaining due.
5. Settings for company details, logo, PhonePe QR, bank details and the original signature image.
6. Mobile/laptop testing and deployment verification.
