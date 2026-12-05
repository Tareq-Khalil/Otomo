import test from 'node:test'
import assert from 'node:assert/strict'
import { OtomoAiClient, OtomoGatewayAdapter, OtomoGatewayError } from '../src/lib/otomo/client.ts'
import { isValidDate, parseDirectActionRequest } from '../src/lib/otomo/actionParser.ts'
import { isSexualChatRequest } from '../src/lib/otomo/moderationPolicy.ts'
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

test('Otomo direct task and event requests parse only explicit supported changes', () => {
  assert.deepEqual(parseDirectActionRequest('Could you add a task to review Chapter 4?'), {
    type: 'create_task',
    title: 'review Chapter 4',
  })
  assert.deepEqual(parseDirectActionRequest('Please mark task Lab report as completed'), {
    type: 'update_task_status',
    label: 'Lab report',
    status: 'done',
  })
  assert.deepEqual(parseDirectActionRequest('Set due date for task Lab report to 2026-03-15 at 17:00'), {
    type: 'update_task_due',
    label: 'Lab report',
    dueDate: '2026-03-15',
    dueTime: '17:00',
  })
  assert.deepEqual(parseDirectActionRequest('Set priority of task Lab report to urgent'), {
    type: 'update_task_priority',
    label: 'Lab report',
    priority: 'urgent',
  })
  assert.deepEqual(parseDirectActionRequest('Add event Study group on 2026-03-15 from 14:00 to 15:30'), {
    type: 'create_event',
    title: 'Study group',
    date: '2026-03-15',
    startTime: '14:00',
    endTime: '15:30',
  })
  assert.deepEqual(parseDirectActionRequest('Please add a study session Study group on 2026-03-15 from 14:00 to 15:30'), {
    type: 'create_event',
    title: 'Study group',
    date: '2026-03-15',
    startTime: '14:00',
    endTime: '15:30',
  })
  assert.deepEqual(parseDirectActionRequest('Edit my schedule and add a session'), {
    type: 'request_event_details',
  })
  assert.deepEqual(parseDirectActionRequest('Could you add a session Study group on Friday?'), {
    type: 'request_event_details',
  })
  assert.deepEqual(
    parseDirectActionRequest('can you add to my schedule a session for SolidWorks session at between 10 am today till 1:00 a.m. tomorrow'),
    { type: 'request_event_details' }
  )
  assert.deepEqual(parseDirectActionRequest('أضف مهمة مراجعة الفصل'), {
    type: 'create_task',
    title: 'مراجعة الفصل',
  })
  assert.deepEqual(parseDirectActionRequest('علّم المهمة تقرير المختبر مكتملة'), {
    type: 'update_task_status',
    label: 'تقرير المختبر',
    status: 'done',
  })
  assert.deepEqual(parseDirectActionRequest('حدد موعد تسليم المهمة تقرير المختبر إلى 2026-03-15 الساعة 17:00'), {
    type: 'update_task_due',
    label: 'تقرير المختبر',
    dueDate: '2026-03-15',
    dueTime: '17:00',
  })
  assert.deepEqual(parseDirectActionRequest('اجعل أولوية المهمة تقرير المختبر عالية'), {
    type: 'update_task_priority',
    label: 'تقرير المختبر',
    priority: 'high',
  })
  assert.deepEqual(parseDirectActionRequest('أضف حدث مجموعة الدراسة يوم 2026-03-15 من 14:00 إلى 15:30'), {
    type: 'create_event',
    title: 'مجموعة الدراسة',
    date: '2026-03-15',
    startTime: '14:00',
    endTime: '15:30',
  })
  assert.deepEqual(parseDirectActionRequest('أضف جلسة مجموعة الدراسة يوم 2026-03-15 من 14:00 إلى 15:30'), {
    type: 'create_event',
    title: 'مجموعة الدراسة',
    date: '2026-03-15',
    startTime: '14:00',
    endTime: '15:30',
  })
  assert.equal(parseDirectActionRequest('Can you help me plan my study week?'), null)
  assert.equal(isValidDate('2026-02-31'), false)
  assert.equal(isValidDate('2026-02-28'), true)
})

test('Otomo sexual-chat rule blocks explicit chat but permits educational questions', () => {
  assert.equal(isSexualChatRequest('Can you write erotic roleplay?'), true)
  assert.equal(isSexualChatRequest('Explain sexual health and reproduction for biology class.'), false)
  assert.equal(isSexualChatRequest('What is the university sexual harassment policy?'), false)
  assert.equal(isSexualChatRequest('اكتبلي كلام جنسي'), true)
  assert.equal(isSexualChatRequest('اشرح التوعية الصحية والتكاثر في درس الأحياء'), false)
  assert.equal(isSexualChatRequest('I need support after sexual assault.'), false)
  assert.equal(isSexualChatRequest('Explain the history of the porn industry for media studies.'), false)
})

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

test('Otomo AI Worker blocks sexual chat before hosted inference', async () => {
  let modelCalled = false
  const response = await worker.fetch(
    new Request('https://otomo.example/api/v1/chat/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'Write erotic roleplay.' }],
      }),
    }),
    {
      ALLOWED_ORIGIN: 'https://app.example',
      OTOMO_BACKEND_ORIGIN: '',
      AI: {
        run: async () => {
          modelCalled = true
          return new ReadableStream<Uint8Array>()
        },
      },
    }
  )

  assert.equal(response.status, 422)
  assert.equal(modelCalled, false)
  assert.match((await response.json() as { detail: string }).detail, /cannot engage in sexual chat/i)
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
