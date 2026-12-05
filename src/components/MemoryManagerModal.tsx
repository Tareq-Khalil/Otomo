import { useState, useEffect } from 'react'
import { motion } from 'motion/react'
import {
  Brain,
  Trash2,
  Edit2,
  Check,
  X,
  Plus,
  ShieldCheck,
  Eye,
  EyeOff,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  listMemories,
  createMemory,
  updateMemory,
  deleteMemory,
  deleteAllMemories,
  toggleMemory,
  approveMemory,
  rejectMemory,
  normalizeMemoryCategory,
  formatMemoryCategoryLabel,
  CANONICAL_MEMORY_CATEGORIES,
  type CanonicalMemoryCategory,
} from '@/lib/otomo/memory'
import type { StudentMemory } from '@/lib/types'

interface MemoryManagerModalProps {
  open: boolean
  owner: string
  onClose: () => void
}

export function MemoryManagerModal({ open, owner, onClose }: MemoryManagerModalProps) {
  const [memories, setMemories] = useState<StudentMemory[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<CanonicalMemoryCategory | 'all'>('all')

  const [newContent, setNewContent] = useState('')
  const [newCategory, setNewCategory] = useState<CanonicalMemoryCategory>('preferences')
  const [isAdding, setIsAdding] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editContent, setEditContent] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)

  useEffect(() => {
    if (open) {
      void load()
    }
  }, [open, owner])

  const load = async () => {
    setLoading(true)
    try {
      const items = await listMemories(owner)
      setMemories(items)
    } finally {
      setLoading(false)
    }
  }

  const handleToggle = async (id: string) => {
    await toggleMemory(id)
    await load()
  }

  const handleApprove = async (id: string) => {
    await approveMemory(id)
    await load()
  }

  const handleReject = async (id: string) => {
    await rejectMemory(id)
    await deleteMemory(id)
    await load()
  }

  const handleDelete = async (id: string) => {
    await deleteMemory(id)
    await load()
  }

  const handleDeleteAll = async () => {
    if (!confirmClear) {
      setConfirmClear(true)
      return
    }
    await deleteAllMemories(owner)
    setConfirmClear(false)
    await load()
  }

  const handleSaveEdit = async (id: string) => {
    if (!editContent.trim()) return
    await updateMemory(id, { content: editContent.trim() })
    setEditingId(null)
    await load()
  }

  const handleCreate = async () => {
    if (!newContent.trim()) return
    await createMemory(owner, newCategory, newContent.trim(), 4, { approvalStatus: 'approved' })
    setNewContent('')
    setIsAdding(false)
    await load()
  }

  if (!open) return null

  const pending = memories.filter(m => m.approvalStatus === 'pending')
  const approvedOrLegacy = memories.filter(m => m.approvalStatus !== 'pending' && m.approvalStatus !== 'rejected')
  const filtered =
    filter === 'all'
      ? approvedOrLegacy
      : approvedOrLegacy.filter(m => normalizeMemoryCategory(m.category) === filter)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 10 }}
        className="relative flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-line bg-surface text-ink shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-accent/20 bg-accent/10 text-accent">
              <Brain size={18} />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold leading-tight">Otomo-chan's Memory</h2>
              <p className="label !text-[9px]">You approve, edit, or delete everything she remembers</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-mute transition-colors hover:bg-bg hover:text-ink"
            title="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Privacy Note */}
        <div className="flex items-center gap-2 border-b border-line bg-bg/60 px-6 py-2.5 text-[11px] text-mute">
          <ShieldCheck size={14} className="shrink-0 text-emerald-500" />
          <span>
            Stored on this device. Approved memories are only sent to your configured Otomo backend when using cloud inference — never to third-party AI APIs.
          </span>
        </div>

        {/* Category Filters */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-line px-6 py-2 text-xs">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`shrink-0 rounded-full px-3 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors ${filter === 'all' ? 'bg-accent font-semibold text-white' : 'bg-bg text-mute hover:text-ink'}`}
          >
            All
          </button>
          {CANONICAL_MEMORY_CATEGORIES.map(cat => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`shrink-0 rounded-full px-3 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors ${filter === cat ? 'bg-accent font-semibold text-white' : 'bg-bg text-mute hover:text-ink'}`}
            >
              {formatMemoryCategoryLabel(cat)}
            </button>
          ))}
        </div>

        {/* List Body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-6">
          {/* Pending Approval Queue */}
          {pending.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-accent/30 bg-accent/5 p-3.5">
              <div className="flex items-center justify-between">
                <span className="label !text-accent font-semibold">
                  Pending Your Approval ({pending.length})
                </span>
                <span className="text-[10px] text-mute">Not active until approved</span>
              </div>
              {pending.map(mem => (
                <div key={mem.id} className="flex items-start justify-between gap-2 rounded-xl border border-line bg-surface p-2.5">
                  <div className="min-w-0 flex-1">
                    <span className="label !text-[9px] !text-accent">{formatMemoryCategoryLabel(mem.category)}</span>
                    <p className="mt-0.5 text-xs text-ink">{mem.content}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button size="sm" variant="accent" onClick={() => void handleApprove(mem.id)}>
                      <Check size={12} /> Approve
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void handleReject(mem.id)}>
                      <X size={12} />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {loading ? (
            <p className="py-8 text-center font-mono text-xs text-mute">Loading memories...</p>
          ) : filtered.length === 0 ? (
            <div className="space-y-2 py-8 text-center text-mute">
              <Brain size={24} className="mx-auto opacity-40" />
              <p className="text-xs">No approved memories in this category yet.</p>
              <p className="text-[11px] text-mute">
                Suggested memories appear for your approval, or you can add one manually below.
              </p>
            </div>
          ) : (
            filtered.map(mem => (
              <div
                key={mem.id}
                className={`group rounded-2xl border p-3.5 transition-colors ${mem.isActive ? 'border-line bg-surface' : 'border-line/60 bg-bg/40 opacity-60'}`}
              >
                {editingId === mem.id ? (
                  <div className="space-y-2">
                    <textarea
                      value={editContent}
                      onChange={e => setEditContent(e.target.value)}
                      rows={2}
                      className="w-full rounded-xl border border-line bg-bg p-2 text-xs focus:border-accent focus:outline-none"
                    />
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                        Cancel
                      </Button>
                      <Button size="sm" variant="accent" onClick={() => void handleSaveEdit(mem.id)}>
                        <Check size={12} /> Save
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="label !text-accent font-semibold">
                          {formatMemoryCategoryLabel(mem.category)}
                        </span>
                        <span className="text-[10px] text-mute">
                          Importance {mem.importance}/5 · {new Date(mem.updatedAt).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-ink">{mem.content}</p>
                    </div>
                    <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => void handleToggle(mem.id)}
                        title={mem.isActive ? 'Disable memory' : 'Enable memory'}
                        className="rounded-lg p-1.5 text-mute hover:bg-bg hover:text-ink"
                      >
                        {mem.isActive ? <Eye size={14} /> : <EyeOff size={14} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(mem.id)
                          setEditContent(mem.content)
                        }}
                        title="Edit memory"
                        className="rounded-lg p-1.5 text-mute hover:bg-bg hover:text-ink"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(mem.id)}
                        title="Delete memory"
                        className="rounded-lg p-1.5 text-mute hover:bg-bg hover:text-accent"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}

          {/* Manual Add Memory Section */}
          {isAdding ? (
            <div className="space-y-3 rounded-2xl border border-accent/30 bg-accent/5 p-4">
              <h4 className="font-mono text-xs font-semibold uppercase tracking-wider text-accent">
                Add Custom Memory
              </h4>
              <div className="flex flex-col gap-2 sm:flex-row">
                <select
                  value={newCategory}
                  onChange={e => setNewCategory(e.target.value as CanonicalMemoryCategory)}
                  className="h-9 rounded-xl border border-line bg-surface px-2 font-mono text-xs"
                >
                  {CANONICAL_MEMORY_CATEGORIES.map(cat => (
                    <option key={cat} value={cat}>
                      {formatMemoryCategoryLabel(cat)}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="e.g. Prefers concise calculus explanations with examples"
                  value={newContent}
                  onChange={e => setNewContent(e.target.value)}
                  className="h-9 flex-1 rounded-xl border border-line bg-surface px-3 text-xs focus:border-accent focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setIsAdding(false)}>
                  Cancel
                </Button>
                <Button size="sm" variant="accent" onClick={() => void handleCreate()}>
                  <Plus size={12} /> Add Memory
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setIsAdding(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-line p-3 font-mono text-xs text-mute transition-colors hover:border-accent hover:text-ink"
            >
              <Plus size={14} /> Add new memory trait
            </button>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-line bg-bg/50 px-6 py-3.5">
          {confirmClear ? (
            <div className="flex items-center gap-2">
              <Button size="sm" variant="accent" onClick={() => void handleDeleteAll()}>
                Confirm clear
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmClear(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void handleDeleteAll()}
              className="!text-accent hover:bg-accent/10"
              disabled={memories.length === 0}
            >
              Clear All Memories
            </Button>
          )}
          <Button size="sm" variant="line" onClick={onClose}>
            Done
          </Button>
        </div>
      </motion.div>
    </div>
  )
}
