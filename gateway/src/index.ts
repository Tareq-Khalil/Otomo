import { isSexualChatRequest } from '../../src/lib/otomo/moderationPolicy.ts'

/**
 * Otomo Lightweight Edge API Gateway (Cloudflare Workers Free Tier)
 *
 * The default chat path uses Workers AI directly. The optional FastAPI proxy
 * remains available for the app's account-backed resources.
 */

interface AiMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

interface WorkersAiBinding {
  run(
    model: string,
    input: {
      messages: AiMessage[]
      stream: true
      max_tokens: number
      temperature: number
      top_p: number
    }
  ): Promise<ReadableStream<Uint8Array>>
}

export interface Env {
  OTOMO_BACKEND_ORIGIN: string
  ALLOWED_ORIGIN: string
  AI?: WorkersAiBinding
}

const RATE_WINDOW_MS = 60_000
const MAX_RPM_PER_IP = 20
const MAX_CHAT_BODY_BYTES = 24_000
const MAX_OUTPUT_TOKENS = 768
const MODEL_ID = '@cf/meta/llama-3.2-3b-instruct'
const ipHits = new Map<string, number[]>()

function corsHeaders(origin: string | null, allowedOrigin: string): Record<string, string> {
  const allow =
    origin && (origin === allowedOrigin || origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:'))
      ? origin
      : allowedOrigin

  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

function allowIp(ip: string): boolean {
  const now = Date.now()
  const cutoff = now - RATE_WINDOW_MS
  const hits = (ipHits.get(ip) ?? []).filter(t => t >= cutoff)
  if (hits.length >= MAX_RPM_PER_IP) {
    ipHits.set(ip, hits)
    return false
  }
  hits.push(now)
  ipHits.set(ip, hits)
  return true
}

function isChatMessage(value: unknown): value is AiMessage {
  if (!value || typeof value !== 'object') return false
  const message = value as Record<string, unknown>
  return (
    (message.role === 'system' || message.role === 'user' || message.role === 'assistant') &&
    typeof message.content === 'string'
  )
}

async function handleAiChat(request: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  if (!env.AI) {
    return Response.json(
      { detail: 'Online AI is not configured. Otomo will use her offline fallback.' },
      { status: 503, headers: cors }
    )
  }

  const rawBody = await request.text()
  if (new TextEncoder().encode(rawBody).byteLength > MAX_CHAT_BODY_BYTES) {
    return Response.json({ detail: 'Chat request is too large.' }, { status: 413, headers: cors })
  }

  let payload: {
    system_prompt?: unknown
    messages?: unknown
    max_tokens?: unknown
    temperature?: unknown
    top_p?: unknown
  }
  try {
    payload = JSON.parse(rawBody) as typeof payload
  } catch {
    return Response.json({ detail: 'Chat request must be valid JSON.' }, { status: 400, headers: cors })
  }

  if (!Array.isArray(payload.messages) || !payload.messages.every(isChatMessage)) {
    return Response.json({ detail: 'Chat messages are invalid.' }, { status: 400, headers: cors })
  }
  const latestUserMessage = payload.messages.filter(isChatMessage).filter(message => message.role === 'user').at(-1)
  if (latestUserMessage && isSexualChatRequest(latestUserMessage.content)) {
    return Response.json(
      { detail: 'Otomo cannot engage in sexual chat, erotic roleplay, or sexually explicit content.' },
      { status: 422, headers: cors }
    )
  }
  const messages = payload.messages.slice(-20).map(message => ({
    role: message.role,
    content: message.content.slice(-4_000),
  }))
  const systemPrompt = typeof payload.system_prompt === 'string'
    ? payload.system_prompt.slice(0, 8_000)
    : ''
  if (systemPrompt) messages.unshift({ role: 'system', content: systemPrompt })

  try {
    const stream = await env.AI.run(MODEL_ID, {
      messages,
      stream: true,
      max_tokens: Math.max(64, Math.min(Number(payload.max_tokens) || MAX_OUTPUT_TOKENS, MAX_OUTPUT_TOKENS)),
      temperature: Math.max(0, Math.min(Number(payload.temperature) || 0.7, 1.5)),
      top_p: Math.max(0, Math.min(Number(payload.top_p) || 0.9, 1)),
    })
    return new Response(stream, {
      headers: {
        ...cors,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no',
      },
    })
  } catch (error) {
    console.error('Workers AI request failed:', error)
    return Response.json(
      { detail: 'The online model is unavailable or has reached its free daily capacity.' },
      { status: 503, headers: cors }
    )
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const origin = request.headers.get('Origin')
    const cors = corsHeaders(origin, env.ALLOWED_ORIGIN || '*')

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors })
    }

    const isHealth = url.pathname === '/api/v1/health' || url.pathname === '/api/v1/health/'
    const isChat = url.pathname === '/api/v1/chat' || url.pathname === '/api/v1/chat/'

    if (isHealth && env.AI) {
      return Response.json(
        {
          service: 'otomo-ai-gateway',
          status: 'ok',
          inference_available: true,
          inference_status: 'ready',
          inference_message: 'Otomo online AI is ready.',
          model: {
            model_id: MODEL_ID,
            display_name: 'Llama 3.2 3B Instruct',
            runtime: 'cloudflare_workers_ai',
            version: '1',
            quantization: 'hosted',
            supports_streaming: true,
            supports_unload: false,
          },
        },
        { headers: cors }
      )
    }

    if (!url.pathname.startsWith('/api/v1/')) {
      return Response.json(
        { error: 'Not found. Use /api/v1/* endpoints.' },
        { status: 404, headers: cors }
      )
    }

    const clientIp = request.headers.get('CF-Connecting-IP') ?? 'unknown'
    if (!allowIp(clientIp)) {
      return Response.json(
        { error: 'Edge rate limit exceeded. Please retry shortly.' },
        { status: 429, headers: { ...cors, 'Retry-After': '30' } }
      )
    }

    if (isChat && request.method === 'POST' && env.AI) {
      return handleAiChat(request, env, cors)
    }

    if (!isHealth && !(isChat && request.method === 'POST' && env.AI)) {
      const auth = request.headers.get('Authorization') ?? ''
      if (!auth.toLowerCase().startsWith('bearer ') || auth.length < 16) {
        return Response.json(
          { error: 'Authorization Bearer token required.' },
          { status: 401, headers: cors }
        )
      }
    }

    const backendOrigin = (env.OTOMO_BACKEND_ORIGIN || '').replace(/\/$/, '')
    if (!backendOrigin) {
      if (isHealth) {
        return Response.json(
          {
            service: 'otomo-edge-gateway',
            status: 'ok',
            inference_available: false,
            inference_status: 'unavailable',
            inference_message: 'OTOMO_BACKEND_ORIGIN is not configured on the Cloudflare Worker.',
          },
          { status: 200, headers: cors }
        )
      }
      return Response.json(
        { error: 'Otomo inference backend origin is not configured yet.' },
        { status: 503, headers: cors }
      )
    }

    const upstreamUrl = `${backendOrigin}${url.pathname}${url.search}`
    const upstreamHeaders = new Headers(request.headers)
    upstreamHeaders.delete('host')

    try {
      const upstreamRes = await fetch(upstreamUrl, {
        method: request.method,
        headers: upstreamHeaders,
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      })

      const resHeaders = new Headers(upstreamRes.headers)
      for (const [k, v] of Object.entries(cors)) {
        resHeaders.set(k, v)
      }

      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        statusText: upstreamRes.statusText,
        headers: resHeaders,
      })
    } catch (err) {
      return Response.json(
        { error: `Upstream backend unreachable: ${err instanceof Error ? err.message : 'Network error'}` },
        { status: 502, headers: cors }
      )
    }
  },
}
