# CREWI Receipt Search + Claim Portal (v1)

This project implements:
- Public deposit search by uploaded sheet headings
- Claim submission (name in receipt, address, email, mobile)
- Password-protected admin panel
- Admin upload dashboard for `.xlsx/.xls/.xlsm/.csv`
- Uploaded files saved to `assets/uploads/`
- Active parsed dataset stored in `assets/data/store.json` and kept until next upload
- Admin claim approval/rejection workflow
- Rate limiting + one-claim-per-record guard

## Tech
- Next.js 14 (App Router)
- Local JSON storage (no database required)
- `xlsx` for Excel/CSV parsing

## Setup
1. Install dependencies:
   - `npm install`
2. Copy environment file:
   - `copy .env.example .env`
3. Set admin password in `.env`.
4. Start app:
   - `npm run dev`

## Admin Access
- Open `/admin`
- Enter password from `ADMIN_PASSWORD`
- Default password is `.` if not changed

## Upload Storage
- Every uploaded file is saved to:
  - `assets/uploads/<timestamp>-<uuid>-<filename>`
- Parsed live records and claims are saved in:
  - `assets/data/store.json`
- Current data stays available until next upload replaces it.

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
- `GET /api/admin/claims`
- `POST /api/admin/claims/:id/approve`
- `POST /api/admin/claims/:id/reject`

## Notes
- v1 intentionally excludes OTP and PDF generation.
- Search results are masked before claim submission.
- Basic in-memory rate limiting is included; replace with Redis in production.
