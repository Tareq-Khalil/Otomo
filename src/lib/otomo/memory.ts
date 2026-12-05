/**
 * Otomo-chan Long-Term Student Memory Manager
 *
 * Responsible for:
 * - Storing, retrieving, approving, editing, and deleting student memories in IndexedDB
 * - Extracting candidate memories WITHOUT silently persisting them as permanent truth
 * - Supporting all memory categories (Profile, Preferences, Projects, Goals, Important facts, Conversation summaries)
 * - Consolidating and deduplicating memories
 * - Optional RLS-protected sync to Supabase `ai_memories`
 */

import { run as idbRun } from '@/lib/db'
import type { StudentMemory, MemoryCategory, MemoryApprovalStatus } from '@/lib/types'

const uid = () => crypto.randomUUID()

export const CANONICAL_MEMORY_CATEGORIES = [
  'profile',
  'preferences',
  'projects',
  'goals',
  'important_facts',
  'conversation_summaries',
] as const

export type CanonicalMemoryCategory = (typeof CANONICAL_MEMORY_CATEGORIES)[number]

export function normalizeMemoryCategory(category: MemoryCategory): CanonicalMemoryCategory {
  switch (category) {
    case 'preference':
    case 'preferences':
      return 'preferences'
    case 'academic':
    case 'profile':
      return 'profile'
    case 'project':
    case 'projects':
      return 'projects'
    case 'goal':
    case 'goals':
      return 'goals'
    case 'conversation_summaries':
      return 'conversation_summaries'
    case 'fact':
    case 'important_facts':
    default:
      return 'important_facts'
  }
}

export function formatMemoryCategoryLabel(category: MemoryCategory): string {
  const norm = normalizeMemoryCategory(category)
  switch (norm) {
    case 'profile':
      return 'Profile'
    case 'preferences':
      return 'Preferences'
    case 'projects':
      return 'Projects'
    case 'goals':
      return 'Goals'
    case 'important_facts':
      return 'Important Facts'
    case 'conversation_summaries':
      return 'Conversation Summaries'
  }
}

// ─── CRUD Operations ───────────────────────────────────────────────────────

export async function createMemory(
  owner: string,
  category: MemoryCategory,
  content: string,
  importance: number = 3,
  options?: {
    approvalStatus?: MemoryApprovalStatus
    sourceConversationId?: string
  }
): Promise<StudentMemory> {
  const approvalStatus: MemoryApprovalStatus = options?.approvalStatus ?? 'approved'
  const memory: StudentMemory = {
    id: uid(),
    owner,
    category: normalizeMemoryCategory(category),
    content: content.trim(),
    importance: Math.max(1, Math.min(5, importance)),
    isActive: approvalStatus === 'approved',
    approvalStatus,
    sourceConversationId: options?.sourceConversationId,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }

  await idbRun(['memories'], 'readwrite', t => t.objectStore('memories').add(memory))
  return memory
}

/**
 * Proposes a memory candidate awaiting explicit user approval.
 * Never activates or injects into AI context until approved.
 */
export async function proposeMemory(
  owner: string,
  category: MemoryCategory,
  content: string,
  importance: number = 3,
  sourceConversationId?: string
): Promise<StudentMemory> {
  const existing = await listMemories(owner)
  const normalized = content.trim().toLowerCase().replace(/\s+/g, ' ')
  const dup = existing.find(
    m => m.content.trim().toLowerCase().replace(/\s+/g, ' ') === normalized && m.approvalStatus !== 'rejected'
  )
  if (dup) return dup

  return createMemory(owner, category, content, importance, {
    approvalStatus: 'pending',
    sourceConversationId,
  })
}

export async function approveMemory(id: string): Promise<void> {
  await updateMemory(id, { approvalStatus: 'approved', isActive: true })
}

export async function rejectMemory(id: string): Promise<void> {
  await updateMemory(id, { approvalStatus: 'rejected', isActive: false })
}

export async function getMemory(id: string): Promise<StudentMemory | undefined> {
  return idbRun<StudentMemory | undefined>(['memories'], 'readonly', t => t.objectStore('memories').get(id))
}

export async function listMemories(owner?: string): Promise<StudentMemory[]> {
  const all = await idbRun<StudentMemory[]>(['memories'], 'readonly', t => t.objectStore('memories').getAll())
  if (owner) return all.filter(m => m.owner === owner)
  return all
}

export async function listActiveMemories(owner: string): Promise<StudentMemory[]> {
  const all = await listMemories(owner)
  return all
    .filter(m => m.isActive && (m.approvalStatus ?? 'approved') === 'approved')
    .sort((a, b) => b.importance - a.importance)
}

export async function listPendingMemories(owner: string): Promise<StudentMemory[]> {
  const all = await listMemories(owner)
  return all
    .filter(m => m.approvalStatus === 'pending')
    .sort((a, b) => b.createdAt - a.createdAt)
}

export async function listMemoriesByCategory(owner: string, category: MemoryCategory): Promise<StudentMemory[]> {
  const norm = normalizeMemoryCategory(category)
  const all = await listMemories(owner)
  return all.filter(m => normalizeMemoryCategory(m.category) === norm)
}

export async function updateMemory(
  id: string,
  updates: Partial<Pick<StudentMemory, 'content' | 'category' | 'importance' | 'isActive' | 'approvalStatus'>>
): Promise<void> {
  const existing = await getMemory(id)
  if (!existing) throw new Error(`Memory ${id} not found`)

  const updated: StudentMemory = {
    ...existing,
    ...updates,
    category: updates.category ? normalizeMemoryCategory(updates.category) : existing.category,
    updatedAt: Date.now(),
  }

  await idbRun(['memories'], 'readwrite', t => t.objectStore('memories').put(updated))
}

export async function deleteMemory(id: string): Promise<void> {
  await idbRun(['memories'], 'readwrite', t => t.objectStore('memories').delete(id))
}

export async function deleteAllMemories(owner: string): Promise<void> {
  const all = await listMemories(owner)
  await idbRun(['memories'], 'readwrite', t => {
    const store = t.objectStore('memories')
    for (const m of all) store.delete(m.id)
  })
}

export async function toggleMemory(id: string): Promise<boolean> {
  const existing = await getMemory(id)
  if (!existing) throw new Error(`Memory ${id} not found`)
  const newActive = !existing.isActive
  await updateMemory(id, {
    isActive: newActive,
    approvalStatus: newActive && existing.approvalStatus === 'pending' ? 'approved' : existing.approvalStatus,
  })
  return newActive
}

// ─── Memory Extraction (Approval-Gated) ────────────────────────────────────
/**
 * Extracts candidate facts from user messages.
 * Candidates are presented for explicit user approval rather than silently saved.
 */
export function extractMemoryCandidates(
  userMessage: string,
  _assistantResponse: string
): { category: CanonicalMemoryCategory; content: string; importance: number }[] {
  const candidates: { category: CanonicalMemoryCategory; content: string; importance: number }[] = []
  const text = userMessage.trim()
  const lower = text.toLowerCase()

  if (
    lower.includes('i prefer') ||
    lower.includes('i like learning') ||
    lower.includes('explain it like') ||
    lower.includes('i learn better')
  ) {
    candidates.push({
      category: 'preferences',
      content: `Study preference: "${text.slice(0, 200)}"`,
      importance: 3,
    })
  }

  if (
    lower.includes('my major is') ||
    lower.includes("i'm studying") ||
    lower.includes('i am studying') ||
    lower.includes('my favorite subject')
  ) {
    candidates.push({
      category: 'profile',
      content: `Academic profile: "${text.slice(0, 200)}"`,
      importance: 4,
    })
  }

  if (
    lower.includes('my goal is') ||
    lower.includes('i want to achieve') ||
    lower.includes("i'm working towards") ||
    lower.includes('i plan to')
  ) {
    candidates.push({
      category: 'goals',
      content: `Student goal: "${text.slice(0, 200)}"`,
      importance: 4,
    })
  }

  if (
    lower.includes('my project') ||
    lower.includes("i'm building") ||
    lower.includes("i'm working on")
  ) {
    candidates.push({
      category: 'projects',
      content: `Ongoing project: "${text.slice(0, 200)}"`,
      importance: 3,
    })
  }

  if (
    lower.includes('remember that') ||
    lower.includes('please remember') ||
    lower.includes("don't forget")
  ) {
    candidates.push({
      category: 'important_facts',
      content: text.slice(0, 300),
      importance: 5,
    })
  }

  return candidates
}

// ─── Conversation Summarization Helper ─────────────────────────────────────
export function buildConversationSummaryText(
  messages: { role: string; content: string }[],
  title?: string
): string {
  const userTurns = messages.filter(m => m.role === 'user' && m.content.trim())
  if (userTurns.length === 0) return ''
  const topics = userTurns.slice(0, 4).map(m => m.content.trim().slice(0, 80))
  const prefix = title ? `${title}: ` : ''
  return `${prefix}Covered ${userTurns.length} question(s) — ${topics.join(' | ')}`
}

// ─── Memory Consolidation ──────────────────────────────────────────────────
export async function consolidateMemories(owner: string): Promise<{ removed: number }> {
  const all = await listMemories(owner)
  let removed = 0
  const seen = new Map<string, StudentMemory>()

  for (const memory of all) {
    const normalized = memory.content.toLowerCase().trim().replace(/\s+/g, ' ')
    const key = normalized.slice(0, 100)
    const existing = seen.get(key)
    if (existing) {
      if (memory.importance > existing.importance) {
        await deleteMemory(existing.id)
        seen.set(key, memory)
      } else {
        await deleteMemory(memory.id)
      }
      removed++
    } else {
      seen.set(key, memory)
    }
  }

  return { removed }
}

// ─── Export/Import for Backup ──────────────────────────────────────────────
export async function exportMemories(owner: string): Promise<StudentMemory[]> {
  return listMemories(owner)
}

export async function importMemories(memories: StudentMemory[]): Promise<number> {
  let count = 0
  await idbRun(['memories'], 'readwrite', t => {
    const store = t.objectStore('memories')
    for (const m of memories) {
      store.put(m)
      count++
    }
  })
  return count
}

// ─── Statistics ────────────────────────────────────────────────────────────
export async function getMemoryStats(owner: string): Promise<{
  total: number
  active: number
  pending: number
  byCategory: Record<CanonicalMemoryCategory, number>
}> {
  const all = await listMemories(owner)
  const byCategory: Record<CanonicalMemoryCategory, number> = {
    profile: 0,
    preferences: 0,
    projects: 0,
    goals: 0,
    important_facts: 0,
    conversation_summaries: 0,
  }

  for (const m of all) {
    const norm = normalizeMemoryCategory(m.category)
    byCategory[norm] = (byCategory[norm] || 0) + 1
  }

  return {
    total: all.length,
    active: all.filter(m => m.isActive && (m.approvalStatus ?? 'approved') === 'approved').length,
    pending: all.filter(m => m.approvalStatus === 'pending').length,
    byCategory,
  }
}
