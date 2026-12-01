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

Required variables in Phase 1:

| Variable | Description | Default |
|---|---|---|
| `NODE_ENV` | `development`, `test`, or `production` | `development` |
| `PORT` | HTTP server port | `5000` |
| `MONGODB_URI` | MongoDB connection string | — (required) |
| `FRONTEND_URL` | Allowed CORS origin(s), comma-separated | `http://localhost:3000` |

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

## Available Scripts

- `npm run dev` — Start development server with `nodemon`
- `npm start` — Start production server with `node`
- `npm test` — Run Jest + Supertest suite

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
