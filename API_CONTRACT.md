# CalmWeek (MindBridge) — Backend API Specification & Contract

> **Last Updated:** 2026-12-02
> **Maintenance Rule:** Update this document whenever a new feature, DTO, or endpoint is added so Android and Backend stay aligned.

This document is the single source of truth for REST API endpoints, request/response JSON contracts, validation rules, and current implementation status between the **MindBridge Android app** and the **CalmWeek Node.js/Express backend**.

---

## Status Legend

| Status | Meaning |
| --- | --- |
| **IMPLEMENTED (Backend)** | Route and controller exist in `src/`. |
| **ANDROID CONTRACT** | Defined in Android Retrofit (`AIApiService.kt`) + DTOs; currently falls back to local mocks when backend is unavailable. |
| **LOCAL ONLY / PLANNED** | Currently implemented only locally (Room / DataStore); backend contract defined for future sync. |

---

## Endpoint Inventory

| Area | Method & Path | Status | Source of Truth |
| --- | --- | --- | --- |
| Auth | `POST /api/v1/auth/register` | **IMPLEMENTED (Backend)** | `src/modules/auth/` |
| Auth | `POST /api/v1/auth/login` | **IMPLEMENTED (Backend)** | `src/modules/auth/` |
| Auth | `POST /api/v1/auth/refresh` | **IMPLEMENTED (Backend)** | `src/modules/auth/` |
| Auth | `POST /api/v1/auth/logout` | **IMPLEMENTED (Backend)** | `src/modules/auth/` |
| Auth | `POST /api/v1/auth/reset-password` | **IMPLEMENTED (Backend)** | `src/modules/auth/` |
| AI Chat | `POST /api/v1/ai/conversations` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| AI Chat | `GET /api/v1/ai/conversations` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| AI Chat | `GET /api/v1/ai/conversations/{id}/messages` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| AI Chat | `POST /api/v1/ai/conversations/{id}/messages` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| AI Chat | `POST /api/v1/ai/conversations/{id}/messages/stream` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| AI Chat | `DELETE /api/v1/ai/conversations/{id}` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| AI Insights | `GET /api/v1/ai/insights` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| AI Summarize | `POST /api/v1/ai/summarize` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| AI Documents | `POST /api/v1/ai/documents` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| Voice Session | `POST /api/v1/voice/session` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| Internal Capabilities | `GET /api/v1/internal/capabilities` | **IMPLEMENTED (Backend)** | `src/modules/internal/` |
| Internal Execute | `POST /api/v1/internal/capabilities/{id}/execute` | **IMPLEMENTED (Backend)** | `src/modules/internal/` |
| Internal Voice Transcripts | `POST /api/v1/internal/voice/transcripts` | **IMPLEMENTED (Backend)** | `src/modules/internal/` |
| Study Planner AI | `POST /api/v1/ai/study-plans/generate` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| Journal Reflection | `POST /api/v1/journal/entries/{id}/reflection` | **IMPLEMENTED (Backend)** | `src/modules/wellness/` |
| Offline Sync | `POST /api/v1/sync/push` | **IMPLEMENTED (Backend)** | `src/modules/sync/` |
| Offline Sync | `GET /api/v1/sync/pull` | **IMPLEMENTED (Backend)** | `src/modules/sync/` |

---

## General Conventions

### Base URL
- **Production / Staging Backend (`NetworkModule.kt`):** `https://mindbridgeappbackend.onrender.com/`
- **Local Backend (`src/server.js`):** `http://localhost:5000/` (or configured `PORT`)

### Headers
Authenticated endpoints expect a JWT bearer token in the `Authorization` header:

```http
Content-Type: application/json
Authorization: Bearer <JWT_ACCESS_TOKEN>
```

### Date and Time Formats
- Timestamps: ISO-8601 UTC string (e.g. `2026-12-01T12:34:56Z`)
- Local Dates: `YYYY-MM-DD` (e.g. `2026-12-01`)
- Local Times: `HH:mm` in 24-hour format (e.g. `09:30`, `14:15`)

---

## 1. Authentication Endpoints (`IMPLEMENTED (Backend)`)

### 1.1 User Registration
- **Endpoint:** `POST /api/v1/auth/register`
- **Authentication:** None

**Request**
```json
{
  "fullName": "Alex Smith",
  "email": "alex.smith@university.edu",
  "password": "SecurePassword123!"
}
```

**Response (`201 Created`)**
```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "refreshToken": "4f9d8a...",
  "user": {
    "id": "usr_987654321",
    "fullName": "Alex Smith",
    "email": "alex.smith@university.edu",
    "createdAt": "2026-12-01T12:00:00Z"
  }
}
```

### 1.2 User Login
- **Endpoint:** `POST /api/v1/auth/login`
- **Authentication:** None

**Request**
```json
{
  "email": "alex.smith@university.edu",
  "password": "SecurePassword123!"
}
```

**Response (`200 OK`)**
```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "refreshToken": "4f9d8a...",
  "user": {
    "id": "usr_987654321",
    "fullName": "Alex Smith",
    "email": "alex.smith@university.edu",
    "createdAt": "2026-12-01T12:00:00Z"
  }
}
```

### 1.3 Refresh Access Token
- **Endpoint:** `POST /api/v1/auth/refresh`
- **Authentication:** None

**Request**
```json
{
  "refreshToken": "4f9d8a..."
}
```

**Response (`200 OK`)**
```json
{
  "token": "new-access-token-jwt...",
  "refreshToken": "new-rotated-refresh-token..."
}
```

### 1.4 Logout
- **Endpoint:** `POST /api/v1/auth/logout`
- **Authentication:** None

**Request**
```json
{
  "refreshToken": "4f9d8a..."
}
```

**Response (`200 OK`)**
```json
{
  "success": true,
  "message": "Logged out successfully."
}
```

---

## 2. AI Companion & Voice Endpoints (`IMPLEMENTED (Backend)`)

### 2.1 Send Message (Non-Streaming)
- **Endpoint:** `POST /api/v1/ai/conversations/{conversationId}/messages`
- **Authentication:** Bearer Token

**Request**
```json
{
  "requestId": "1ce6d981-05ef-4457-90a7-7129651c631c",
  "content": "Create a study plan for my upcoming exams.",
  "context": {
    "includeMoodSummary": true,
    "includeAssessmentSummary": true,
    "includeStudySummary": true
  }
}
```

**Response (`200 OK`)**
```json
{
  "conversationId": "conv_123456789",
  "message": {
    "id": "msg_003",
    "conversationId": "conv_123456789",
    "userId": "usr_987654321",
    "role": "assistant",
    "content": "I see you have 3 study tasks planned for today.",
    "createdAt": "2026-12-01T12:32:00Z"
  }
}
```

### 2.2 Send Message (SSE Streaming)
- **Endpoint:** `POST /api/v1/ai/conversations/{conversationId}/messages/stream`
- **Authentication:** Bearer Token
- **Response Content-Type:** `text/event-stream`

**Events Sent:**
- `data: {"type":"delta","content":"partial text..."}`
- `data: {"type":"complete","message":{...}}`

### 2.3 Voice Session Token
- **Endpoint:** `POST /api/v1/voice/session`
- **Authentication:** Bearer Token

**Request**
```json
{
  "mode": "study_planner",
  "locale": "en-IN",
  "currentRoute": "planner"
}
```

**Response (`200 OK`)**
```json
{
  "url": "wss://livekit.example.com",
  "room": "room-123",
  "token": "livekit-jwt-token",
  "sessionId": "voice-session-456",
  "expiresAt": 1700000000
}
```

---

## 3. Internal Capability API (Service-to-Service)

> Used strictly by the Python AI Service. Authenticated via `x-service-api-key` and `x-user-id`. Not exposed to Android directly.

### 3.1 Capabilities Registry
- **Endpoint:** `GET /api/v1/internal/capabilities`
- Headers: `x-service-api-key`, `x-user-id`

### 3.2 Execute Capability
- **Endpoint:** `POST /api/v1/internal/capabilities/{id}/execute`
- Headers: `x-service-api-key`, `x-user-id`
- Body includes `confirmed: true` for write capabilities (`task.create`, `task.reschedule`, `task.complete`, `study_plan.generate_draft`).

### 3.3 Post Voice Transcripts
- **Endpoint:** `POST /api/v1/internal/voice/transcripts`
- Headers: `x-service-api-key`, `x-user-id`

**Request**
```json
{
  "sessionId": "voice-session-456",
  "mode": "study_planner",
  "turns": [
    { "role": "user", "text": "Can we adjust my study tasks for today?" },
    { "role": "assistant", "text": "Sure, I have rescheduled your focus session to 4 PM." }
  ],
  "summary": "User requested session adjustment."
}
```

---

## 4. Offline Sync with Cursor Pagination

### 4.1 Push Changes
- **Endpoint:** `POST /api/v1/sync/push`
- Batched execution via `bulkWrite` per entity model.

### 4.2 Pull Delta
- **Endpoint:** `GET /api/v1/sync/pull?since=<epochMs>&limit=500`

**Response (`200 OK`)**
```json
{
  "serverTimestamp": 1700000000000,
  "nextSince": 1700000000000,
  "hasMore": false,
  "moods": [],
  "journals": [],
  "studyTasks": []
}
```

---

## 5. Standard Error Specification

```json
{
  "status": 400,
  "code": "BAD_REQUEST",
  "message": "Detailed description of error.",
  "timestamp": "2026-12-01T12:00:00Z"
}
```
