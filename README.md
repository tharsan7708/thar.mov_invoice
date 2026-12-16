# Thar.mov Invoice Studio

Responsive, dark-and-gold freelance invoicing workspace for Thar.mov.

## Current features

- Firebase Email/Password sign-in.
- Dashboard with live billed, paid and pending totals, date filters, recent outstanding invoices and six-month billing activity.
- Client directory with add, edit, search and delete.
- Invoice creation with multiple line items, quantity, rate, tax, paid amount and balance due.
- Invoice search and status filtering, edit/delete, and print-to-PDF.
- Business settings for business name, owner, email, phone, address, currency, invoice prefix and hosted logo URL.
- Responsive navigation for desktop and mobile.

## Technology

- HTML, CSS and JavaScript ES modules.
- Firebase Authentication and Cloud Firestore (Firebase Web SDK 11.6.0).
- Browser print dialog for saving invoices as PDF.

## Firebase data layout

The app stores data under the signed-in Firebase user's UID:

- `users/{uid}/clients/{clientId}`
- `users/{uid}/invoices/{invoiceId}`
- `users/{uid}/settings/profile`

This keeps each account's workspace data separate. The app expects Firestore rules that permit an authenticated user to read and write only documents under their own UID. A matching example is included in `firestore.rules`. Publish the contents of that file in Firebase Console → Firestore Database → Rules if your current rules do not already support this path.

## Firebase setup

1. Enable Email/Password under Authentication → Sign-in method.
2. Create the sign-in user with email `thar.mov@login.tharmov.app`.
3. Register a Firebase Web App and keep its web configuration in `js/firebase.js`.
4. Create Firestore and publish owner-scoped rules.
5. Sign in to the website and add clients before creating invoices.

The website login uses username `thar.mov` and Firebase Authentication validates the password. The password is never stored in this repository.

## GitHub Pages deployment

The frontend is static and can be hosted on GitHub Pages. In repository Settings → Pages, select **Deploy from a branch**, branch `main`, folder `/ (root)`, then save. The Firebase project provides authentication and database services; GitHub Pages serves the frontend.

## Logo asset

The workspace currently looks for `assets/tharmov-logo.webp`. Add your original logo image at that exact path to replace the temporary “T.” mark. The dashboard screenshot is not used as the logo.
