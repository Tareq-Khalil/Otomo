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

## Timetable and offline app data

FoE1 remains in `public/data.json`; BAS1 is in `public/data-bas-l1.json`. The PWA caches both small timetable files and keeps the selected schedule in local storage so the timetable and offline helper remain available without a connection.
