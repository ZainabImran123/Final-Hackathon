# Sahulat

Sahulat is a MERN marketplace for booking home and health services. Customers request services and follow their booking history, providers submit private verification documents and manage accepted jobs, and administrators review providers and monitor the marketplace.

## Run locally

1. Install the existing dependencies:

   ```powershell
   npm.cmd --prefix backend install
   npm.cmd --prefix frontend install
   ```

2. Copy `backend/.env.example` to `backend/.env`, set `JWT_SECRET` to a long random value, set `MONGODB_URI` to your MongoDB connection string, and configure `ADMIN_EMAIL`. The example uses a local database named `sahulat` and API port `5000`.

3. Copy `frontend/.env.example` to `frontend/.env`. The default API URL points to `http://localhost:5000`.

4. Start the API and frontend in separate terminals:

   ```powershell
   npm.cmd --prefix backend run dev
   npm.cmd --prefix frontend run dev
   ```

   Open the Vite URL (normally `http://localhost:5173`). The Vite development proxy forwards API traffic to port 5000.

## Marketplace roles

- **Customer:** self-register; the account remains pending until approved by the administrator. Approved customers browse services, request bookings, follow status changes, rate completed bookings, and pay from a simulated wallet.
- **Provider:** self-register; the account remains pending until approved by the administrator. Approved providers submit private verification documents, accept matching jobs after provider verification, and review customer feedback.
- **Admin:** one configured administrator reviews customer/provider account requests and provider verification documents, monitors booking/category charts, and exports filtered bookings as CSV.

Public registration only allows customer or provider accounts. Admin approval and rejection are checked by the backend; rejected accounts cannot sign in. The backend checks roles and ownership on protected endpoints; client-side navigation is only a usability layer. The configured admin email is **not** sufficient to create an admin account by itself.

Set `ADMIN_EMAIL` to the single admin email. For local demo setup, the seed script creates that admin and will never overwrite its password or silently replace a different existing administrator. Alternatively, create the first admin through the protected bootstrap flow with `ADMIN_BOOTSTRAP_INVITE`; the server only accepts the configured `ADMIN_EMAIL` and enforces a single admin account. Never hard-code a production password in source code. If a password has been shared in chat or another public place, rotate it before deployment.

## Data and payments

MongoDB stores users and approval state, provider profiles and private documents, bookings with append-only status events and one-time reviews, wallet transactions, one-time admin bootstrap invites, and persistent notifications. Notifications and booking/account updates are delivered with authenticated API polling every 12 seconds rather than a persistent WebSocket connection, so the app works with Vercel serverless functions. Provider documents are limited to PDF/JPEG/PNG files up to 5 MB and can only be downloaded by an administrator. Wallet top-ups and booking payments are simulations; no payment provider or real money is involved. Payment endpoints require an `Idempotency-Key` header.

For Vercel, deploy the backend using `backend/vercel.json`, configure `MONGODB_URI`, `JWT_SECRET`, `ADMIN_EMAIL`, and the frontend origin in `CLIENT_URL`. Configure `VITE_API_BASE_URL` on the frontend to the backend origin when frontend and API are on separate deployments; leave it empty when served from the same origin. Use HTTPS in production so session cookies remain secure. `GET /api/health` reports API and MongoDB connectivity.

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

The seeded provider is verified for both service categories, and the customer starts with demo wallet funds. These are local demo conveniences, not production credentials or real payments. Do not put a fixed password in source code or commit `.env` files.

## Booking demo run-through

1. Open the frontend in two separate browser profiles/windows and sign in as the demo customer in one and demo provider in the other.
2. As the customer, request a service for a future time. The provider receives a live notification and can accept the matching request.
3. As the provider, advance the job through **On the way**, **In progress**, and **Complete job**. The customer sees the complete timestamped booking timeline and live notifications.
4. As the customer, leave a star rating after completion. The provider can see the review on their profile.
5. Sign in as the configured admin in a third profile to approve/reject account requests, review the dashboard charts, and download a filtered booking CSV.

## Architecture

```mermaid
flowchart LR
    Browser["React + Vite browser app<br/>Motion · SweetAlert2"]
    API["Express REST API<br/>HttpOnly JWT cookie · role/ownership guards"]
    Polling["Authenticated REST polling<br/>12-second refresh · Vercel friendly"]
    Passport["Passport Google OAuth"]
    Mongo[("MongoDB<br/>users · bookings/history/reviews<br/>wallet · provider profiles · notifications")]
    Postman["Postman collection"]

    Browser -->|"HTTPS / JSON API"| API
    Browser -->|"authenticated polls"| Polling
    API --> Mongo
    Polling --> API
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
