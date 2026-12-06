# Sahulat

Sahulat is a MERN marketplace for booking home and health services. Customers request services and follow their booking history, providers submit private verification documents and manage accepted jobs, and administrators review providers and monitor the marketplace.

## Run locally

1. Install the existing dependencies:

   ```powershell
   npm.cmd --prefix backend install
   npm.cmd --prefix frontend install
   ```

2. Copy `backend/.env.example` to `backend/.env`, set `JWT_SECRET` to a long random value, set `MONGODB_URI` to your MongoDB connection string, and configure `ADMIN_EMAIL` plus `ADMIN_PASSWORD_HASH`. The admin password must be stored as a bcrypt hash, not plaintext. The example uses a local database named `sahulat` and API port `5000`.

3. Copy `frontend/.env.example` to `frontend/.env`. The default API URL points to `http://localhost:5000`.

4. Start the API and frontend in separate terminals:

   ```powershell
   npm.cmd --prefix backend run dev
   npm.cmd --prefix frontend run dev
   ```

   Open the Vite URL (normally `http://localhost:5173`). The Vite development proxy forwards API traffic to port 5000.

## Marketplace roles

- **Customer:** self-register; the account remains pending until approved by the administrator. Approved customers browse administrator-approved services, book them, and have the price deducted immediately from their simulated wallet. Customers can top up their wallet, follow status changes, and rate completed bookings.
- **Provider:** provider accounts are created by the administrator. Providers submit services and prices for separate administrator approval, accept their own jobs, and review customer feedback.
- **Admin:** one configured administrator reviews customer account requests, creates provider accounts, approves provider-submitted services, monitors booking/category charts, and exports filtered bookings as CSV.

Public registration only creates customer accounts; provider accounts can only be created by an authenticated administrator. The configured admin can be provisioned by registering or signing in with the exact configured email and matching `ADMIN_PASSWORD_HASH`; an email match alone never grants admin access. Admin approval and rejection are checked by the backend; rejected accounts cannot sign in. The backend checks roles and ownership on protected endpoints; client-side navigation is only a usability layer.

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD_HASH` in the local environment to configure the single administrator. Generate the hash locally with the installed `bcryptjs` package and keep the original password out of source control. The admin bootstrap rejects attempts to create a second administrator or sign up with the configured email using a different password. The legacy one-time `ADMIN_BOOTSTRAP_INVITE` flow remains available. Never hard-code a production password in source code. If a password has been shared in chat or another public place, rotate it before deployment.

## Data and payments

MongoDB stores users and approval state, provider profiles and private documents, provider-submitted services with admin approval state, bookings with status events and reviews, wallet transactions, one-time admin bootstrap invites, and persistent notifications. A cookie-authenticated Socket.IO connection broadcasts marketplace changes in real time; if a WebSocket connection is unavailable, the browser falls back to authenticated API refreshes every 12 seconds. Provider documents are limited to PDF/JPEG/PNG files up to 5 MB and can only be downloaded by an administrator. Wallet top-ups, booking charges, and cancellation refunds are simulations; no payment provider or real money is involved. Booking and top-up requests require an `Idempotency-Key` header.

For deployment, the frontend Vercel rewrite proxies `/api/*` to `https://final-hackathon-src.vercel.app`. Set backend Vercel variables `CLIENT_URL=https://final-hackathon-three-mu.vercel.app` for OAuth redirects and `CLIENT_ORIGINS` to a comma-separated CORS allowlist including the frontend URL plus any local development origin. If Google sign-in is enabled, set `GOOGLE_CALLBACK_URL=https://final-hackathon-src.vercel.app/api/auth/google/callback` and register that callback URL with Google. Vercel serverless functions do not host a persistent Socket.IO connection, so the browser uses the authenticated REST refresh fallback there; run `backend/server.js` on a persistent host for Socket.IO real-time updates. For local development, set `VITE_API_BASE_URL=http://localhost:5000`; set it to the deployed backend origin when calling the API directly instead of using the Vercel rewrite. Use HTTPS in production so session cookies remain secure. `GET /api/health` reports API and MongoDB connectivity.

## Local demo accounts

The demo seed command creates these accounts in the configured MongoDB database. Set `DEMO_SEED_PASSWORD` in `backend/.env` to a strong, local-only password of at least 12 characters before running it. The customer and provider demo accounts plus a newly seeded admin use this password. The seed command is disabled when `NODE_ENV=production`; it creates missing accounts without resetting existing passwords and refuses to replace an existing admin.

| Role | Username | Email | Password |
| --- | --- | --- | --- |
| Customer | `demo.customer` | `demo.customer@sahulat.local` | `DEMO_SEED_PASSWORD` |
| Provider | `demo.provider` | `demo.provider@sahulat.local` | `DEMO_SEED_PASSWORD` |
| Admin | `sahulat.admin` | `ADMIN_EMAIL` (default: `zainabimran@gmail.com`) | `DEMO_SEED_PASSWORD` |

Run the seed after configuring MongoDB:

```powershell
npm.cmd --prefix backend run seed:demo
```

The seeded provider is verified for both service categories, the customer starts with demo wallet funds, and six clearly labeled sample services are created as approved listings. These are local demo conveniences, not production credentials or real payments. Do not put a fixed password in source code or commit `.env` files.

## Booking demo run-through

1. Open the frontend in two separate browser profiles/windows and sign in as the demo customer in one and demo provider in the other.
2. Sign in as a verified provider and submit a service. As the admin, approve it from **Services**. As the customer, book the approved service for a future time; its price is immediately deducted from the wallet and the provider receives a live notification.
3. As the provider, advance the job through **On the way**, **In progress**, and **Complete job**. The customer sees the complete timestamped booking timeline and live notifications.
4. As the customer, leave a star rating after completion. The provider can see the review on their profile.
5. Sign in as the configured admin in a third profile to approve/reject account requests, review the dashboard charts, and download a filtered booking CSV.

## Architecture

```mermaid
flowchart LR
    Browser["React + Vite browser app<br/>Motion · SweetAlert2"]
    API["Express REST API<br/>HttpOnly JWT cookie · role/ownership guards"]
    Realtime["Authenticated Socket.IO<br/>REST refresh fallback"]
    Passport["Passport Google OAuth"]
    Mongo[("MongoDB<br/>users · bookings/history/reviews<br/>wallet · provider profiles · notifications")]
    Postman["Postman collection"]

    Browser -->|"HTTPS / JSON API"| API
    Browser <-->|"marketplace changes"| Realtime
    Browser -->|"fallback refresh"| API
    API --> Mongo
    API <--> Realtime
    API <--> Passport
    Passport --> Mongo
    Postman -->|"REST smoke/demo requests"| API
```

## API collection

Import [postman/Sahulat.postman_collection.json](./postman/Sahulat.postman_collection.json) into Postman. Set `baseUrl` if the API is not running on `http://localhost:5000/api`, then log in with the appropriate demo account; Postman stores the session cookie for subsequent requests. The collection covers booking lifecycle, reviews, provider feedback, notifications, admin overview, and CSV export.

## AI tool declaration

AI assistance used during this project: **GitHub Copilot via Copilot SDK in VS Code** for code and documentation drafting. Generated changes were reviewed and validated by the project maintainer.

## Checks

```powershell
npm.cmd --prefix backend test
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build
```
