# CalmWeek Backend

REST API backend for **CalmWeek**, built with Node.js, Express.js (ES Modules), and MongoDB/Mongoose.

## Technology Stack

- **Runtime:** Node.js (v22+)
- **Framework:** Express.js
- **Language:** JavaScript (ES Modules)
- **Database & ODM:** MongoDB + Mongoose
- **Validation:** Zod
- **Security & Ops:** Helmet, CORS, `express-rate-limit`, Pino
- **Testing:** Jest + Supertest

## Prerequisites

- Node.js v20+ (tested on v22.23.1)
- npm v10+
- Running MongoDB instance (local `mongod`, Docker, or MongoDB Atlas)

## Installation

```bash
npm install
```

## Environment Configuration

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

| Variable | Required | Description |
|---|---|---|
| `NODE_ENV` | No | `development`, `test`, or `production` (default: `development`) |
| `PORT` | No | HTTP server port (default: `5000`) |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes, except in tests | At least 32 characters of random secret material |
| `JWT_EXPIRES_IN` | No | JWT lifetime accepted by `jsonwebtoken` (default: `7d`) |
| `FRONTEND_URL` | No | Allowed CORS origins, comma-separated (default: `http://localhost:3000`) |
| `SMTP_HOST` | For password reset | SMTP server hostname; reset requests return `503` if not configured |
| `SMTP_PORT` | No | SMTP server port (default: `587`; TLS is used automatically on `465`) |
| `SMTP_USER` / `SMTP_PASS` | Optional pair | SMTP authentication credentials; set both or neither |
| `EMAIL_FROM` | No | Sender address for reset email |
| `GEMINI_API_KEY` | No | Existing Gemini provider key for chat while Python is disabled and for study-plan generation |
| `AI_MODEL` | No | AI model name (default: `gemini-2.5-flash`) |
| `AI_SERVICE_ENABLED` | No | Set `true` to route chat generation to internal Python RAG (default `false`, preserving current Gemini chat) |
| `AI_SERVICE_URL` | When enabled | Internal FastAPI URL; never send it to Android |
| `AI_SERVICE_API_KEY` | When enabled | Shared Node-to-Python secret; keep server-side only |
| `AI_SERVICE_TIMEOUT_MS` | No | Python request timeout in milliseconds (default `60000`) |
| `STUDY_PLAN_HISTORY_DAYS` | No | Bounded personal-history lookback used to personalize generated study plans (default `30`, range `7`–`90`) |

JWT secrets must be at least 32 characters in every environment where supplied and are required in development and production. Keep `.env` private; never commit real secrets. SMTP is optional to start the backend, but must be configured for password-reset requests to send email.

## MongoDB Setup

Start a local MongoDB instance (for example, via Docker):

```bash
docker run -d --name calmweek-mongo -p 27017:27017 mongo:7
```

Then set `MONGODB_URI=mongodb://localhost:27017/calmweek` in `.env`.

## Running the Server

- **Development (auto-reload with nodemon):**
  ```bash
  npm run dev
  ```
- **Production:**
  ```bash
  npm start
  ```

## Authentication API

All endpoints are under `/api/v1/auth`. Registration and login return `{ "token": "...", "user": { ... } }`; passwords follow the 8–128 character uppercase/lowercase/number rules.

| Method and path | Purpose |
|---|---|
| `POST /register` | Create an account with `fullName`, `email`, and `password` |
| `POST /login` | Authenticate with `email` and `password` |
| `POST /reset-password` | Request email reset instructions with `email`; unknown email receives the same response |
| `POST /reset-password/confirm` | Confirm a reset with `token` and `newPassword` |

Reset requests return a conditional generic message to avoid disclosing whether an email is registered. Tokens expire after 30 minutes and are single-use. Confirmation returns `{ "message": "Password has been reset successfully.", "success": true }`; invalid, expired, or reused tokens return a standardized `400 BAD_REQUEST`. SMTP delivery failures return a standardized `503 SERVICE_UNAVAILABLE`.

## Available Scripts

- `npm run dev` — Start development server with `nodemon`
- `npm start` — Start production server with `node`
- `npm test` — Run Jest + Supertest suite
- `npm install` — Install project dependencies

## Local Development and Tests

1. Install Node.js v20+ and npm v10+.
2. Run `npm install`.
3. Start MongoDB locally or provide an Atlas URI in `.env`.
4. Copy `.env.example` to `.env`, set `MONGODB_URI` and a unique `JWT_SECRET` of at least 32 characters. Configure SMTP to test password-reset email delivery.
5. Run `npm run dev`; run `npm test` for the Jest/Supertest suite.

## Health Endpoint

`GET /api/v1/health`

```bash
curl -i http://localhost:5000/api/v1/health
```

Example response (`200 OK`):

```json
{
  "status": "ok",
  "database": "connected",
  "environment": "development",
  "timestamp": "2026-11-28T10:30:00Z"
}
```

## Python RAG integration

With `AI_SERVICE_ENABLED=true`, Node routes persisted `WELLNESS` and `STUDY_PLANNER` conversations to separate Python prompt/retrieval pipelines; otherwise chat uses Gemini. Study-plan generation remains on the existing Gemini generation route, while Node can request approved educational sources from Python's retrieval-only `/retrieve` endpoint. Set `AI_SERVICE_ENABLED=true`, `AI_SERVICE_URL=https://mindbridgeai-service.onrender.com`, and `AI_SERVICE_API_KEY` in the Node service's Render environment. Set the Python service's `SERVICE_API_KEY` to the exact same secret. Keep both service keys server-side; never put them in Android configuration. The Node API remains the only client-facing API: it derives conversation type from the owned conversation and user identity from JWT auth.

Message sends accept an optional `requestId`. Node stores the user message as `PENDING` before model generation, then marks it `COMPLETED` after storing the assistant answer, or `FAILED` with a safe code on error. Repeating a completed request ID returns the stored answer. Existing Android requests without request IDs remain valid. Generated study plans use authenticated, bounded task/session/mood/assessment context and approved educational retrieval; raw journal excerpts are excluded unless the request explicitly opts in. `STUDY_PLAN_HISTORY_DAYS` bounds the history window. Plans are persisted as `DRAFT` and updated in place when accepted or rejected. Configure Qdrant Cloud using `QDRANT_URL` and `QDRANT_API_KEY` in the Python service. The Qdrant credential stays server-side.

Node creates the unique `(userId, requestId, role)` message index before listening. It stores a successful model result on the pending user record before inserting the assistant record, allowing same-ID retries to finish persistence without another inference when the assistant insert fails. Exactly-once provider execution cannot be guaranteed if MongoDB is unavailable before that result is durably cached; clients must reuse the same request ID for deduplication. A process crash before inference/cache leaves a pending record that needs operational reconciliation rather than automatic re-inference.
