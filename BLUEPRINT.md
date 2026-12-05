# CareerZene — Product Blueprint, Architecture & MVP Roadmap

> Client-presentation ready · Version 1.0 · 24 Nov 2026
> Product: an AI career ecosystem that combines **Kickresume-style individual depth** with **InfyLearn-style institution (B2B) scale**.

---

## Implementation progress (live)

| Item | Status |
|---|---|
| Blueprint / architecture / API map / cleanup plan | ✅ Done — this document |
| Cleanup of orphaned UI + one-off scripts | ✅ Done (35 files/groups removed; 6 recent animation components preserved and lint-fixed) |
| Auth store single source of truth + hydration | ✅ Done (`useAuth.ts`, login/signup/github/profile/onboarding/resume pages, `DashboardLayout`) |
| Wrong endpoint `/resume/list` → `/resumes` | ✅ Done |
| Fabricated dashboard numbers → real computed metrics | ✅ Done |
| Fake landing stats → verifiable product facts | ✅ Done |
| Fake jobs / mock HR contact on signup | ✅ Removed (reusable email template kept) |
| Security: PAT removed from git remote, dev-bypass gated to DEBUG, production SECRET_KEY check, explicit CORS origins | ✅ Done (**you must still revoke the leaked PAT on GitHub**) |
| CI workflow (typecheck + lint + build + compile) | ✅ Added `.github/workflows/ci.yml` |
| Frontend typecheck / lint / production build | ✅ Passing |
| Backend Python compile | ✅ Passing |
| Deployed URL verification | ⏳ Waiting for frontend + backend URLs |
| Phase 1a — section-level scoring API `POST /resumes/{id}/scores` (5 dimensions + issues + optional JD overlap) | ✅ Done — `backend/app/services/resume_scoring.py`, 3 tests passing |
| Phase 1a — score breakdown + "What to fix" panel in Resume Builder sidebar, Recalculate action | ✅ Done |
| Phase 1b — sticky split-screen preview + per-section "Rewrite with AI" (`POST /resumes/{id}/section/ai-rewrite`) | ✅ Done |
| Phase 2 — Redis-backed interview sessions with in-memory fallback, optional industry input, named delivery metrics | ✅ Done |
| Phase 3 — Redis-cached job sync (1h TTL), JD-paste skill analysis for any industry, honest empty state | ✅ Done |
| Phase 3+ — Skill Gap module: universal learning path (every skill gets a real course), resume-synced progress tracking, dark workspace theme, mojibake fix | ✅ Done |
| Phase 3++ — Tracker: five-stage pipeline, follow-up reminders, status timeline, per-application skill gap with priority courses, stable memoised analysis, and a resume snapshot per application so each gap reflects the version actually submitted | ✅ Done |
| Phase 3+++ — Follow-up email reminders: background worker sends due reminders to the candidate, manual “Remind me” / “Email HR” actions, per-application delivery state, HR contact matching, and email logging | ✅ Done |
| Phase 4 — B2B layer: organizations/cohorts/members, branded templates, credential verification, cohort analytics, `/institution` console | ✅ Done |
| Phase 5 — Functional Settings (password, preferences, delete), Billing/usage API + UI (Stripe checkout deferred until keys provided) | ✅ Done |
| All 6 phases implemented | ✅ Done |

### Auth fix (local smoke test, 24 Nov 2026)
- **Root cause of signup failure:** the live Postgres DB predated several model columns. `create_all()` creates missing **tables** but never adds missing **columns** to existing tables → signup 500'd on `users.current_status` (and GitHub OAuth would have failed on the missing `github_*` columns).
- **Fix:** `backend/app/core/schema_sync.py` adds all missing model columns on startup via `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` (nullable, safe for existing rows). Called from `main.py` after `create_all()`. 24 columns were added automatically.
- **Verified locally:** `POST /auth/signup` → 200 + JWT; `POST /auth/login` → 200; `GET /users/me` → 200; both onboarding `PATCH /users/me` and `PATCH /users/me/profile-data` → 200; Google/GitHub login redirects → 307 with correct client IDs and redirect URIs; invalid OAuth codes → 400 (no 500), confirming credentials are loaded.
- **Additional fixes found while testing auth:** `DELETE /users/me` returned 500 because related rows (`email_templates`, etc.) have NOT NULL `user_id` with no ORM cascade — now deletes dependants explicitly first. A hardcoded GitHub client secret in `auth.py` was removed; the value must come from `GITHUB_CLIENT_SECRET` in env (rotate the old secret, it was committed in source).
- **Remaining external prerequisite:** the OAuth redirect URIs must be registered with Google/GitHub for the environment being used (`http://localhost:8000/api/v1/auth/google/callback`, `http://localhost:3000/github-callback` locally). If they are registered only for the deployed Render/Vercel URLs, Google/GitHub will reject local logins with `redirect_uri_mismatch` — register the localhost URLs in both provider consoles.

### Local environment note
The machine's global Python has a mismatched FastAPI/Pydantic pair (import fails with `PYDANTIC_V2`). `requirements.txt` pins the correct compatible pair (`fastapi==0.104.1`, `pydantic==2.5.0`); CI installs these fresh. Use `backend\venv` (or `pip install -r requirements.txt`) locally.
| Alembic migrations / Vercel backend migration | ⏳ Deferred until deployed URLs are confirmed |

### Live deployment verification (24 Nov 2026)

| Item | Finding |
|---|---|
| Frontend | `https://careerzene.vercel.app/` — reachable, renders correctly |
| Backend (discovered from deployed JS bundle, not committed) | `https://hire-flow-1l2t.onrender.com` — `GET /api/v1/health` returns `{"status":"ok","db":"unavailable"}` |
| Cold start | First requests returned **HTTP 503**; after ~30–60 s the same endpoint returned 200. This is the exact cause of "frontend ready but not functioning": pages wait forever on a sleeping dyno. |
| Database | **`db: "unavailable"`** — Postgres is not connected on the deployed backend, so even after wake-up data endpoints cannot return real data. |
| Observed UI symptom | `/dashboard` stuck on "Syncing analytics…"; Career Health stuck on "Loading…" (confirmed in live HTML). |
| Mitigation shipped | `apiFetch()` with 12–15 s timeouts in `src/lib/api.ts`; dashboard now shows a **"Couldn't load your dashboard → Retry"** state; Career Health shows **"Unavailable"** instead of an endless spinner. |
| Real fix (requires your cloud access) | Move FastAPI off Render free tier (Vercel serverless or a always-on host) **and restore/verify `POSTGRES_URL`** on that host. See §3.2. |

---

## 0. How to read this document

| Section | Purpose |
|---|---|
| 1. Vision & market pattern | What we are building and what we learned from Kickresume / InfyLearn |
| 2. Current-state audit | What actually exists in the repo today, and what is broken |
| 3. Target architecture | System design, stack, deployment, data model |
| 4. Module catalog | Every tab → purpose, UI, APIs, dependencies, gaps |
| 5. API inventory & gap analysis | Existing endpoints vs. what each module still needs |
| 6. MVP execution plan | Phase 0 → Phase 1 (first module, specified in detail) |
| 7. Cleanup plan | Files to remove / keep to make the codebase lightweight |
| 8. Security, compliance & risks | Including items that need action immediately |
| 9. Client talking points | One-slide summary for presentations |

---

## 1. Vision & market pattern

### 1.1 The product in one sentence
CareerZene is a unified career-readiness SaaS where **individuals** build, score and tailor resumes, practice interviews, find jobs and track applications — and **institutions (colleges / hiring teams)** can deliver the same stack to students at scale with branded templates, cohort analytics and verified credentials.

### 1.2 What the reference platforms taught us

**Kickresume (B2C pattern)** — the individual journey is a funnel:
```
Resume Builder → ATS/Match Checker → JD Tailoring → AI Writer/Rewriter
→ Cover Letter → Personal Website → Career Map → Job Board → Application Tracker
```
Key product insights:
- **Split-screen live preview** is the single biggest trust-builder (user edits on the left, sees the PDF on the right).
- Scoring is framed as **~20 weighted checks** across *design / structure / content*, with a per-issue fix list — not a black box.
- **Credits** gate AI features; free tier is real but limited.
- Honest framing matters: we should call our score **"JD Match Score"**, not claim a real ATS auto-rejects candidates.

**InfyLearn (B2B pattern)** — the institutional journey is a suite:
```
Infy LMS → Infy Assess → Infy Interview → Infy Resume → Infy Recruit
```
Key product insights:
- **One shared student profile** feeds every module (resume, interview, job matching) — no re-entry.
- **Section-level scoring** (Expertise, Education, Structure, ATS Compliance, Overall Impact) with actionable suggestions.
- **Role-based customization** (STAR framework, role/industry/experience level).
- **Verified credentials** → trust badge for recruiters.
- **Institute-branded templates** and **cohort-level analytics** are what institutions actually pay for.

### 1.3 Our synthesis (the differentiator)
> A single shared **Career Profile** is the source of truth. Every module reads from it and writes learning/evidence back to it. The individual gets Kickresume-grade tooling; the institution gets an admin view of the same data with branding, cohorts and placement analytics.

---

## 2. Current-state audit

### 2.1 What is genuinely working end-to-end
- Signup / login / onboarding / profile editing
- GitHub OAuth + repo sync (portfolio enrichment)
- Resume upload → parse → edit → AI enrich → tailor → PDF/DOCX export
- Job aggregation (Adzuna, RemoteOK, Arbeitnow, Remotive) + search
- Application tracking kanban (Wishlist → Applied → Interviewing → Offers)
- Voice mock interviews with delivery metrics (WPM, fillers, depth) + history
- HR contact CRUD + AI outreach drafts
- Cover letter generation + PDF
- Skill-gap analysis for seeded/synced jobs
- Chrome extension LinkedIn capture (localhost only)

### 2.2 Critical gaps (why it looks "ready but not functioning")
| # | Issue | Impact | Fix in |
|---|---|---|---|
| 1 | **Auth state desync** — login/signup write `localStorage` directly, never update the zustand store; only OAuth callback does | Protected pages silently skip data fetching after client-side navigation until hard refresh | Phase 0 |
| 2 | **Nonexistent endpoint** `/resume/list` in `DashboardLayout.tsx` (real route is `GET /resumes`) | "Career Health" never counts resumes | Phase 0 |
| 3 | **No committed production API URL** — every page falls back to `http://localhost:8000`; `.vercel.json` / `render.yaml` absent | Deployed frontend cannot reach backend reliably | Phase 0 |
| 4 | **Cold-start workaround instead of fix** — "Waking up server…" banner + 14-min keepalive ping | 30–60s hangs look like broken pages | Phase 0 |
| 5 | **Fabricated data** — dashboard metrics (78%, 1200+, 10K+), demo skill-gap page, seed jobs/contacts on signup | Erodes trust; looks like a mock, not a product | Phase 0 |
| 6 | **Skill-gap demo never renders its demo data** — `<SkillGapAnalysis />` gets no props | Demo page shows "No data available" | Phase 1/3 |
| 7 | **Settings & Billing are static** — no handlers, no payment | Two dead nav links | Phase 5 / defer |
| 8 | **In-memory interview sessions** — lost on restart / across workers | Flaky interviews in production | Phase 2 |
| 9 | **Three brands coexist** — HireFlow (README), CareerZene (UI/API), ExtractResume AI (configs/extension) | Confusing to clients and users | Phase 0 |
| 10 | **No migrations, no tests, no CI** — `create_all()` at import, empty `tests/` and `.github/workflows/` | Fragile schema changes | Phase 0 |

### 2.3 Notable technical debt
- `@types/react@19` with React `^18.2` — type mismatch risk.
- `slowapi`, Redis, Celery declared in `requirements.txt` but **not wired up**.
- `linkedin_service.py`, avatar upload (501), follow-up email, per-application skill-gap are stubs.
- Email is demo-mode unless `SMTP_PASSWORD` is set.
- AI is a 4-tier free chain (Gemini → Groq → OpenRouter → rules) — clever, but model strings need refreshing.

---

## 3. Target architecture

### 3.1 System diagram

```mermaid
flowchart TB
    subgraph Clients
        WEB[Next.js 14 Web App<br/>Vercel]
        EXT[Chrome Extension<br/>LinkedIn capture]
    end

    subgraph Edge
        CDN[Vercel Edge / CDN]
    end

    subgraph API["Backend — FastAPI (single deploy target)"]
        AUTH[Auth & Users]
        RESUME[Resume Engine]
        JOBS[Job Aggregator]
        INTERVIEW[Interview Engine]
        ATS[JD Match / Analysis]
        OUTREACH[HR Outreach]
        BILLING[Credits & Billing]
    end

    subgraph Intelligence
        LLM[LLM Gateway<br/>Gemini → Groq → OpenRouter → rules]
        PARSER[Doc Parser<br/>PDF/DOCX → text → JSON]
        PDF[PDF Renderer<br/>ReportLab]
    end

    subgraph Data
        PG[(Neon Postgres<br/>users, resumes, jobs, applications, reports, orgs)]
        MONGO[(MongoDB Atlas<br/>raw parsed docs / caches)]
        REDIS[(Upstash Redis<br/>job cache, rate limits, sessions)]
        S3[(R2 / S3<br/>uploaded files)]
    end

    subgraph ThirdParty
        ADZUNA[Adzuna / RemoteOK / Arbeitnow / Remotive]
        GH[GitHub OAuth API]
        GOOG[Google OAuth]
        STRIPE[Stripe]
        SMTP[SMTP]
    end

    WEB --> CDN --> API
    EXT --> API
    API --> LLM & PARSER & PDF
    API --> PG & MONGO & REDIS & S3
    AUTH --> GH & GOOG
    JOBS --> ADZUNA
    BILLING --> STRIPE
    OUTREACH --> SMTP
```

### 3.2 Recommended stack (keep what works, change only what's broken)

| Layer | Current | Recommended | Why |
|---|---|---|---|
| Frontend | Next.js 14 App Router + Tailwind + Framer Motion | **Keep** | UI is built; don't rewrite |
| Backend | FastAPI (Render, cold starts) | **Keep FastAPI, move to Vercel serverless** | Removes 30–60s wake-up, one deploy target |
| Relational DB | Postgres (local/Render) | **Neon Postgres** + Alembic migrations | Autosuspend ~1s wake; safe schema changes |
| Document store | MongoDB | **Keep Atlas M0** for raw parsed docs | Already wired via Motor |
| Cache | Redis (unused) | **Wire up Upstash Redis** | Fixes Adzuna rate-limit hangs; store sessions |
| Files | local `file_path` | **Cloudflare R2** | Serverless has no persistent disk |
| AI | Gemini/Groq/OpenRouter fallback chain | **Keep** (refresh model strings, add token bucket) | Already free-tier resilient |
| Jobs | 4 aggregators | **Keep + Redis cache** | Clean ToS, no scraping risk |
| Payments | none | **Stripe** (only when Billing module is built) | Defer until Phase 5 |

### 3.3 Shared data model (the "one profile" idea)

```mermaid
erDiagram
    USERS ||--o{ RESUMES : owns
    USERS ||--o{ JOB_APPLICATIONS : applies
    USERS ||--o{ INTERVIEW_REPORTS : completes
    USERS ||--o{ HR_CONTACTS : manages
    USERS }o--o| ORGANIZATION : belongs_to
    ORGANIZATION ||--o{ COHORTS : has
    COHORTS ||--o{ USERS : contains
    RESUMES ||--o{ RESUME_VERSIONS : versions
    JOB_LISTINGS ||--o{ JOB_APPLICATIONS : receives
    JOB_APPLICATIONS ||--o{ SKILL_GAPS : has
    USERS ||--o{ CREDIT_LEDGER : consumes
```

Existing tables: `users`, `resumes`, `job_listings`, `job_applications`, `interview_session_reports`, `hr_contacts`, `email_templates`, `email_logs`.
**New tables needed for B2B/MVP:** `organizations`, `cohorts`, `organization_members`, `resume_versions`, `skill_profiles`, `credit_ledger`, `verifications` (badge), `templates` (with org branding).

> Note: today `resumes` stores sections as **String JSON columns** and has `version_number` / `is_current` but no separate versions table — good enough for MVP, normalize later.

---

## 4. Module catalog

Legend: ✅ working · ⚠️ partial/broken · ❌ not built · 🔌 needs new API/service

### 4.1 Core Ecosystem (sidebar group 1)

| Module | Route | Status | UI tabs / sections | APIs used | Gaps / next |
|---|---|---|---|---|---|
| **Dashboard** | `/dashboard` | ⚠️ | ATS gauge, Active Applications, Interview Readiness, Recent Activity, Profile Completeness | `GET /users/me`, `GET /resumes`, `GET /applications`, `GET /interviews/past-sessions` | Fix `/resume/list` bug; replace fake 78% with computed value |
| **Resume Builder** | `/resume` | ✅ core | **Resume Preview** (inline editor: Summary/Skills/Experience/Projects/Education; 5 templates; PDF/DOCX export; JD Tailor modal) · **Upload & Create** (LinkedIn import, file upload, AI generate, saved resumes) | `POST /resumes/upload`, `GET/POST /resumes`, `PUT/GET/DELETE /resumes/{id}`, `GET /resumes/templates`, `POST /resumes/synthesize-ai`, `POST /resumes/rewrite-bullet`, `POST /resumes/{id}/tailor`, `GET /resumes/{id}/ats-analysis`, `GET /resumes/{id}/export/{format}`, `POST /resumes/parse-linkedin-text`, `POST /resumes/auto-fill-profile` | **First module to harden.** Split-screen live preview, per-section AI scores, JD Match Score rename, template gallery |
| **Mock Interview** | `/interviews` | ✅ | Role picker (13 roles), pre-session panel, live session (waveform, transcript, mic, 3 metrics), end report | `GET /interviews/available-roles`, `POST /start-session`, `POST /sessions/{id}/respond`, `GET /sessions/{id}/current-question`, `POST /submit-answer`, `POST /end-interview`, `POST /analyze-delivery`, `GET /past-sessions` | Move sessions to Redis; dynamic question generation by role+industry; name the metrics |
| **Job Board** | `/jobs` | ✅ | Light board with Discover/Saved tabs, keyword + location + remote filter, source filter, deterministic resume match scores, job detail drawer with matched/missing skills, bookmark, apply-and-track, and deep links into Resume Tailor and Cover Letter | `POST /jobs/sync-live`, `GET /jobs/search`, `GET /jobs/{id}`, `GET /jobs/saved`, `POST/DELETE /jobs/{id}/save`, `POST /applications/apply`, `GET /jobs/recommendations` | Salary data where sources provide it; saved-search alerts |
| **Cover Letter** | `/cover-letter` | ✅ | Resume-aware AI generation from real experience/projects, tone + template presets, live paper preview, copy, pixel-matched PDF, saved letters list, deep-link prefill from Job Board | `POST /cover-letter/generate`, `POST /cover-letter/save`, `GET /cover-letter/list`, `DELETE /cover-letter/{id}`, `POST /cover-letter/download` | Extra visual templates; DOCX export |
| **Tracker** | `/tracker` | ✅ | Five-stage pipeline (Wishlist → Applied → Interviewing → Offer → Closed), real summary metrics (tracked/active/interviews/offers/response rate), overdue follow-up banner, detail modal with stage, interview + follow-up scheduling, notes, status timeline, a per-role skill gap with priority courses based on the resume snapshot captured at apply time, and real follow-up emails (automatic due reminders plus manual “Remind me” / “Email HR”) | `POST /applications/apply`, `GET /applications`, `PATCH /applications/{id}/status`, `POST /applications/{id}/follow-up`, `GET /jobs/skill-gap/{job_id}?application_id=`, `DELETE /applications/{id}` | Bulk actions |

### 4.2 Optimization (sidebar group 2)

| Module | Route | Status | APIs used | Gaps |
|---|---|---|---|---|
| **Skill Gap** | `/skill-gap` | ⚠️ | `GET /jobs/recommendations`, `GET /jobs/skill-gap/{job_id}`, `POST /jobs/analyze-resume-vs-job`, `GET /jobs/improvement-resources/{job_id}`, `GET /jobs/skill-analysis` | Fix demo props; replace tech-only taxonomy with **JD-driven skill extraction** (industry-agnostic) |
| **HR Discovery** | `/hr-contacts` | ✅ | Full CRUD + `POST /{id}/outreach-draft`, templates, email logs | Email is demo-mode; no style-learning from past drafts yet |

### 4.3 Supporting pages

| Module | Route | Status | Notes |
|---|---|---|---|
| Profile | `/profile` | ⚠️ | Core/Education/Skills/Experience tabs, GitHub import. Fix "+ Add Skill", avatar upload (501), `current_status` not saved |
| Settings | `/settings` | ❌ | Static cards only — needs real settings API |
| Billing | `/billing` | ❌ | Static pricing — needs Stripe + credit ledger |
| Onboarding | `/auth/onboarding` | ✅ | 3 steps (career path → roles → experience); PATCHes `/users/me` |
| Chrome extension | — | ⚠️ | LinkedIn capture → localhost backend only; needs production URL + auth |

### 4.4 Future B2B modules (institution layer — not built)

| Module | What it needs |
|---|---|
| Institution Admin | `organizations`, `cohorts`, seat management, role-based access (TPO / faculty / student) |
| Branded Templates | `templates` table with org logo/colors; per-org template library |
| Verified Credentials | `verifications` + document upload + reviewer workflow → trust badge |
| Cohort Analytics | Aggregated placement/readiness metrics; completion-to-offer tracking |
| Bulk Operations | Bulk student import, bulk resume review, campus-drive workflow |

---

## 5. API inventory & gap analysis

### 5.1 Existing endpoint surface (~90 routes, all under `/api/v1`)
`auth` (12) · `users` (6) · `resumes` (16) · `jobs` (12) · `applications` (7) · `interviews` (9) · `hr-contacts` (11) · `github` (7) · `ats` (1) · `cover-letter` (2) · health (3).

### 5.2 Missing / needed APIs by priority

| Priority | API | Needed for | Notes |
|---|---|---|---|
| **P0** | `GET /api/v1/resumes` wired correctly | Dashboard, saved resumes | Frontend currently calls wrong `/resume/list` |
| **P0** | `GET /api/v1/me/computed-metrics` | Dashboard | Returns real application counts, match avg, readiness — replaces fabricated numbers |
| **P0** | `POST /api/v1/auth/refresh` usage in client | All protected pages | Token refresh currently unused → sessions die |
| **P0** | `GET /api/v1/health` deployed + committed URL | Whole app | Fix cold-start symptom at the infra layer |
| **P1** | `POST /api/v1/resumes/{id}/scores` | Resume Builder | ✅ **Implemented** — per-section scores (Expertise/Education/Structure/JD Compliance/Overall) + explainable issues + optional JD overlap |
| **P1** | `POST /api/v1/resumes/{id}/section/ai-rewrite` | Resume Builder | Section-level AI rewrite, not just bullet |
| **P1** | `GET /api/v1/templates` (enriched) | Resume Builder | Template metadata + preview image + ATS-safe flag |
| **P1** | `POST /api/v1/jobs/search` with Redis cache | Job Board | Cache key `jobs:{q}:{loc}`, TTL 1h |
| **P1** | `POST /api/v1/interviews/sessions` in Redis | Mock Interview | Replace in-memory dict |
| **P1** | `POST /api/v1/interviews/generate-questions` | Mock Interview | LLM-generated questions by role + industry |
| **P1** | `POST /api/v1/skills/extract-from-jd` | Skill Gap | JD-driven taxonomy, industry-agnostic |
| **P2** | `POST /api/v1/credits/consume` + `GET /credits/balance` | AI features, Billing | Usage metering |
| **P2** | `POST /api/v1/verifications` | B2B trust badge | Document + reviewer workflow |
| **P2** | `GET/POST /api/v1/orgs/{id}/cohorts` | Institution layer | B2B |
| **P2** | `POST /api/v1/billing/checkout` + webhook | Billing | Stripe |
| **P2** | `POST /api/v1/files/upload` (R2) | Uploads | Serverless-safe file storage |
| **P3** | `GET /api/v1/analytics/events` | Product analytics | Know which modules are used |

### 5.3 API design conventions to adopt
- All list endpoints: `?page`, `?limit`, `?sort`, return `{ items, total, page }`.
- All AI endpoints: return `{ result, model, credits_charged }` and support `Idempotency-Key`.
- All errors: `{ detail, code, suggestions }` with proper HTTP status.
- Auth: bearer JWT from `localStorage.token`; refresh before expiry; **single source of truth in zustand**.

---

## 6. MVP execution plan

### Phase 0 — Stabilize (do this first; ~3–5 days)
**Goal:** every nav link loads something real within 2–3 seconds; no fabricated content; one consistent brand.

1. **Fix auth desync** — make login/signup/github-callback call `setToken`/`setUser` from `useAuth`; add `api.ts` interceptor with refresh.
2. **Fix `/resume/list` → `/resumes`** in `DashboardLayout.tsx`.
3. **Commit production config** — `vercel.json` + `NEXT_PUBLIC_API_URL` for production; remove "Waking up server" banner once backend is serverless; keep `/health` check as a status indicator only.
4. **Remove fake data** — landing stats, 78%, demo seed on signup; show honest empty states.
5. **Unify branding** to **CareerZene** everywhere (UI, README, extension, env templates).
6. **Add Alembic** migrations + a minimal CI workflow (typecheck + lint + pytest smoke).
7. **Security:** revoke the leaked GitHub PAT; rotate `SECRET_KEY`; remove dev bypass tokens in production.

**Exit criteria:** fresh signup → every page renders real or honest-empty data, no console errors, no fake numbers.

### Phase 1 — First module to build: Resume Builder (~1–2 weeks)
This is the core value and the closest analogue to Kickresume / Infy Resume. It already has the richest backend, so we harden and complete it rather than start from scratch.

**Screen-by-screen spec:**
1. **Entry / Choose path** — Upload existing resume · LinkedIn import · Generate with AI · Start blank. (All flows already exist — wire them cleanly.)
2. **Split-screen editor** — left: structured form (Summary / Experience / Education / Skills / Projects / Certifications); right: live template preview. Copy Kickresume's pattern.
3. **Template gallery** — 5 templates (Professional, Modern, Creative, Minimal, Executive) with ATS-safe badges; selecting updates preview instantly.
4. **Per-section AI actions** — "Rewrite with AI", "Generate bullets", "Generate summary" on each section (reuse `/resumes/rewrite-bullet`, `/resumes/generate-content`).
5. **JD Tailor panel** — paste JD → `POST /resumes/{id}/tailor` → before/after **JD Match Score**, missing keywords, rewritten summary/bullets, accept/reject per change.
6. **Scoring sidebar** — 5 score dimensions (Expertise, Education, Structure, JD Compliance, Overall) + issue list with "Fix with AI" (new `POST /resumes/{id}/scores`).
7. **Export** — PDF (ReportLab) + DOCX; ATS-safe by construction.

**API work in Phase 1:** items P1 in §5.2 (`/scores`, section AI-rewrite, enriched `/templates`) + fix P0 items from Phase 0.

**Exit criteria:** a non-technical user can sign up, pick a field, build or upload a resume, paste a JD, get a labeled JD Match Score, accept AI suggestions, and export an ATS-safe PDF — without ever being prompted for GitHub.

### Phase 2 — Mock Interview hardening
Redis sessions · role+industry LLM question generation · named delivery metrics (Content Relevance / Clarity / Pacing) · persistence across workers.

### Phase 3 — Job Board + Skill Gap
Redis job cache · JD-driven skill extraction · fix demo page · dedupe listings.

### Phase 4 — B2B institution layer (the InfyLearn differentiator)
Org/cohort model · branded templates · verified credentials badge · cohort analytics dashboard · bulk student import.

### Phase 5 — Monetization & polish
Stripe credits/billing · settings page · guided first-run tour · product analytics · first paid tier decision.

### Recommended build order (one tab at a time)
```
Phase 0 (stabilize) → Resume Builder → Mock Interview → Job Board
→ Skill Gap → Cover Letter → Tracker → HR Discovery → B2B layer → Billing
```

---

## 7. Cleanup plan (lighter codebase)

### 7.1 Safe to remove now (orphaned / generated / zero references)
| Path | Reason |
|---|---|
| `frontend/src/components/ResumeBuilder/*` (4 files) | Unused — live page reimplements it inline |
| `frontend/src/components/ATS/*` (3 files) | Unused — inline ATS UI is used instead |
| `frontend/src/components/Interview/*` (2 files, ~900 lines) | Unused — inline interview page replaced them |
| `frontend/src/components/Navigation.tsx` | Stub returning `null` |
| `frontend/src/lib/api.ts`, `src/lib/utils.ts` | Never imported (but consider **keeping api.ts and wiring it** in Phase 0 — recommended) |
| `frontend/src/components/{TextEffect,AnimatedGroup,CurvedDomeGallery,FeatureMarquee,HaikeiBackground,SplashCursor}.tsx` | Pure decorative orphans; keep only `SpotlightCard` / `AdvancedAnimations` / `InteractiveElements` if used by landing |
| `frontend/app/skills/page.tsx`, `frontend/app/skill-gap-demo/page.tsx` | Near-duplicate + broken demo; fold demo data into real Skill Gap page |
| `backend/scratch/*`, `backend/test_*.py` (7 ad-hoc scripts) | One-off debug scripts; replace with real `tests/` |
| `scratch/*` (14 SVG/debug scripts) | One-off scripts |
| `scripts/debug/*` (10 scripts) | Keep only `init.sql`, `seed/*` |
| `data/`, `data-pipeline/` | Empty directories |
| `.next/`, `frontend/tsconfig.tsbuildinfo`, `backend/venv/`, `__pycache__/`, `.pytest_cache/` | Generated artifacts (ensure gitignored) |

### 7.2 Keep but consolidate
- `docs/archive/*` (~28 stale progress docs) → move to `docs/archive/` (already there) but **remove from client-facing view**; write this `BLUEPRINT.md` as the single source of truth.
- `docs/project-docs/NEXT_STEPS.md` → delete; it says "frontend doesn't exist" and is now wrong.
- `HireFlow_Revised_Plan_v2.md` → merge its good decisions into this blueprint, then archive.

### 7.3 Do NOT remove
- All working API routers and services (`backend/app/**`).
- `chrome-extension/` (keep, but point at production URL).
- 5 resume templates and `TemplateRenderer`.
- Existing auth/OAuth code (fix, don't replace).

> **Action needed:** confirm before I delete anything. I recommend starting with §7.1 orphaned UI components and one-off scripts — zero behavioral risk.

---

## 8. Security, compliance & risks

| Item | Severity | Action |
|---|---|---|
| **GitHub PAT committed in `.git/config` remote URL** (`ghp_...`) | 🔴 Critical | Revoke the token on GitHub *now*, replace remote with HTTPS without token or use SSH |
| Default `SECRET_KEY="your-secret-key-change-in-production"` | 🔴 Critical | Set a strong secret in production env |
| Dev bypass tokens (`dummy-dev-token`, `registered-dummy`) resolve to user 1 | 🔴 Critical | Disable in production (`if ENV == "production"`) |
| CORS `allow_origins=["*"]` with credentials | 🟠 High | Restrict to deployed frontend origin |
| JWT in `localStorage` | 🟠 High | Acceptable for MVP; plan HttpOnly cookie later |
| Fully local DB URLs in `.env` | 🟠 High | Move to env-managed secrets (Vercel/Neon) |
| No rate limiting wired (`slowapi` unused) | 🟡 Medium | Wire token bucket around AI + auth endpoints |
| No migrations / backup | 🟡 Medium | Add Alembic; scheduled Neon backups |
| Email demo mode | 🟡 Medium | Configure SMTP before B2B launch |
| GDPR / data residency claims | 🟡 Medium | Need privacy policy, delete-account flow, DPA for institutions |

---

## 9. Client talking points (one-slide version)

> **CareerZene** is a unified AI career platform.
> - **For individuals:** build an ATS-safe resume with live preview, get an honest JD Match Score, tailor it to any job, practice interviews with real delivery feedback, find jobs, and track every application — all from one profile.
> - **For institutions:** the same engine, multi-tenant — branded templates, verified student credentials, cohort readiness analytics, and placement tracking from course to offer.
> - **Why now:** the full feature surface is already built; we are stabilizing the deployment, then shipping the Resume Builder as the first hardened module, followed by interviews, jobs and the B2B layer.
> - **Architecture:** Next.js + FastAPI on Vercel, Postgres + Mongo + Redis, a resilient free-tier LLM gateway, and clean ToS job data — built to scale from one user to a campus.

---

## Appendix A — Brand decision
Recommended canonical brand: **CareerZene**. Rename repo/docs/env templates from HireFlow / ExtractResume AI to CareerZene in Phase 0.

## Appendix B — Deployed URLs
- **Frontend:** `https://careerzene.vercel.app/`
- **Backend:** `https://hire-flow-1l2t.onrender.com` (discovered from the deployed JS bundle; should be committed as `NEXT_PUBLIC_API_URL` in Vercel project settings)

Neither URL is committed in the repository — the deployed build has the Render URL baked in at build time. Set `NEXT_PUBLIC_API_URL=https://hire-flow-1l2t.onrender.com` in Vercel so local and production builds agree.
