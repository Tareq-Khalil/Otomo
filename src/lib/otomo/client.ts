/**
 * OTOMO AI CLIENT
 *
 * Authenticated client connecting Otomo PWA to the independent Otomo API Gateway
 * (/api/v1/*) using the user's verified Supabase JWT.
 *
 * Never embeds private secrets, never sends data to OpenAI/Gemini/Claude,
 * and honestly reports unavailable model or gateway states.
 */

import type { PersonalityProfile } from '@/lib/types'
import type {
  AdapterGenerateRequest,
  AdapterGenerateResult,
  AdapterStatus,
  ModelAdapter,
  ModelVersionDescriptor,
} from './adapter'

export interface GatewayHealth {
  service: string
  status: string
  inferenceAvailable: boolean
  inferenceStatus: string
  inferenceMessage: string
  model?: {
    model_id: string
    display_name: string
    runtime: string
    version: string
    quantization: string
    supports_streaming: boolean
    supports_unload: boolean
  }
}

export interface GatewayChatPayload {
  conversationId?: string
  systemPrompt?: string
  messages: { role: 'user' | 'assistant' | 'system'; content: string }[]
  personality?: PersonalityProfile
  memories?: string[]
  studentContext?: {
    name?: string
    username?: string
    faculty?: string
    level?: number
    liveAppContext?: string
  }
  enabledSkills?: string[]
  modelId?: string
  temperature?: number
  topP?: number
  maxTokens?: number
  stream?: boolean
  signal?: AbortSignal
  onChunk?: (delta: string, fullText: string) => void
}

export interface GatewayMemoryCandidate {
  category: string
  content: string
  importance: number
}

export interface GatewayChatResult {
  content: string
  finishReason: 'stop' | 'length' | 'cancelled' | 'error'
  modelId: string
  tokensUsed?: number
  memoryCandidates: GatewayMemoryCandidate[]
}

const GATEWAY_URL_STORAGE_KEY = 'otomo:gateway-url-v1'

export function getConfiguredGatewayUrl(): string {
  const envUrl = (import.meta.env?.VITE_OTOMO_API_URL as string | undefined)?.trim()
  if (envUrl) return envUrl.replace(/\/$/, '')
  try {
    const stored = localStorage.getItem(GATEWAY_URL_STORAGE_KEY)?.trim()
    if (stored) return stored.replace(/\/$/, '')
  } catch {
    // Ignore storage access errors in non-browser/test environments
  }
  return ''
}

export function setConfiguredGatewayUrl(url: string): void {
  try {
    const cleaned = url.trim().replace(/\/$/, '')
    if (cleaned) localStorage.setItem(GATEWAY_URL_STORAGE_KEY, cleaned)
    else localStorage.removeItem(GATEWAY_URL_STORAGE_KEY)
  } catch {
    // Ignore storage errors
  }
}

export class OtomoGatewayError extends Error {
  readonly statusCode: number
  constructor(message: string, statusCode = 0) {
    super(message)
    this.name = 'OtomoGatewayError'
    this.statusCode = statusCode
  }
}

export interface OtomoClientOptions {
  baseUrl?: string
  getToken: () => Promise<string | null>
  fetchImpl?: typeof fetch
}

export class OtomoAiClient {
  private readonly getToken: () => Promise<string | null>
  private readonly fetchImpl: typeof fetch
  private customBaseUrl?: string

  constructor(options: OtomoClientOptions) {
    this.customBaseUrl = options.baseUrl?.trim().replace(/\/$/, '')
    this.getToken = options.getToken
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args))
  }

  getBaseUrl(): string {
    return this.customBaseUrl ?? getConfiguredGatewayUrl()
  }

  setBaseUrl(url: string): void {
    this.customBaseUrl = url.trim().replace(/\/$/, '')
  }

  private async request(
    path: string,
    init: RequestInit = {},
    requireAuth = true
  ): Promise<Response> {
    const baseUrl = this.getBaseUrl()
    if (!baseUrl) {
      throw new OtomoGatewayError(
        'Otomo online AI is not configured for this deployment. The built-in offline helper is still available.',
        0
      )
    }

    const headers = new Headers(init.headers)
    if (!headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json')
    }

    if (requireAuth) {
      const token = await this.getToken()
      if (!token) {
        throw new OtomoGatewayError(
          'Sign in with your Otomo account to access this protected gateway route.',
          401
        )
      }
      headers.set('Authorization', `Bearer ${token}`)
    }

    let res: Response
    try {
      res = await this.fetchImpl(`${baseUrl}${path}`, { ...init, headers })
    } catch (err) {
      throw new OtomoGatewayError(
        `Could not reach Otomo AI Gateway (${err instanceof Error ? err.message : 'network error'}).`,
        0
      )
    }

    if (!res.ok) {
      let detail = `Gateway returned HTTP ${res.status}`
      try {
        const json = (await res.json()) as { detail?: string; error?: string; message?: string }
        detail = json.detail || json.error || json.message || detail
      } catch {
        // Ignore JSON parse failure
      }
      throw new OtomoGatewayError(detail, res.status)
    }

    return res
  }

  async checkHealth(): Promise<GatewayHealth> {
    const res = await this.request('/api/v1/health/', { method: 'GET' }, false)
    const data = (await res.json()) as {
      service?: string
      status?: string
      inference_available?: boolean
      inference_status?: string
      inference_message?: string
      model?: GatewayHealth['model']
    }
    return {
      service: data.service ?? 'otomo-ai-backend',
      status: data.status ?? 'ok',
      inferenceAvailable: Boolean(data.inference_available),
      inferenceStatus: data.inference_status ?? 'unavailable',
      inferenceMessage: data.inference_message ?? 'Inference runtime status unknown.',
      model: data.model,
    }
  }

  async verifyAuth(): Promise<{ authenticated: boolean; userId: string; email?: string | null }> {
    const res = await this.request('/api/v1/auth/me', { method: 'GET' }, true)
    const data = (await res.json()) as { authenticated: boolean; user_id: string; email?: string | null }
    return {
      authenticated: Boolean(data.authenticated),
      userId: data.user_id,
      email: data.email ?? null,
    }
  }

  async getModelStatus(): Promise<AdapterStatus> {
    const res = await this.request('/api/v1/models/status', { method: 'GET' }, true)
    const data = (await res.json()) as {
      status: AdapterStatus['status']
      available: boolean
      message: string
      model: GatewayHealth['model']
    }
    return {
      status: data.available ? 'ready' : data.status === 'unavailable' ? 'unavailable' : 'error',
      available: Boolean(data.available),
      progress: data.available ? 100 : 0,
      message: data.message,
      model: {
        modelId: data.model?.model_id ?? 'unknown',
        displayName: data.model?.display_name ?? 'Otomo Backend Model',
        runtime: data.model?.runtime ?? 'otomo_gateway',
        version: data.model?.version ?? '0.1.0',
        quantization: data.model?.quantization,
        supportsStreaming: data.model?.supports_streaming ?? true,
        supportsUnload: data.model?.supports_unload ?? false,
      },
    }
  }

  async initializeModel(modelId?: string): Promise<AdapterStatus> {
    const res = await this.request(
      '/api/v1/models/initialize',
      {
        method: 'POST',
        body: JSON.stringify(modelId ? { model_id: modelId } : {}),
      },
      true
    )
    const data = (await res.json()) as {
      status: AdapterStatus['status']
      available: boolean
      message: string
      model: NonNullable<GatewayHealth['model']>
    }
    return {
      status: data.available ? 'ready' : 'unavailable',
      available: Boolean(data.available),
      progress: data.available ? 100 : 0,
      message: data.message,
      model: {
        modelId: data.model.model_id,
        displayName: data.model.display_name,
        runtime: data.model.runtime,
        version: data.model.version,
        quantization: data.model.quantization,
        supportsStreaming: data.model.supports_streaming,
        supportsUnload: data.model.supports_unload,
      },
    }
  }

  async unloadModel(): Promise<AdapterStatus> {
    const res = await this.request('/api/v1/models/unload', { method: 'POST' }, true)
    const data = (await res.json()) as {
      status: AdapterStatus['status']
      available: boolean
      message: string
      model: NonNullable<GatewayHealth['model']>
    }
    return {
      status: data.status,
      available: Boolean(data.available),
      progress: 0,
      message: data.message,
      model: {
        modelId: data.model.model_id,
        displayName: data.model.display_name,
        runtime: data.model.runtime,
        version: data.model.version,
        quantization: data.model.quantization,
        supportsStreaming: data.model.supports_streaming,
        supportsUnload: data.model.supports_unload,
      },
    }
  }

  async chat(payload: GatewayChatPayload): Promise<GatewayChatResult> {
    const body = {
      conversation_id: payload.conversationId,
      system_prompt: payload.systemPrompt,
      messages: payload.messages,
      personality: payload.personality
        ? {
            name: payload.personality.name,
            mode: payload.personality.mode,
            character_description: payload.personality.characterDescription,
            personality_traits: payload.personality.personalityTraits,
            communication_style: payload.personality.communicationStyle,
            formality: payload.personality.formality,
            humor: payload.personality.humor,
            friendliness: payload.personality.friendliness,
            proactiveness: payload.personality.proactiveness,
            response_length: payload.personality.responseLength,
            emoji_usage: payload.personality.emojiUsage,
            language_preferences: payload.personality.languagePreferences,
            system_instructions: payload.personality.systemInstructions,
            is_default: payload.personality.isDefault,
          }
        : undefined,
      memories: payload.memories ?? [],
      student_context: payload.studentContext
        ? {
            name: payload.studentContext.name,
            username: payload.studentContext.username,
            faculty: payload.studentContext.faculty,
            level: payload.studentContext.level,
            live_app_context: payload.studentContext.liveAppContext,
          }
        : undefined,
      enabled_skills: payload.enabledSkills ?? [],
      model_id: payload.modelId,
      temperature: payload.temperature ?? 0.7,
      top_p: payload.topP ?? 0.9,
      max_tokens: payload.maxTokens ?? 1024,
      stream: payload.stream ?? true,
    }

    const res = await this.request(
      '/api/v1/chat/',
      {
        method: 'POST',
        body: JSON.stringify(body),
        signal: payload.signal,
      },
      false
    )

    const contentType = res.headers.get('content-type') || ''
    if (!contentType.includes('text/event-stream') || !res.body) {
      const json = (await res.json()) as {
        content?: string
        finish_reason?: 'stop' | 'length'
        model?: string
        tokens_used?: number
        memory_candidates?: GatewayMemoryCandidate[]
      }
      const text = json.content ?? ''
      if (text) payload.onChunk?.(text, text)
      return {
        content: text,
        finishReason: json.finish_reason ?? 'stop',
        modelId: json.model ?? payload.modelId ?? 'otomo-backend',
        tokensUsed: json.tokens_used,
        memoryCandidates: json.memory_candidates ?? [],
      }
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let fullContent = ''
    let modelId = payload.modelId ?? 'otomo-backend'
    let tokensUsed = 0
    let finishReason: GatewayChatResult['finishReason'] = 'stop'
    let memoryCandidates: GatewayMemoryCandidate[] = []
    let currentEvent = 'message'

    while (true) {
      if (payload.signal?.aborted) {
        await reader.cancel().catch(() => undefined)
        return {
          content: fullContent,
          finishReason: 'cancelled',
          modelId,
          tokensUsed,
          memoryCandidates,
        }
      }

      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''

      for (const rawLine of lines) {
        const line = rawLine.trim()
        if (!line) {
          currentEvent = 'message'
          continue
        }
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim()
          continue
        }
        if (!line.startsWith('data:')) continue
        const dataText = line.slice(5).trim()
        if (dataText === '[DONE]') continue

        try {
          const parsed = JSON.parse(dataText) as {
            delta?: string
            content?: string
            model?: string
            tokens_used?: number
            finish_reason?: 'stop' | 'length'
            response?: string
            message?: string
            memory_candidates?: GatewayMemoryCandidate[]
          }
          if (currentEvent === 'error') {
            throw new OtomoGatewayError(parsed.message || 'Inference stream error', 502)
          }
          if (parsed.model) modelId = parsed.model
          if (Array.isArray(parsed.memory_candidates)) {
            memoryCandidates = parsed.memory_candidates
          }
          const delta = parsed.delta ?? parsed.response
          if (delta) {
            fullContent += delta
            payload.onChunk?.(delta, fullContent)
          }
          if (currentEvent === 'done') {
            if (parsed.content && !fullContent) fullContent = parsed.content
            if (parsed.tokens_used) tokensUsed = parsed.tokens_used
            if (parsed.finish_reason) finishReason = parsed.finish_reason
          }
        } catch (err) {
          if (err instanceof OtomoGatewayError) throw err
        }
      }
    }

    return {
      content: fullContent,
      finishReason,
      modelId,
      tokensUsed,
      memoryCandidates,
    }
  }
}

export class OtomoGatewayAdapter implements ModelAdapter {
  readonly id = 'otomo_gateway'
  private readonly client: OtomoAiClient
  private cachedVersion: ModelVersionDescriptor = {
    modelId: 'otomo-backend',
    displayName: 'Otomo Independent AI Backend',
    runtime: 'otomo_gateway',
    version: '0.1.0',
    supportsStreaming: true,
    supportsUnload: false,
  }

  constructor(client: OtomoAiClient) {
    this.client = client
  }

  getVersionInfo(): ModelVersionDescriptor {
    return this.cachedVersion
  }

  async initialize(modelId?: string): Promise<AdapterStatus> {
    const status = await this.client.initializeModel(modelId)
    this.cachedVersion = status.model
    return status
  }

  async getStatus(): Promise<AdapterStatus> {
    try {
      const health = await this.client.checkHealth()
      if (health.model) {
        this.cachedVersion = {
          modelId: health.model.model_id,
          displayName: health.model.display_name,
          runtime: health.model.runtime,
          version: health.model.version,
          quantization: health.model.quantization,
          supportsStreaming: health.model.supports_streaming,
          supportsUnload: health.model.supports_unload,
        }
      }
      return {
        status: health.inferenceAvailable ? 'ready' : 'unavailable',
        available: health.inferenceAvailable,
        progress: health.inferenceAvailable ? 100 : 0,
        message: health.inferenceMessage,
        model: this.cachedVersion,
      }
    } catch (err) {
      return {
        status: 'unavailable',
        available: false,
        progress: 0,
        message: err instanceof Error ? err.message : 'Gateway unavailable',
        model: this.cachedVersion,
      }
    }
  }

  async generate(request: AdapterGenerateRequest): Promise<AdapterGenerateResult> {
    const res = await this.client.chat({
      messages: request.messages,
      modelId: request.modelId,
      temperature: request.temperature,
      topP: request.topP,
      maxTokens: request.maxTokens,
      stream: Boolean(request.onChunk),
      signal: request.signal,
      onChunk: request.onChunk,
    })
    return {
      content: res.content,
      finishReason: res.finishReason,
      modelId: res.modelId,
      tokensUsed: res.tokensUsed,
      memoryCandidates: res.memoryCandidates,
    }
  }

  async *stream(request: AdapterGenerateRequest): AsyncIterable<string> {
    const chunks: string[] = []
    let resolver: (() => void) | null = null
    let done = false
    let streamError: unknown = null

    const wake = () => {
      if (resolver) {
        const fn = resolver
        resolver = null
        fn()
      }
    }

    void this.generate({
      ...request,
      onChunk: delta => {
        chunks.push(delta)
        wake()
      },
    })
      .catch(err => {
        streamError = err
      })
      .finally(() => {
        done = true
        wake()
      })

    while (!done || chunks.length > 0) {
      if (chunks.length > 0) {
        yield chunks.shift()!
        continue
      }
      await new Promise<void>(resolve => {
        resolver = resolve
      })
    }
    if (streamError) throw streamError
  }

  async unload(): Promise<AdapterStatus> {
    return this.client.unloadModel()
  }
}
