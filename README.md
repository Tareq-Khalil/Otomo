# Otomo (お供) · v5.1.1

A local-first academic companion, timetable, exam hall locator, offline task manager, and focus timer designed for E-JUST (Egypt-Japan University of Science and Technology) students.

FoE, BAS Level 1, and CSIT Level 1 timetables are supported. The BAS runtime schedule follows the Fall 2026 workbook: Sections 1–3 are the BIO track, Sections 4–5 are the CHM/MAS/PHY/SPS track, and Sections 4–5 share the same schedule except for Monday's Math/CS split. BAS group choices map to G1 (Sections 1–2), G2 (Section 3), and G3 (Sections 4–5). Its mapping is in `src/lib/basSchedule.ts`; `public/data-bas-l1.json` is preserved as-is. Otomo-chan tries hosted AI when the app owner configures it; if it is unavailable, her built-in study and app-help fallback works without downloading a model or using the device's GPU. See [the online AI deployment guide](./docs/OTOMO_AI_ECOSYSTEM.md) for the one-time optional Cloudflare Workers AI setup and its free-tier limits.

Built with **React 19**, **Vite 6**, **TypeScript**, **Tailwind CSS v4**, **Motion**, and **Vite PWA (Workbox)** with a Japanese anime aesthetic. Supports English, 日本語, and Rōmaji.

```bash
npm install && npm run dev
npm run build
```

Deployed on Vercel. Set `VITE_SITE_URL` to match your production domain. Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to enable cloud synchronization.

---

## What's New in v5.1.1

- Added the BAS Level 1 timetable and faculty-specific group/section choices.
- Added the CSIT Level 1 timetable for Groups 1 and 2 (Sections 1–5).
- Cached BAS and CSIT timetable data for offline access.

## What's New in Update 4 (v4.0.0)

- Improved search-engine metadata, canonical URLs, social previews, `robots.txt`, and `sitemap.xml`.
- More frequent PWA update checks and an in-app update-and-reload banner.
- Otomo-chan replies in text only. Students can still use microphone input to send voice questions.
- Admin-only Developer Studio publishing and feedback tools, with private feedback attachments.

## Major Update 3 (v3.0.0)

### 1. FoE Level 1 Midterm Examination Schedule & Room Locator
- **Official Exam Schedule**: Full integration of the FoE Grade 1 midterm schedule:
  - Sun 08/11/2026: **MTH-111** Mathematics (1) (09:00 – 10:15)
  - Mon 09/11/2026: **PHY-111** Physics (1) (09:00 – 10:15)
  - Tue 10/11/2026: **MTR-111** Mechanics (Statics + Dynamics) (09:00 – 10:15)
  - Wed 11/11/2026: **CHM-111** Chemistry (1) (09:00 – 10:15)
  - Thu 12/11/2026: **IME-111** Engineering Drawings (09:00 – 10:15)
- **Personalized Exam Hall Allocation**: The application dynamically determines the student's exact exam room in **Building 18** (e.g. `G:08`, `G:09`, `F1:01`, `F1:05`, `F1:10`, `F1:19`, `F1:14`, `G:13`) based on their numeric student ID code range.
- **Midterm Week Adaptation**: During exam week, regular lectures and labs are automatically suppressed, displaying only the relevant midterm exam and personal study events.
- **Cached Offline**: Exam distributions are stored in `public/exams-foe-l1.json` with Workbox `NetworkFirst` runtime caching for reliable offline availability.

### 2. Hybrid Account System & Local Guest Mode
- **Guest-First (No Mandatory Sign-up)**: Users can use 100% of the app's features (academic timetable, exam hall lookup, tasks, personal events, focus timer) offline without ever creating an account.
- **Optional Cloud Accounts**: Users can register an account at any time for cross-device cloud synchronization and backup.
- **Complete Profile Schema**: Supports full academic profile info (`name`, `username`, `email`, `faculty`, `level`, `group_no`, `section_no`, `code`).
- **Seamless Guest-to-Account Conversion**: Local tasks and events created in guest mode are safely transferred to the registered account upon sign-in (`claimLocal` and `claimLocalEvents`) without data loss or duplication.
- **Compatibility for Existing Users**: Existing accounts are preserved. Users can update their name, student code, and academic data at any time via the new "Change My Data" button on their Student Pass.

### 3. Personal Events in IndexedDB with Cloud Sync
- Personal events moved from `localStorage` to **IndexedDB** (`src/lib/events.ts`).
- Automatic backward-compatible migration of legacy `s.mine` events on first startup.
- Multi-device synchronization with optimistic concurrency versioning, outbox retry queues, and soft-deletes (`supabase/migrations/0004_events.sql`).

### 4. Scalable Multi-Faculty Architecture
- Scalable configuration in `src/lib/faculties.ts` designed to support future faculties (FoS, CS, etc.) and upper academic levels without restructuring the application.
- Friendly, animated "Coming Soon" notifications for upcoming faculties and levels.

### 5. Japanese Anime Aesthetics & Animations
- **Welcoming Onboarding Wizard**: 5-step animated wizard featuring role selection, available E-JUST faculty and level choices, academic profile setup, and optional account sync.
- **Daily Japanese Practice**: A rotating phrase, pronunciation guide, quick meaning check, example sentence, and locally saved practice streak.
- **Text-Only AI Companion**: Otomo-chan replies in text; students can still ask questions using microphone speech recognition where supported.
- **Interactive Anime Mascot Companion**: Chibi Otomo-chan widget on Home with contextual advice (exam day reminders, task counters) and reactive manga sound-effect stickers on tap (`*ファイト！*`, `*キラキラ*`, `*よしっ！*`).
- **Anime Study Mascot**: Otomo-chan joins the Focus timer wearing a "必勝" (Certain Victory) headband during study sessions, and sips green tea during breaks.
- **Anime Student Pass**: Digital Japanese student ID card on the You page with official red Hanko stamp (`認`), barcode, and an instant "Change My Data" button.
- **Enhanced Transitions**: Spring-based scaling page transitions, subtle floating animations, and Canvas-rendered falling cherry blossoms (`Sakura.tsx`).

---

## Database Migrations (Supabase)

For a new Supabase project, run the SQL migrations in order in your Supabase SQL Editor:

1. `supabase/migrations/0001_tasks.sql` — Tasks table, triggers, and Row Level Security.
2. `supabase/migrations/0002_task_reminders.sql` — Task reminder minutes support.
3. `supabase/migrations/0003_profiles.sql` — User profiles (name, username, faculty, level, group, section, student code) with user-level RLS.
4. `supabase/migrations/0004_events.sql` — Personal events table with versioning and soft-delete sync.
5. `supabase/migrations/0005_profiles_fix.sql` — Backfills and keeps user profiles in sync.
6. `supabase/migrations/0006_otomo_chan_and_feedback.sql` — Otomo configuration, knowledge, feedback, private attachments, and admin roles.
7. `supabase/migrations/0007_otomo_ai_ecosystem.sql` — Otomo memories and AI ecosystem data.
8. `supabase/migrations/0008_otomo_moderation.sql` — Admin-only sexual-chat reports, in-app warnings, and 90-day report retention (requires Supabase `pg_cron`).

For an existing installation with migrations `0001`–`0007` already applied, apply only `0008_otomo_moderation.sql`.

Otomo can read the signed-in student's own app data and search their past chats when asked. Direct task and personal-event commands only change that student's records; ambiguous matches are not changed. Sexual-chat requests are refused before online inference. Signed-in reports are visible to administrators only for 90 days; guests are still blocked but cannot be attributed to an account. Administrators review reports in Developer Studio and issue warnings manually.

---

## Version History

- **v5.1.1**: Added BAS and CSIT Level 1 timetables, correct group/section choices, and offline timetable caching.
- **v4.0.0 (Update 4)**: Search and social metadata improvements, sitemap, more frequent PWA update checks, text-only Otomo-chan replies with microphone input retained, verified admin controls, and private feedback attachments.
- **v3.1.0**: Verified admin controls, private feedback attachments, stronger SEO metadata, and reliable PWA update checks.
- **v3.0.0 (Major Update 3)**: FoE Level 1 Midterm exam schedule integration with Building 18 room locator, hybrid guest/cloud account system, personal events IndexedDB sync, anime mascot companion & student pass, and multi-step onboarding.
- **v2.0.0**: Local-first tasks in IndexedDB, three-way merge conflict resolution, outbox sync engine with Supabase, PWA update prompt, and new dark/light palette.
- **v1.0.0**: Initial release featuring E-JUST timetable viewer, Pomodoro focus timer, section explorer, and multi-language support (English, Japanese, Rōmaji).
