# CREWI Receipt Search + Claim Portal

This project provides:
- Public deposit search using uploaded sheet headings
- Claim submission (name in receipt, address, email, mobile)
- Password-protected admin panel
- Admin upload dashboard for `.xlsx/.xls/.xlsm/.csv`
- Admin claim approval/rejection workflow
- Rate limiting + one-claim-per-record (pending) guard

## Tech
- Next.js 14 (App Router)
- PostgreSQL (`pg`)
- `xlsx` for Excel/CSV parsing

## Required Environment Variables
Create `.env` from `.env.example` and set:
- `ADMIN_PASSWORD`
- `DATABASE_URL`

Example `DATABASE_URL`:
- `postgres://USER:PASSWORD@HOST:5432/DBNAME?sslmode=require`

## Setup
1. `npm install`
2. Copy env file:
   - `copy .env.example .env`
3. Set `ADMIN_PASSWORD` and `DATABASE_URL`
4. Run:
   - `npm run dev`

## Admin Access
- Open `/admin`
- Enter password from `ADMIN_PASSWORD`
- Default password is `.` if not changed

## Data Behavior
- Uploaded files are saved to `assets/uploads/`
- Parsed rows, claims, and admin workflow data are stored in PostgreSQL
- On each upload, the new batch becomes the current searchable dataset
- Claims history remains in DB

## Routes
- Public: `/`
- Admin: `/admin`

## APIs
- `POST /api/search`
- `GET /api/search/headings`
- `POST /api/claims`
- `POST /api/admin/login`
- `POST /api/admin/logout`
- `GET /api/admin/session`
- `POST /api/admin/uploads`
- `POST /api/admin/uploads/clear`
- `GET /api/admin/claims`
- `POST /api/admin/claims/:id/approve`
- `POST /api/admin/claims/:id/reject`

## Notes
- v1 excludes OTP and PDF generation.
- Search results mask sensitive data before claim submission.
- Basic in-memory rate limiting is included; replace with Redis for high-traffic production.
