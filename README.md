# Sahulat

Sahulat is a MERN marketplace for booking home and health services. Customers request services and follow their booking history, providers submit private verification documents and manage accepted jobs, and administrators review providers and monitor the marketplace.

## Run locally

1. Install the existing dependencies:

   ```powershell
   npm.cmd --prefix backend install
   npm.cmd --prefix frontend install
   ```

2. Copy `backend/.env.example` to `backend/.env`, set `JWT_SECRET` to a long random value, and set `MONGODB_URI` to your MongoDB connection string. The example uses a local database named `sahulat` and API port `5000`.

3. Copy `frontend/.env.example` to `frontend/.env`. The default API URL points to `http://localhost:3000`.

4. Start the API and frontend in separate terminals:

   ```powershell
   npm.cmd --prefix backend run dev
   npm.cmd --prefix frontend run dev
   ```

   Open the Vite URL (normally `http://localhost:5173`). The Vite development proxy forwards API and Socket.IO traffic to port 5000.

## Marketplace roles

- **Customer:** browse services, request bookings, cancel eligible bookings, follow status changes, and pay from a simulated wallet.
- **Provider:** create a profile, upload verification documents, and accept and progress matching jobs after admin verification.
- **Admin:** review provider applications and private documents, monitor bookings and marketplace metrics, and issue expiring one-time admin invites.

Public registration only allows customer or provider accounts. Admin registration requires an invite created by an authenticated administrator. The backend checks roles and ownership on protected endpoints; client-side navigation is only a usability layer.

For the first administrator only, set `ADMIN_BOOTSTRAP_INVITE` in `backend/.env` to a strong one-time code and enter it on the admin registration form. The code is consumed once and is accepted only before an admin exists. Subsequent admin accounts must use expiring invites created from the admin dashboard.

## Data and payments

MongoDB stores users, provider profiles and private documents, bookings with append-only status events, wallet transactions, one-time admin invites, and persistent notifications. Provider documents are limited to PDF/JPEG/PNG files up to 5 MB and can only be downloaded by an administrator. Wallet top-ups and booking payments are simulations; no payment provider or real money is involved. Payment endpoints require an `Idempotency-Key` header.

Set `CLIENT_URL` to the exact frontend origin(s) in production (comma-separated if needed). Use HTTPS in production so the session cookie remains secure. `GET /api/health` reports API and MongoDB connectivity.

## Checks

```powershell
npm.cmd --prefix backend test
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build
```
