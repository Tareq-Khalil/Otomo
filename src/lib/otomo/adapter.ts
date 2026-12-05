/**
 * Abstract Model Adapter Interface for Otomo-chan
 *
 * Keeps the Otomo UI, personality engine, memory engine, and skill dispatcher
 * completely decoupled from any specific inference runtime or model weights.
 */

export type AdapterLifecycleStatus =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'loading'
  | 'ready'
  | 'unavailable'
  | 'unloaded'
  | 'unsupported'
  | 'error'

export interface ModelVersionDescriptor {
  modelId: string
  displayName: string
  runtime: 'otomo_gateway' | 'webgpu' | 'wasm_cpu' | 'offline_rules' | string
  version: string
  quantization?: string
  supportsStreaming: boolean
  supportsUnload: boolean
}

export interface AdapterStatus {
  status: AdapterLifecycleStatus
  available: boolean
  progress: number // 0-100
  message: string
  model: ModelVersionDescriptor
}

export interface AdapterMessage {
  role: 'user' | 'assistant' | 'system'
  content: string
}

export interface AdapterGenerateRequest {
  messages: AdapterMessage[]
  systemPrompt?: string
  modelId?: string
  temperature?: number
  topP?: number
  maxTokens?: number
  signal?: AbortSignal
  onChunk?: (delta: string, fullText: string) => void
}

export interface AdapterGenerateResult {
  content: string
  finishReason: 'stop' | 'length' | 'cancelled' | 'error'
  modelId: string
  tokensUsed?: number
  memoryCandidates?: Array<{ category: string; content: string; importance: number }>
}

export interface ModelAdapter {
  readonly id: string
  initialize(modelId?: string): Promise<AdapterStatus>
  getStatus(): Promise<AdapterStatus>
  generate(request: AdapterGenerateRequest): Promise<AdapterGenerateResult>
  stream(request: AdapterGenerateRequest): AsyncIterable<string>
  unload(): Promise<AdapterStatus>
  getVersionInfo(): ModelVersionDescriptor
}
