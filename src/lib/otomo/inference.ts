/**
 * Online-first chat orchestration with a deterministic, zero-download fallback.
 */

import type { Data, PersonalityProfile, State } from '@/lib/types'
import { getAccessToken } from '@/lib/sync'
import { getConfig } from './config'
import { generateFallbackResponse } from './fallback'
import {
  getConfiguredGatewayUrl,
  OtomoAiClient,
  type GatewayHealth,
  type GatewayMemoryCandidate,
} from './client'

export type ActiveBackend = 'otomo' | 'offline'

export interface OtomoGatewayConfig {
  gatewayUrl: string
  modelId: string
}

export interface StoredProviderSettings {
  backend: ActiveBackend
  gateway: OtomoGatewayConfig
}

const PROVIDER_STORAGE_KEY = 'otomo:ai-provider-v2'

export function loadProviderSettings(): StoredProviderSettings {
  const defaultGatewayUrl = getConfiguredGatewayUrl()
  try {
    const raw = JSON.parse(localStorage.getItem(PROVIDER_STORAGE_KEY) ?? 'null')
    if (raw && typeof raw === 'object') {
      return {
        backend: raw.backend === 'offline' ? 'offline' : 'otomo',
        gateway: {
          gatewayUrl: defaultGatewayUrl ||
            (typeof raw.gateway?.gatewayUrl === 'string' ? raw.gateway.gatewayUrl.trim().replace(/\/$/, '') : ''),
          modelId: '',
        },
      }
    }
  } catch {
    // Ignore corrupt storage and use the online-first default.
  }

  return {
    backend: 'otomo',
    gateway: { gatewayUrl: defaultGatewayUrl, modelId: '' },
  }
}

export function saveProviderSettings(settings: StoredProviderSettings): void {
  try {
    localStorage.setItem(PROVIDER_STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Provider preference is optional; the default remains online-first.
  }
}

export interface InferenceOptions {
  systemPrompt: string
  messages: { role: 'user' | 'assistant' | 'system'; content: string }[]
  conversationId?: string
  personality?: PersonalityProfile
  memories?: string[]
  liveAppContext?: string
  enabledSkills?: string[]
  temperature?: number
  top_p?: number
  maxTokens?: number
  onChunk?: (chunk: string, full: string) => void
  signal?: AbortSignal
  fallbackContext?: { state: State; data: Data; owner: string }
  backendOverride?: ActiveBackend
  gatewayConfig?: OtomoGatewayConfig
}

export interface InferenceResult {
  content: string
  finishReason: 'stop' | 'length' | 'cancelled' | 'error'
  tokensUsed?: number
  modelId?: string
  memoryCandidates?: GatewayMemoryCandidate[]
}

const otomoAiClient = new OtomoAiClient({ getToken: getAccessToken })
let activeAbort: AbortController | null = null

export function cancelInference(): void {
  activeAbort?.abort()
  activeAbort = null
}

export async function checkOtomoGatewayHealth(gatewayUrl?: string): Promise<{
  ok: boolean
  authenticated: boolean
  message: string
  health?: GatewayHealth
}> {
  const url = (gatewayUrl ?? getConfiguredGatewayUrl()).trim().replace(/\/$/, '')
  if (!url) {
    return {
      ok: false,
      authenticated: false,
      message: 'Online AI is not configured for this app. Offline help remains available.',
    }
  }

  otomoAiClient.setBaseUrl(url)
  try {
    const health = await otomoAiClient.checkHealth()
    return {
      ok: health.inferenceAvailable,
      authenticated: true,
      message: health.inferenceAvailable
        ? `Online AI ready · ${health.model?.display_name ?? 'Otomo AI'}`
        : `Online AI unavailable: ${health.inferenceMessage}`,
      health,
    }
  } catch (error) {
    return {
      ok: false,
      authenticated: false,
      message: error instanceof Error ? error.message : 'Could not reach Otomo AI.',
    }
  }
}

async function generateOffline(options: InferenceOptions, signal: AbortSignal): Promise<InferenceResult> {
  if (!options.fallbackContext) {
    return {
      content: 'Online AI is unavailable, and offline help needs your Otomo profile context.',
      finishReason: 'error',
    }
  }

  const userMessage = [...options.messages].reverse().find(message => message.role === 'user')?.content ?? ''
  const content = await generateFallbackResponse({
    userMessage,
    state: options.fallbackContext.state,
    data: options.fallbackContext.data,
    owner: options.fallbackContext.owner,
    history: options.messages,
    onChunk: options.onChunk,
    signal,
  })

  return { content, finishReason: signal.aborted ? 'cancelled' : 'stop' }
}

export async function generate(options: InferenceOptions): Promise<InferenceResult> {
  cancelInference()
  const controller = new AbortController()
  activeAbort = controller
  const abortFromCaller = () => controller.abort()
  if (options.signal?.aborted) {
    controller.abort()
  } else {
    options.signal?.addEventListener('abort', abortFromCaller, { once: true })
  }

  const signal = controller.signal
  const cleanup = () => {
    options.signal?.removeEventListener('abort', abortFromCaller)
    if (activeAbort === controller) activeAbort = null
  }

  try {
    const settings = loadProviderSettings()
    const backend = options.backendOverride ?? settings.backend
    if (backend === 'offline') return await generateOffline(options, signal)

    const gateway = options.gatewayConfig?.gatewayUrl || settings.gateway.gatewayUrl
    if (gateway) otomoAiClient.setBaseUrl(gateway)

    const brain = getConfig().brain
    const response = await otomoAiClient.chat({
      conversationId: options.conversationId,
      systemPrompt: options.systemPrompt,
      messages: options.messages,
      personality: options.personality,
      memories: options.memories,
      studentContext: options.fallbackContext
        ? {
            name: options.fallbackContext.state.name || undefined,
            username: options.fallbackContext.state.username || undefined,
            faculty: options.fallbackContext.state.faculty || undefined,
            level: options.fallbackContext.state.level || undefined,
            liveAppContext: options.liveAppContext,
          }
        : undefined,
      enabledSkills: options.enabledSkills,
      modelId: options.gatewayConfig?.modelId || undefined,
      temperature: options.temperature ?? brain.temperature ?? 0.7,
      topP: options.top_p ?? brain.top_p ?? 0.9,
      maxTokens: options.maxTokens ?? Math.min(brain.maxTokens ?? 768, 768),
      stream: true,
      signal,
      onChunk: options.onChunk,
    })

    if (signal.aborted || response.finishReason === 'cancelled') {
      return { content: response.content, finishReason: 'cancelled' }
    }
    if (!response.content.trim()) throw new Error('The online model returned an empty reply.')

    return {
      content: response.content,
      finishReason: response.finishReason,
      tokensUsed: response.tokensUsed,
      modelId: response.modelId,
      memoryCandidates: response.memoryCandidates,
    }
  } catch (error) {
    if (signal.aborted) return { content: '', finishReason: 'cancelled' }

    const message = error instanceof Error ? error.message : 'Online AI is unavailable.'
    if (!options.fallbackContext) {
      return {
        content: `Online AI is unavailable (${message}). Please try again when the connection is back.`,
        finishReason: 'error',
      }
    }

    const notice = `Online AI is unavailable, so I'm switching to my built-in offline help.\n\n`
    options.onChunk?.('', notice)
    try {
      const result = await generateOffline({
        ...options,
        onChunk: (chunk, full) => options.onChunk?.(chunk, `${notice}${full}`),
      }, signal)
      return {
        ...result,
        content: `${notice}${result.content}`,
        finishReason: signal.aborted ? 'cancelled' : result.finishReason,
      }
    } catch (fallbackError) {
      return {
        content: `Online AI is unavailable (${message}), and offline help failed: ${fallbackError instanceof Error ? fallbackError.message : 'Unknown error'}`,
        finishReason: 'error',
      }
    }
  } finally {
    cleanup()
  }
}
