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
| Auth | `POST /api/v1/auth/register` | **IMPLEMENTED (Backend)** | `backend/src/modules/auth/` |
| Auth | `POST /api/v1/auth/login` | **IMPLEMENTED (Backend)** | `backend/src/modules/auth/` |
| Auth | `POST /api/v1/auth/reset-password` | **IMPLEMENTED (Backend)** | `backend/src/modules/auth/` |
| AI Chat | `POST /api/v1/ai/conversations` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| AI Chat | `GET /api/v1/ai/conversations` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| AI Chat | `GET /api/v1/ai/conversations/{conversationId}/messages` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| AI Chat | `POST /api/v1/ai/conversations/{conversationId}/messages` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| AI Chat | `DELETE /api/v1/ai/conversations/{conversationId}` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| Study Planner AI | `POST /api/v1/ai/study-plans/generate` | **IMPLEMENTED (Backend)** | `src/modules/ai/` |
| Offline Sync | `POST /api/v1/sync/push` | **IMPLEMENTED (Backend)** | `src/modules/sync/` |
| Offline Sync | `GET /api/v1/sync/pull` | **IMPLEMENTED (Backend)** | `src/modules/sync/` |
| Support Resources | `POST /api/v1/support-resources/nearby` | **IMPLEMENTED (Backend)** | `backend/src/supportResources/SupportResourceController.js` |
| Exam Stress Check-in | `GET / POST /api/v1/mood/check-ins` | **IMPLEMENTED (Backend)** | `backend/src/modules/wellness/` |
| Stress Assessment | `GET / POST /api/v1/assessments` | **IMPLEMENTED (Backend)** | `backend/src/modules/wellness/` |
| Learning Assessment | `GET /api/v1/learning-assessment` | **IMPLEMENTED (Backend)** | `src/modules/learningProfile/` |
| Learning Assessment | `GET /api/v1/learning-assessment/status`; `PUT /api/v1/learning-assessment/draft` | **IMPLEMENTED (Backend)** | `src/modules/learningProfile/` |
| Learning Assessment | `POST /api/v1/learning-assessment/skip` and `/submit` | **IMPLEMENTED (Backend)** | `src/modules/learningProfile/` |
| Learning Profile | `GET / PATCH / DELETE /api/v1/learning-profile` | **IMPLEMENTED (Backend)** | `src/modules/learningProfile/` |
| Learning Profile | `GET /api/v1/learning-profile/history` | **IMPLEMENTED (Backend)** | `src/modules/learningProfile/` |
| Exam Stress Journal | `GET / POST / PATCH / DELETE /api/v1/journal/entries` | **IMPLEMENTED (Backend)** | `backend/src/modules/wellness/` |
| Study Planner Sync | `GET / POST / PATCH / DELETE /api/v1/planner/*` | **IMPLEMENTED (Backend)** | `backend/src/modules/planner/` |

---

## General Conventions

### Base URL
- **Production / Staging Backend (`NetworkModule.kt`):** `https://mindbridgeappbackend.onrender.com/`
- **Local Backend (`backend/src/server.js`):** `http://localhost:3000/` (or configured `PORT`)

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
  "user": {
    "id": "usr_987654321",
    "fullName": "Alex Smith",
    "email": "alex.smith@university.edu",
    "createdAt": "2026-12-01T12:00:00Z"
  }
}
```

- `400 Bad Request`: Invalid input.
- `409 Conflict`: Email is already registered.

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
  "user": {
    "id": "usr_987654321",
    "fullName": "Alex Smith",
    "email": "alex.smith@university.edu",
    "createdAt": "2026-12-01T12:00:00Z"
  }
}
```

- `401 Unauthorized`: Invalid email or password (same response for unknown accounts and incorrect passwords).

### 1.3 Request Password Reset
- **Endpoint:** `POST /api/v1/auth/reset-password`
- **Authentication:** None

**Request**
```json
{
  "email": "alex.smith@university.edu"
}
```

**Response (`200 OK`)**
```json
{
  "message": "If an account exists, password reset instructions will be sent to your email.",
  "success": true
}
```
SMTP must be configured for delivery; delivery failures return `503 Service Unavailable`.

---

## 2. AI Wellness Assistant Endpoints (`IMPLEMENTED (Backend)`)

> All routes require a Bearer token. Message generation requires the server-side `GEMINI_API_KEY` setting.

### 2.1 Create Conversation
- **Endpoint:** `POST /api/v1/ai/conversations`
- **Authentication:** Bearer Token

**Request (`CreateConversationRequest`)**
```json
{
  "title": "Exam Stress Support",
  "type": "WELLNESS"
}
```
`title` is nullable and optional. When omitted, the backend supplies a type-specific default title. `type` is `WELLNESS` or `STUDY_PLANNER`; it defaults to `WELLNESS` when omitted.

**Response (`201 Created` / `ConversationDto`)**
```json
{
  "id": "conv_123456789",
  "userId": "usr_987654321",
  "title": "Exam Stress Support",
  "type": "WELLNESS",
  "createdAt": "2026-12-01T12:30:00Z",
  "updatedAt": "2026-12-01T12:30:00Z"
}
```

### 2.2 List Conversations
- **Endpoint:** `GET /api/v1/ai/conversations`
- **Authentication:** Bearer Token
- Optional query parameter: `type=WELLNESS` or `type=STUDY_PLANNER`.

**Response (`200 OK` / `List<ConversationDto>`)**
```json
[
  {
    "id": "conv_123456789",
    "userId": "usr_987654321",
    "title": "Exam Stress Support",
    "type": "WELLNESS",
    "createdAt": "2026-12-01T12:30:00Z",
    "updatedAt": "2026-12-01T12:35:00Z"
  }
]
```

### 2.3 Get Messages for Conversation
- **Endpoint:** `GET /api/v1/ai/conversations/{conversationId}/messages`
- **Authentication:** Bearer Token

**Response (`200 OK` / `List<ChatMessageDto>`)**
```json
[
  {
    "id": "msg_001",
    "conversationId": "conv_123456789",
    "userId": "usr_987654321",
    "role": "user",
    "content": "I am feeling overwhelmed with exam preparation.",
    "createdAt": "2026-12-01T12:31:00Z"
  },
  {
    "id": "msg_002",
    "conversationId": "conv_123456789",
    "userId": "usr_987654321",
    "role": "assistant",
    "content": "I understand exam pressure can feel heavy. Let's break things down into smaller, manageable steps together.",
    "createdAt": "2026-12-01T12:31:05Z"
  }
]
```

### 2.4 Send Message
- **Endpoint:** `POST /api/v1/ai/conversations/{conversationId}/messages`
- **Authentication:** Bearer Token

**Request (`SendMessageRequest`)**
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
*Note: `context` (`ContextPayloadDto?`) is optional.*
`requestId` is optional and enables safe retries; clients that omit it retain the existing behavior. The backend persists each user message as `PENDING` before generation, then marks it `COMPLETED` or `FAILED`. A repeated completed `requestId` returns its existing assistant message.

**Response (`200 OK` / `SendMessageResponse`)**
```json
{
  "conversationId": "conv_123456789",
  "message": {
    "id": "msg_003",
    "conversationId": "conv_123456789",
    "userId": "usr_987654321",
    "role": "assistant",
    "content": "I see you have 3 study tasks planned for today. Taking a short 10-minute break between sessions can help reduce tension.",
    "createdAt": "2026-12-01T12:32:00Z"
  }
}
```
Conversation type is persisted when the conversation is created and is authoritative for later message generation; message requests do not choose or override it. The Node backend forwards the stored type to the corresponding Python prompt and retrieval pipeline when `AI_SERVICE_ENABLED=true`, or selects a type-specific Gemini instruction when Python is disabled. Assistant messages may include a `sources` array when approved Python RAG material was retrieved. Its items contain `documentId`, `title`, `page`, and `snippet`; it is omitted when no suitable source was retrieved.
*Note for Study Plan in Chat:* Currently, `ChatScreen.kt` also detects assistant `content` that is a JSON string matching `GeneratedStudyPlan` (see Section 3.1) and renders `StudyPlanPreviewCard`.

### 2.5 Delete Conversation
- **Endpoint:** `DELETE /api/v1/ai/conversations/{conversationId}`
- **Authentication:** Bearer Token

**Response (`200 OK` / `Unit`)**
Empty body or `{ "success": true }`.

---

## 3. AI-Assisted Study Planning Endpoints (`IMPLEMENTED (Backend)`)

> Requires a Bearer token and the server-side `GEMINI_API_KEY` setting.

### 3.1 Generate Structured Study Plan
- **Endpoint:** `POST /api/v1/ai/study-plans/generate`
- **Authentication:** Bearer Token

**Request (`GeneratePlanRequest`)**
```json
{
  "studentRequirements": "I have Java on Dec 5 and DBMS on Dec 7. I can study 5 hours daily.",
  "existingSubjects": [
    { "id": "subj_001", "name": "Java Programming" },
    { "id": "subj_002", "name": "Database Management Systems" }
  ],
  "availabilityContext": "5 hours daily",
  "includeJournalContext": false
}
```

`includeJournalContext` is optional and defaults to `false`. The backend combines request details with bounded, authenticated-user task, session, mood, assessment, plan, and subject history. Journal excerpts are excluded unless explicitly opted in. The history window is configured with `STUDY_PLAN_HISTORY_DAYS` (default 30 days; allowed 7–90). Approved educational RAG sources are retrieved from the internal Python service when enabled; otherwise no educational sources are available. Missing personal data is represented as unavailable rather than inferred.

**Response (`200 OK` / `GeneratePlanResponse`)**
```json
{
  "planId": "65a000000000000000000001",
  "title": "Personalized Exam Preparation Plan",
  "summary": "A proposed timetable tailored to your upcoming examinations and available study hours.",
  "status": "DRAFT",
  "sessions": [
    {
      "temporaryId": "sess_001",
      "subjectId": "subj_002",
      "title": "DBMS Concept Revision",
      "description": "Revise normalization and transactions",
      "date": "2026-12-02",
      "startTime": "09:00",
      "endTime": "10:30",
      "durationMinutes": 90,
      "sessionType": "FOCUS",
      "priority": "HIGH"
    },
    {
      "temporaryId": "sess_002",
      "subjectId": "subj_001",
      "title": "Java Practice Questions",
      "description": "Practice Stream API and Multithreading",
      "date": "2026-12-02",
      "startTime": "10:45",
      "endTime": "11:45",
      "durationMinutes": 60,
      "sessionType": "FOCUS",
      "priority": "MEDIUM"
    }
  ]
}
```

**Field Constraints:**
- `status`: `"DRAFT"` | `"ACCEPTED"` | `"ACTIVE"` | `"COMPLETED"` | `"ARCHIVED"` | `"REJECTED"`
- `date`: `YYYY-MM-DD`
- `startTime`, `endTime`: `HH:mm`
- `sessionType`: `"FOCUS"` | `"SHORT_BREAK"` | `"LONG_BREAK"`
- `priority`: `"LOW"` | `"MEDIUM"` | `"HIGH"`

The generated plan is persisted server-side as `DRAFT`; `planId` is its MongoDB identifier. `PATCH /api/v1/planner/study-plans/{planId}` updates this same plan: the Android client sends the edited sessions with `status: "ACCEPTED"` or sends `status: "REJECTED"`. A draft may be accepted or rejected; accepted plans can move to active, completed, or archived, and rejected/completed plans can be archived. Invalid transitions return `409 INVALID_PLAN_TRANSITION`. The acceptance response includes the updated persisted plan; task creation/sync remains on the existing planner/sync flow.

Generation returns `503` when the Gemini provider is unavailable, rate-limited, or misconfigured; `504` when it times out; and `502` when the provider returns an invalid or unusable plan. Error responses include a safe `message` for display.

## Personal Learning Profile

The learning assessment is separate from the existing stress assessment at `/api/v1/assessments`. Its 20 non-clinical, server-defined questions are versioned as `learning-profile-v1`. All routes require a bearer token; queries and writes are scoped to that token's user ID.

| Method and path | Purpose |
|---|---|
| `GET /api/v1/learning-assessment` | Get question definition, version, categories, choices, and estimated duration |
| `GET /api/v1/learning-assessment/status` | Get `NOT_STARTED`, `IN_PROGRESS`, `COMPLETED`, `SKIPPED`, or `NEEDS_UPDATING` and progress |
| `PUT /api/v1/learning-assessment/draft` | Save/merge partial `{ "answers": { "q1": { "selected": "25-45" } } }` |
| `POST /api/v1/learning-assessment/skip` | Record a user's optional skip |
| `POST /api/v1/learning-assessment/submit` | Validate all answers, deterministically generate preferences, and complete the profile |
| `GET /api/v1/learning-profile` | Get the current status, answers, baseline, editable preferences, and version |
| `PATCH /api/v1/learning-profile` | Validate a full corrected answer set and save a new profile snapshot |
| `GET /api/v1/learning-profile/history` | Get this user's versioned profile snapshots |
| `DELETE /api/v1/learning-profile` | Delete this user's current learning profile and snapshots |

`LearningProfile` is unique by `userId`; `LearningProfileSnapshot` has unique `{ userId, profileVersion }` and `{ userId, createdAt }` indexes. A repeated submission with the same completed answers is idempotent. The first completed preferences remain the baseline; later edits/retakes update current preferences and append a snapshot. Answers are preserved and profile preferences are generated by explicit question-to-field mappings, not an LLM.

Completed profiles are included in structured study-plan generation as bounded self-reported preferences. Wellness chat receives them only when the authenticated request explicitly opts into assessment context; raw answers, journal contents, and inferred psychological traits are not sent. Users may skip, resume drafts, edit, or delete their own learning profile. Existing stress-assessment routes and records are unchanged.

### Internal Python RAG service (Node-to-service only)

The Python service is not called directly by Android. Node authenticates users and calls its service-key-protected `POST /ask`, `POST /retrieve`, and `POST /ingest` routes. `/ask` requires `conversationType` (`WELLNESS` or `STUDY_PLANNER`); `/retrieve` returns approved source snippets without generation for structured plan creation. Qdrant retrieval remains scoped to approved global resources and the authenticated user's private tenant. Global resources may be tagged `WELLNESS`, `EDUCATIONAL`, or `GENERAL`; unclassified resources default to `GENERAL`.

---

## 4. Nearby Support Resources (`IMPLEMENTED (Backend)`)

> Implemented in `backend/src/app.js` and `backend/src/supportResources/SupportResourceController.js`.

### 4.1 Discover Nearby Support Resources
- **Endpoint:** `POST /api/v1/support-resources/nearby`
- **Authentication:** None (backend uses server-side `GOOGLE_PLACES_API_KEY`)

**Request**
```json
{
  "latitude": 37.7749,
  "longitude": -122.4194,
  "radiusMeters": 5000,
  "categories": ["counselling", "mental_health", "student_support"]
}
```

**Validation Rules (`validateNearbyRequest`):**
- `latitude`: finite number, `-90` to `90`
- `longitude`: finite number, `-180` to `180`
- `radiusMeters`: integer, `1000` to `20000`
- `categories`: non-empty array; allowed values: `"counselling"`, `"mental_health"`, `"student_support"`

**Response (`200 OK`)**
```json
{
  "success": true,
  "message": "Nearby resources retrieved successfully",
  "data": {
    "resources": []
  }
}
```

**Error Responses:**
- `400 Bad Request`: `{ "success": false, "message": "<validation error>" }`
- `502 Bad Gateway` / `503 Service Unavailable`: `{ "success": false, "message": "The support-resource provider is unavailable. Please try again later." }`

---

## 5. Study Planner & Exam Stress Endpoints (`IMPLEMENTED (Backend)`)

> All endpoints below require a Bearer token and derive ownership from the verified JWT.
>
> ### 5.1 Study Planner Sync
> - `GET / POST / DELETE /api/v1/planner/subjects`
> - `GET / POST /api/v1/planner/study-plans` (accept / reject / archive)
> - `GET / POST / PATCH / DELETE /api/v1/planner/tasks`
> - `GET / POST / PATCH /api/v1/planner/sessions`
>
> ### 5.2 Daily Exam Stress Check-in (`MoodEntity`)
> - `GET / POST /api/v1/mood/check-ins`
> - Fields: `id`, `localDate` (`YYYY-MM-DD`), `mood` (`VERY_HAPPY` | `HAPPY` | `NEUTRAL` | `LOW` | `VERY_LOW`), `intensity` (`1..5` exam stress), `note` (optional reflection + exam worry/confidence/concentration summary).
>
> ### 5.3 Exam Stress Assessment (`AssessmentEntity`)
> - `GET / POST /api/v1/assessments`
> - Fields: `id`, `totalScore`, `resultCategory`, `assessmentVersion`, `completedAt`, `answers[]` (`questionId`, `selectedScore`).
>
> ### 5.4 Exam Stress Journal (`ExamJournalEntryUi`)
> - `GET / POST / PATCH / DELETE /api/v1/journal/entries`
> - Fields: `id`, `date` (`YYYY-MM-DD`), `prompt`, `content`, `mood` (optional `MoodType`).
>
> *Note: Calm Corner (`CalmCornerScreen.kt`: Guided Breathing, 5-4-3-2-1 Grounding, Progressive Muscle Relaxation, Thought Reframing) runs purely client-side and requires no backend API.*

---

## 6. Offline-First Sync Endpoints (`IMPLEMENTED (Backend)`)

> Both endpoints require a Bearer token. Records are scoped to the authenticated user. Sync records are identified by `(userId, entityId)`, older updates are ignored, and deletes are retained as tombstones. Payload timestamps may be ISO-8601 strings or epoch milliseconds. Pull also tracks server sync time so offline writes with older client timestamps are still delivered after the current cursor.

### 6.1 Push Outbox Changes
- **Endpoint:** `POST /api/v1/sync/push`
- Request: `{ "items": [{ "outboxId", "entityType", "entityId", "operation", "payloadJson", "clientUpdatedAt" }] }`
- `entityType`: `MOOD` | `JOURNAL` | `STUDY_TASK`; `operation`: `CREATE` | `UPDATE` | `DELETE`.
- Items are processed independently; response: `{ "syncedIds": [], "failed": [], "serverTimestamp": 1700000000000 }`.

### 6.2 Pull Delta Changes
- **Endpoint:** `GET /api/v1/sync/pull?since=<epochMillis>`
- Returns `serverTimestamp`, `moods`, `journals`, and `studyTasks`, including tombstones updated after `since`.

---

## 7. Standard Error Response Specification

For new endpoints, return appropriate HTTP status codes and adhere to:

```json
{
  "status": 400,
  "code": "BAD_REQUEST",
  "message": "Detailed description of the validation or business logic error.",
  "timestamp": "2026-12-01T12:00:00Z"
}
```

### Standard Status Codes
- `400 Bad Request`: Validation failure or missing required fields.
- `401 Unauthorized`: Missing or expired Bearer token.
- `403 Forbidden`: User does not own the requested resource.
- `404 Not Found`: Resource does not exist.
- `429 Too Many Requests`: Exceeded rate limit.
- `500 Internal Server Error` / `502` / `503`: Server or upstream provider error.

---

## 8. Changelog

- **2026-12-02:** Documented type-specific AI pipelines, bounded/personalized study-plan context, retrieval-only Python RAG use, and persisted plan lifecycle updates.
- **2026-12-02:** Implemented authenticated offline sync and AI companion/study-plan generation routes; documented backend auth behavior.
- **2026-12-02:** Added AI conversation types and optional type filtering to match Android Retrofit requests.

- **2026-12-01 (2):** Updated Base URL to `https://mindbridgeappbackend.onrender.com/`; added Exam Stress Check-in, Stress Assessment, and Exam Stress Journal (`ExamJournalEntryUi`) contracts and noted client-only Calm Corner.
- **2026-12-01:** Unified `API_CONTRACT.md` with implementation status tags (`IMPLEMENTED (Backend)`, `ANDROID CONTRACT`, `LOCAL ONLY / PLANNED`), added `POST /api/v1/support-resources/nearby` from `backend/src/supportResources/`, verified AI/Study Plan DTOs against `AIApiService.kt`, `ChatDtos.kt`, and `StudyPlanDtos.kt`, and added planned planner sync section.
