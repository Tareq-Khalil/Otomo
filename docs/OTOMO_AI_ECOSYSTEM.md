# Otomo-chan online AI

## What students get

- Otomo tries the hosted chat model automatically when online AI is configured.
- If the network or hosted model is unavailable, the current chat uses Otomo's built-in offline helper. It needs no model download, GPU, or CPU setup.
- Chat is available to guest users; an Otomo account is not needed to use online AI.
- No OpenAI, Anthropic, or user-supplied API key is used.

The offline helper covers Otomo's app tools (schedule, tasks, exams, focus timer) and a small set of study explanations. It is not a general-purpose language model. Online generative AI requires a running hosted service and an internet connection.

## Free hosted chat with Cloudflare Workers AI

The repository includes a Cloudflare Worker in `gateway/`. It calls the hosted `@cf/meta/llama-3.2-3b-instruct` model and streams the reply; students do not download model weights or provide credentials.

Cloudflare currently includes a limited daily Workers AI allocation on its Free plan (10,000 Neurons/day at the time this guide was updated). Once the free allocation or service is unavailable, Otomo falls back to offline help. Free quotas and provider terms can change; there is no promise of unlimited free hosted inference.

### One-time deployment

1. Create a Cloudflare account and enable Workers AI for it.
2. From the repository root, deploy the Worker:

   ```sh
   cd gateway
   npx wrangler deploy
   ```

   `gateway/wrangler.toml` already declares the Workers AI binding and the default Otomo site origin. Change `ALLOWED_ORIGIN` there if the frontend is hosted on another origin.
3. Copy the Worker URL printed by Wrangler (for example `https://otomo-ai-gateway.<your-subdomain>.workers.dev`).
4. Set `VITE_OTOMO_API_URL` to that URL in the frontend's deployment environment, then redeploy the frontend. For a local build, put the same value in `.env.local`.

That is application-owner deployment configuration, not a per-student setting. Do not put provider secrets in frontend environment variables. Chat is rate-limited at the Worker and bounded by request and response size.

If the Worker has not been deployed/configured, chat still opens and uses the offline helper; the app cannot provide hosted AI until the owner completes these one-time hosting steps.

## Student data, actions, and moderation

Otomo can use the signed-in student's own profile, schedule, tasks, personal events, approved memories, and (when asked) matching messages from that student's prior Otomo chats. The app does not add the stored student ID code or account token to model context; text the student types and that student's app-data context are sent to the configured gateway for inference.

Direct changes are limited to explicit, supported requests and only affect the current student's tasks or personal events. For example: “Add a task to review Chapter 4”, “mark task Lab report as done”, “set due date for task Lab report to 2026-03-15 at 17:00”, or “add event Study group on 2026-03-15 from 14:00 to 15:30”. Arabic task, status, due-date, and event commands are supported too. Ambiguous duplicate-title matches are left unchanged and reported back for clarification.

Sexual chat and erotic roleplay are refused before inference by both the app and Worker. Factual health, biology, policy, and support questions are allowed. A signed-in user's flagged message is submitted to Supabase for administrator-only review and is scheduled for deletion after 90 days. Guest requests are blocked but cannot be attributed or reported. Administrators can dismiss reports or send an in-app warning manually from Developer Studio.

For an existing database, apply `supabase/migrations/0008_otomo_moderation.sql` in the Supabase SQL Editor after `0001`–`0007`. The migration requires the Supabase `pg_cron` extension for scheduled deletion; check the migration result in Supabase before relying on report retention. After deploying code changes to the gateway, redeploy it from the `gateway/` directory with `npx wrangler deploy`, then redeploy the Vercel frontend with `VITE_OTOMO_API_URL` and the Supabase public URL/anon key configured.

## Timetable and offline app data

FoE1 remains in `public/data.json`; BAS1 and CSIT1 are in their faculty-specific timetable files. The PWA caches the timetable files and keeps the selected schedule in local storage so timetables and offline helper features remain available without a connection.
