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
- Local JSON file storage for upload/search data
- Google Sheets API (service account) for claims
- `xlsx` for Excel/CSV parsing

## Required Environment Variables
Create `.env` from `.env.example` and set:
- `ADMIN_PASSWORD`
- `GOOGLE_SHEETS_SPREADSHEET_ID`
- `GOOGLE_SERVICE_ACCOUNT_EMAIL`
- `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`
- `GOOGLE_SHEETS_CLAIMS_TAB` (optional, default `Claims`)

## Setup
1. `npm install`
2. Copy env file:
   - `copy .env.example .env`
3. Set all required env vars
4. Share your Google Sheet with the service account email (Editor access)
5. Run:
   - `npm run dev`

## Admin Access
- Open `/admin`
- Enter password from `ADMIN_PASSWORD`
- Default password is `.` if not changed

## Data Behavior
- Uploaded files are saved to `assets/uploads/` (if persisted)
- Current upload dataset for search is stored locally in `assets/storage/current-upload.json` (or `/tmp/crewi-storage/current-upload.json` on Vercel)
- On Vercel/serverless, local storage uses `/tmp` and is ephemeral (can reset between invocations/redeploys).

- Claims and claim review workflow are stored in Google Sheets
- On each upload, the new batch becomes the current searchable dataset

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


