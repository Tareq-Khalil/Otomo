import test from 'node:test'
import assert from 'node:assert/strict'
import { OtomoAiClient, OtomoGatewayAdapter, OtomoGatewayError } from '../src/lib/otomo/client.ts'
import worker from '../gateway/src/index.ts'
import type { PersonalityProfile } from '../src/lib/types.ts'

const sampleProfile: PersonalityProfile = {
  id: 'p-1',
  owner: 'test@ejust.edu.eg',
  name: 'Study Mode',
  mode: 'study',
  characterDescription: 'Focused academic tutor',
  personalityTraits: ['methodical', 'patient'],
  communicationStyle: 'step-by-step',
  formality: 60,
  humor: 20,
  friendliness: 75,
  proactiveness: 80,
  responseLength: 'detailed',
  emojiUsage: 'none',
  languagePreferences: 'en',
  systemInstructions: 'Show worked steps.',
  isDefault: false,
  createdAt: 1000,
  updatedAt: 1000,
}

test('OtomoAiClient requires authentication token for protected routes', async () => {
  const client = new OtomoAiClient({
    baseUrl: 'https://gateway.example.workers.dev',
    getToken: async () => null,
    fetchImpl: async () => new Response('{}', { status: 200 }),
  })

  await assert.rejects(
    () => client.verifyAuth(),
    (err: unknown) => err instanceof OtomoGatewayError && err.statusCode === 401
  )
})

test('OtomoAiClient parses health check honestly when inference host is unavailable', async () => {
  const client = new OtomoAiClient({
    baseUrl: 'https://gateway.example.workers.dev',
    getToken: async () => 'jwt-token',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          service: 'otomo-ai-backend',
          status: 'ok',
          inference_available: false,
          inference_status: 'unavailable',
          inference_message: 'llama.cpp server unreachable',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ),
  })

  const health = await client.checkHealth()
  assert.equal(health.status, 'ok')
  assert.equal(health.inferenceAvailable, false)
  assert.equal(health.inferenceStatus, 'unavailable')
  assert.match(health.inferenceMessage, /llama\.cpp/i)
})

test('OtomoAiClient streams online AI deltas without requiring a student Bearer token', async () => {
  let capturedAuth = ''
  let capturedBody: Record<string, unknown> = {}

  const sseBody = [
    'event: meta\ndata: {"model":"Qwen2.5-1.5B-Instruct","memory_candidates":[{"category":"preferences","content":"Prefers concise calculus examples","importance":3}]}\n\n',
    'event: delta\ndata: {"delta":"Konnichiwa, "}\n\n',
    'event: delta\ndata: {"delta":"ready to study."}\n\n',
    'event: done\ndata: {"content":"Konnichiwa, ready to study.","finish_reason":"stop","tokens_used":24}\n\n',
  ].join('')

  const client = new OtomoAiClient({
    baseUrl: 'https://gateway.example.workers.dev',
    getToken: async () => 'verified-supabase-jwt',
    fetchImpl: async (_url, init) => {
      const headers = new Headers(init?.headers)
      capturedAuth = headers.get('Authorization') ?? ''
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>

      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(sseBody))
          controller.close()
        },
      })
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      })
    },
  })

  const chunks: string[] = []
  const result = await client.chat({
    messages: [{ role: 'user', content: 'Help me with calculus' }],
    personality: sampleProfile,
    memories: ['[preferences] Prefers worked steps'],
    stream: true,
    onChunk: delta => chunks.push(delta),
  })

  assert.equal(capturedAuth, '')
  assert.equal((capturedBody.personality as { mode: string }).mode, 'study')
  assert.deepEqual(chunks, ['Konnichiwa, ', 'ready to study.'])
  assert.equal(result.content, 'Konnichiwa, ready to study.')
  assert.equal(result.finishReason, 'stop')
  assert.equal(result.tokensUsed, 24)
  assert.equal(result.memoryCandidates.length, 1)
  assert.equal(result.memoryCandidates[0].category, 'preferences')
})

test('OtomoAiClient sends online chat without student login and includes the system prompt', async () => {
  let capturedAuth: string | null = null
  let capturedBody: Record<string, unknown> = {}
  const client = new OtomoAiClient({
    baseUrl: 'https://gateway.example.workers.dev',
    getToken: async () => null,
    fetchImpl: async (_url, init) => {
      const headers = new Headers(init?.headers)
      capturedAuth = headers.get('Authorization')
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      return Response.json({ content: 'Hello from Otomo.', model: 'hosted-model' })
    },
  })

  const result = await client.chat({
    systemPrompt: 'You are Otomo-chan.',
    messages: [{ role: 'user', content: 'Hello' }],
    stream: false,
  })

  assert.equal(capturedAuth, null)
  assert.equal(capturedBody.system_prompt, 'You are Otomo-chan.')
  assert.equal(result.content, 'Hello from Otomo.')
})

test('Otomo AI Worker accepts guest chat and caps hosted inference requests', async () => {
  let calledModel = ''
  let modelInput: {
    messages: { role: string; content: string }[]
    max_tokens: number
  } | null = null
  const response = await worker.fetch(
    new Request('https://otomo.example/api/v1/chat/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_prompt: 'You are Otomo.',
        messages: [{ role: 'user', content: 'Explain derivatives.' }],
        max_tokens: 4096,
      }),
    }),
    {
      ALLOWED_ORIGIN: 'https://app.example',
      OTOMO_BACKEND_ORIGIN: '',
      AI: {
        run: async (model, input) => {
          calledModel = model
          modelInput = input
          return new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('data: {"response":"A derivative measures change."}\n\n'))
              controller.close()
            },
          })
        },
      },
    }
  )

  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Content-Type'), 'text/event-stream; charset=utf-8')
  assert.equal(calledModel, '@cf/meta/llama-3.2-3b-instruct')
  assert.equal(modelInput?.max_tokens, 768)
  assert.equal(modelInput?.messages[0]?.role, 'system')
})

test('OtomoGatewayAdapter reports unavailable status gracefully on network failure', async () => {
  const client = new OtomoAiClient({
    baseUrl: 'https://offline-gateway.example.workers.dev',
    getToken: async () => 'jwt',
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED')
    },
  })
  const adapter = new OtomoGatewayAdapter(client)
  const status = await adapter.getStatus()
  assert.equal(status.available, false)
  assert.equal(status.status, 'unavailable')
  assert.match(status.message, /ECONNREFUSED/)
})
