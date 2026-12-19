# OffCampus — Full-stack Smart Academic Assistant

OffCampus is a deployable student academic organiser with a responsive sage-green/cream interface, a Node.js + Express API, and PostgreSQL persistence.

## What is included

- Student registration and sign-in with bcrypt password hashes, signed seven-day session cookies, logout, profile update and password change.
- User-scoped REST APIs for timetable, assignments, notes, attendance, saved study plans and notifications.
- Dashboard statistics backed by PostgreSQL data.
- Timetable overlap detection and assignment status/deadline management.
- A weekly study-plan generator that stores a personalised plan in the database.
- Nova AI server endpoint using OpenAI's Responses API. The API key stays on the server.
- Red warning styling for overdue/urgent assignments and low attendance; cream, moss and pistachio remain the core palette.
- Responsive layout for desktop and mobile.
- Dockerfile and Docker Compose for local/container deployment.

New accounts are seeded with clearly editable sample timetable entries, assignments, notes and attendance so a student can explore the dashboard immediately. All sample rows belong only to the account that registered.

## Quick start (Docker — easiest)

Prerequisites: Docker Desktop or Docker Engine with Compose.

1. Copy `.env.example` to `.env`.
2. Set `JWT_SECRET` to a random secret of at least 32 characters. Example generation command:

   ```bash
   node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
   ```

3. Optional: add your OpenAI API key to `OPENAI_API_KEY` and keep `OPENAI_MODEL=gpt-6.1-terra` (or set a model available to your API account).
4. Start the app:

   ```bash
   docker compose up --build
   ```

5. Open `http://localhost:3000`, create an account, and start using OffCampus.

PostgreSQL data is stored in the Docker volume `offcampus-db`. To stop the containers without deleting data, run `docker compose down`. **Do not run `docker compose down -v` unless you intend to delete the local database.**

## Run without Docker

Prerequisites: Node.js 24 LTS and PostgreSQL 15+.

1. Create a PostgreSQL database and user.
2. Copy `.env.example` to `.env` and update `DATABASE_URL`, `JWT_SECRET`, and optional AI settings.
3. Install packages and start the server:

   ```bash
   npm install
   npm start
   ```

The server applies `schema.sql` at startup. It listens on `0.0.0.0:$PORT` (default 3000).

## Deploy on Render

This project can be deployed as one Node web service plus a managed PostgreSQL database.

1. Push this folder to a GitHub repository.
2. In Render, create a PostgreSQL database. Copy its **internal** connection string.
3. Create a **Web Service** connected to that repository.
4. Set the build command to `npm install` and start command to `npm start`.
5. Add these environment variables to the web service:
   - `NODE_ENV` = `production`
   - `NODE_VERSION` = `24.24.0` (or use the included `.node-version` file)
   - `DATABASE_URL` = the database internal connection string
   - `JWT_SECRET` = a new, random secret (at least 32 characters)
   - `DB_SSL` = `false` when using Render's internal database connection; follow your database provider's connection guidance if using an external URL
   - `OPENAI_API_KEY` = your API key (optional; needed for live Nova AI answers)
   - `OPENAI_MODEL` = `gpt-6.1-terra` or another model your API account can access
6. Deploy. The health endpoint is `/api/health`.

Render requires a public web service to bind to `0.0.0.0`; this server is configured to do that. Use a persistent managed PostgreSQL database for production data. Avoid relying on a web service's local filesystem for student data.

## API reference

All protected routes use the secure `offcampus_session` HttpOnly cookie. The frontend and API are same-origin; browser requests include credentials automatically.

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/health` | Database and server health |
| POST | `/api/auth/register` | Create account, seed initial sample workspace |
| POST | `/api/auth/login` | Sign in |
| POST | `/api/auth/logout` | Clear session cookie |
| GET | `/api/auth/me` | Current signed-in student |
| PATCH | `/api/profile` | Update student profile |
| PATCH | `/api/profile/password` | Change password |
| GET | `/api/dashboard` | Dashboard metrics and upcoming work |
| GET, POST, DELETE | `/api/timetable` | List/add/remove classes |
| GET, POST, PATCH, DELETE | `/api/assignments` | List/add/update status/delete assignments |
| GET, POST, PUT, DELETE | `/api/notes` | Create and manage notes |
| GET, POST | `/api/attendance` | List/upsert attendance records |
| GET | `/api/study-plan/latest` | Retrieve latest saved weekly plan |
| POST | `/api/study-plan/generate` | Generate and save a weekly study plan |
| GET | `/api/calendar` | Assignment events for calendar use |
| GET | `/api/notifications` | List notifications |
| PATCH | `/api/notifications/:id/read` | Mark one notification read |
| POST | `/api/notifications/read-all` | Mark all notifications read |
| POST | `/api/ai/chat` | Nova AI response through OpenAI Responses API |

## Important configuration notes

- `JWT_SECRET` is mandatory and must be kept private. Do not commit `.env`.
- `OPENAI_API_KEY` is optional for the rest of the application but required for live Nova AI answers. It is read only by the server and never delivered to the browser.
- `OPENAI_MODEL` must be a model identifier enabled for your API account. Model availability and pricing depend on your account.
- Password reset emails, Google OAuth, push notifications, calendar sync, file/PDF ingestion, and timed background reminders are not included. They need additional third-party credentials and/or services.
- The current planner generates a balanced weekly schedule using subject difficulty and selected study time. It is not a machine-learning recommendation engine yet.
- Dashboard study time is calculated from the saved weekly plan, not tracked from actual device usage or completed sessions.
- The attendance tracker records numbers entered by the student; it does not integrate with a college attendance system.

## Security summary

- Passwords are hashed with bcryptjs.
- Session tokens are signed, time-limited, and stored in HttpOnly, SameSite=Lax cookies.
- Protected data queries are scoped to the authenticated user ID.
- SQL queries are parameterised.
- Helmet security headers and API/auth/chat rate limits are enabled.
- Input lengths and core domain values are validated server-side.

Before using real student personal data at scale, have the deployment reviewed for your institution's privacy, security, backup, retention and data-protection requirements.
