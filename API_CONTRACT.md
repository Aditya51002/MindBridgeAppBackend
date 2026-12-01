# CalmWeek (MindBridge) — Backend API Specification & Contract

> **Last Updated:** 2026-12-01  
> **Maintenance Rule:** Update this document whenever a new feature, DTO, or endpoint is added so Android and Backend stay aligned.

This document is the single source of truth for REST API endpoints, request/response JSON contracts, validation rules, and current implementation status between the **MindBridge Android app** and the **CalmWeek Node.js/Express backend**.

---

## Status Legend

| Status | Meaning |
| --- | --- |
| **IMPLEMENTED (Backend)** | Route and controller exist under the backend repository's `src/`. |
| **ANDROID CONTRACT** | Defined in Android Retrofit service/DTOs; this does not imply backend implementation or completed end-to-end integration. |
| **ANDROID INTEGRATION PENDING** | Backend endpoint is implemented, but Android authentication is not yet connected to it. |
| **LOCAL ONLY / PLANNED** | Currently implemented only locally (Room / DataStore); backend contract defined for future sync. |

---

## Endpoint Inventory

| Area | Method & Path | Status | Source of Truth |
| --- | --- | --- | --- |
| Auth | `POST /api/v1/auth/register` | IMPLEMENTED (Backend); ANDROID INTEGRATION PENDING | `src/modules/auth/auth.routes.js` |
| Auth | `POST /api/v1/auth/login` | IMPLEMENTED (Backend); ANDROID INTEGRATION PENDING | `src/modules/auth/auth.routes.js` |
| Auth | `POST /api/v1/auth/reset-password` | IMPLEMENTED (Backend); ANDROID INTEGRATION PENDING | `src/modules/auth/auth.routes.js` |
| Auth | `POST /api/v1/auth/reset-password/confirm` | IMPLEMENTED (Backend); ANDROID INTEGRATION PENDING | `src/modules/auth/auth.routes.js` |
| AI Chat | `POST /api/v1/ai/conversations` | ANDROID CONTRACT | `AIApiService.kt` |
| AI Chat | `GET /api/v1/ai/conversations` | ANDROID CONTRACT | `AIApiService.kt` |
| AI Chat | `GET /api/v1/ai/conversations/{conversationId}/messages` | ANDROID CONTRACT | `AIApiService.kt` |
| AI Chat | `POST /api/v1/ai/conversations/{conversationId}/messages` | ANDROID CONTRACT | `AIApiService.kt` |
| AI Chat | `DELETE /api/v1/ai/conversations/{conversationId}` | ANDROID CONTRACT | `AIApiService.kt` |
| Study Planner AI | `POST /api/v1/ai/study-plans/generate` | ANDROID CONTRACT | `AIApiService.kt` |
| Support Resources | `POST /api/v1/support-resources/nearby` | **IMPLEMENTED (Backend)** | `backend/src/supportResources/SupportResourceController.js` |

---

## General Conventions

### Base URL
- **Android `NetworkModule.kt` placeholder:** `https://api.calmweek.example.com/`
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

> Backend routes are implemented. Android integration remains pending; Android authentication is still handled locally.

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
Unknown email addresses receive the same response. SMTP must be configured for reset requests; unavailable delivery returns a standardized `503 Service Unavailable` response.

### 1.4 Confirm Password Reset
- **Endpoint:** `POST /api/v1/auth/reset-password/confirm`
- **Authentication:** None

**Request**
```json
{
  "token": "raw-reset-token",
  "newPassword": "NewSecurePassword123!"
}
```

`newPassword` must be 8–128 characters and contain uppercase, lowercase, and numeric characters, matching registration rules. Reset tokens expire after 30 minutes and can be used once.

**Response (`200 OK`)**
```json
{
  "message": "Password has been reset successfully.",
  "success": true
}
```

Invalid, expired, and previously used tokens return a standardized `400 BAD_REQUEST` response.

---

## 2. AI Wellness Assistant Endpoints (`ANDROID CONTRACT`)

> Defined in `feature/chatbot/data/remote/AIApiService.kt` and `ChatDtos.kt`. Backend implementation is **pending**; Android currently falls back to `MockAIGateway.kt` when requests fail.

### 2.1 Create Conversation
- **Endpoint:** `POST /api/v1/ai/conversations`
- **Authentication:** Bearer Token

**Request (`CreateConversationRequest`)**
```json
{
  "title": "Exam Stress Support"
}
```
*Note: `title` is nullable (`String? = null`).*

**Response (`201 Created` / `ConversationDto`)**
```json
{
  "id": "conv_123456789",
  "userId": "usr_987654321",
  "title": "Exam Stress Support",
  "createdAt": "2026-12-01T12:30:00Z",
  "updatedAt": "2026-12-01T12:30:00Z"
}
```

### 2.2 List Conversations
- **Endpoint:** `GET /api/v1/ai/conversations`
- **Authentication:** Bearer Token

**Response (`200 OK` / `List<ConversationDto>`)**
```json
[
  {
    "id": "conv_123456789",
    "userId": "usr_987654321",
    "title": "Exam Stress Support",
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
  "content": "Create a study plan for my upcoming exams.",
  "context": {
    "includeMoodSummary": true,
    "includeAssessmentSummary": true,
    "includeStudySummary": true
  }
}
```
*Note: `context` (`ContextPayloadDto?`) is optional.*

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
*Note for Study Plan in Chat:* Currently, `ChatScreen.kt` also detects assistant `content` that is a JSON string matching `GeneratedStudyPlan` (see Section 3.1) and renders `StudyPlanPreviewCard`.

### 2.5 Delete Conversation
- **Endpoint:** `DELETE /api/v1/ai/conversations/{conversationId}`
- **Authentication:** Bearer Token

**Response (`200 OK` / `Unit`)**
Empty body or `{ "success": true }`.

---

## 3. AI-Assisted Study Planning Endpoints (`ANDROID CONTRACT`)

> Defined in `feature/chatbot/data/remote/AIApiService.kt` and `StudyPlanDtos.kt`. Backend implementation is **pending**; Android currently falls back to `MockStudyPlanGenerator.kt`.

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
  "availabilityContext": "5 hours daily"
}
```

**Response (`200 OK` / `GeneratePlanResponse`)**
```json
{
  "planId": "plan_987654321",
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

## 5. Planned Study Planner Sync Endpoints (`LOCAL ONLY / PLANNED`)

> Currently stored locally in Room (`subjects`, `study_plans`, `study_tasks`, `study_sessions`). Add these endpoints when backend sync for the Study Planner is prioritized:
> - `GET / POST / DELETE /api/v1/planner/subjects`
> - `GET / POST /api/v1/planner/study-plans` (accept / reject / archive)
> - `GET / POST / PATCH / DELETE /api/v1/planner/tasks`
> - `GET / POST / PATCH /api/v1/planner/sessions`

---

## 6. Standard Error Response Specification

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

## 7. Changelog

- **2026-12-01:** Implemented backend registration, login, reset request, and reset confirmation status; documented reset confirmation contract and separated Android integration status.
- **2026-12-01:** Unified `API_CONTRACT.md` with implementation status tags (`IMPLEMENTED (Backend)`, `ANDROID CONTRACT`, `LOCAL ONLY / PLANNED`), added `POST /api/v1/support-resources/nearby` from `backend/src/supportResources/`, verified AI/Study Plan DTOs against `AIApiService.kt`, `ChatDtos.kt`, and `StudyPlanDtos.kt`, and added planned planner sync section.
