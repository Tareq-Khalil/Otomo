import { useState, useEffect } from 'react'
import { motion } from 'motion/react'
import { Sparkles, Plus, Copy, Trash2, Check, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  listPersonalityProfiles,
  getActivePersonality,
  setActivePersonalityId,
  savePersonalityProfile,
  duplicatePersonalityProfile,
  deletePersonalityProfile,
} from '@/lib/otomo/personality'
import type { PersonalityMode, PersonalityProfile } from '@/lib/types'

interface PersonalityModalProps {
  open: boolean
  owner: string
  onClose: () => void
  onChanged?: (active: PersonalityProfile) => void
}

export function PersonalityModal({ open, owner, onClose, onChanged }: PersonalityModalProps) {
  const [profiles, setProfiles] = useState<PersonalityProfile[]>([])
  const [activeId, setActiveId] = useState<string>('')
  const [editing, setEditing] = useState<PersonalityProfile | null>(null)
  const [traitsText, setTraitsText] = useState('')

  const reload = () => {
    const list = listPersonalityProfiles(owner)
    const active = getActivePersonality(owner)
    setProfiles(list)
    setActiveId(active.id)
    onChanged?.(active)
  }

  useEffect(() => {
    if (open) {
      reload()
      setEditing(null)
    }
  }, [open, owner])

  if (!open) return null

  const startEdit = (profile: PersonalityProfile) => {
    setEditing({ ...profile })
    setTraitsText(profile.personalityTraits.join(', '))
  }

  const startNew = () => {
    const now = Date.now()
    const draft: PersonalityProfile = {
      id: '',
      owner,
      name: 'Custom Persona',
      mode: 'custom',
      characterDescription: 'Tailored study companion for my workflow.',
      personalityTraits: ['focused', 'clear', 'encouraging'],
      communicationStyle: 'clear, direct, supportive',
      formality: 50,
      humor: 35,
      friendliness: 80,
      proactiveness: 70,
      responseLength: 'balanced',
      emojiUsage: 'minimal',
      languagePreferences: 'en',
      systemInstructions: '',
      isDefault: false,
      createdAt: now,
      updatedAt: now,
    }
    startEdit(draft)
  }

  const handleSelect = (id: string) => {
    setActivePersonalityId(owner, id)
    reload()
  }

  const handleDuplicate = (id: string) => {
    const dup = duplicatePersonalityProfile(owner, id)
    if (dup) {
      setActivePersonalityId(owner, dup.id)
      reload()
      startEdit(dup)
    }
  }

  const handleDelete = (id: string) => {
    deletePersonalityProfile(owner, id)
    if (editing?.id === id) setEditing(null)
    reload()
  }

  const handleSave = () => {
    if (!editing || !editing.name.trim()) return
    const saved = savePersonalityProfile(owner, {
      ...editing,
      id: editing.id || undefined,
      name: editing.name.trim(),
      personalityTraits: traitsText
        .split(',')
        .map(t => t.trim())
        .filter(Boolean)
        .slice(0, 12),
    })
    setActivePersonalityId(owner, saved.id)
    setEditing(null)
    reload()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-line bg-surface text-ink shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-accent/20 bg-accent/10 text-accent">
              <Sparkles size={16} />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold leading-tight">Otomo-chan Personalities</h2>
              <p className="label !text-[9px]">Switch modes or customize tone independently of any model</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close personality manager"
            className="rounded-full p-1.5 text-mute transition-colors hover:bg-bg hover:text-ink"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {editing ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="label mb-1 block">Profile Name</label>
                  <input
                    type="text"
                    value={editing.name}
                    onChange={e => setEditing({ ...editing, name: e.target.value })}
                    className="h-10 w-full rounded-xl border border-line bg-bg px-3 text-sm focus:border-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label className="label mb-1 block">Mode</label>
                  <select
                    value={editing.mode}
                    onChange={e => setEditing({ ...editing, mode: e.target.value as PersonalityMode })}
                    className="h-10 w-full rounded-xl border border-line bg-bg px-3 font-mono text-xs"
                  >
                    <option value="casual">Casual Mode</option>
                    <option value="study">Study Mode</option>
                    <option value="professional">Professional Mode</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="label mb-1 block">Character Description</label>
                <input
                  type="text"
                  value={editing.characterDescription}
                  onChange={e => setEditing({ ...editing, characterDescription: e.target.value })}
                  className="h-10 w-full rounded-xl border border-line bg-bg px-3 text-xs focus:border-accent focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="label mb-1 block">Traits (comma-separated)</label>
                  <input
                    type="text"
                    value={traitsText}
                    onChange={e => setTraitsText(e.target.value)}
                    placeholder="composed, patient, witty"
                    className="h-10 w-full rounded-xl border border-line bg-bg px-3 text-xs focus:border-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label className="label mb-1 block">Communication Style</label>
                  <input
                    type="text"
                    value={editing.communicationStyle}
                    onChange={e => setEditing({ ...editing, communicationStyle: e.target.value })}
                    className="h-10 w-full rounded-xl border border-line bg-bg px-3 text-xs focus:border-accent focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { key: 'friendliness', label: 'Friendliness' },
                  { key: 'formality', label: 'Formality' },
                  { key: 'humor', label: 'Humor' },
                  { key: 'proactiveness', label: 'Proactiveness' },
                ].map(item => {
                  const val = editing[item.key as keyof PersonalityProfile] as number
                  return (
                    <div key={item.key} className="rounded-xl border border-line bg-bg p-2.5">
                      <div className="flex justify-between font-mono text-[10px]">
                        <span>{item.label}</span>
                        <span className="text-accent">{val}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={val}
                        onChange={e => setEditing({ ...editing, [item.key]: Number(e.target.value) })}
                        className="mt-1.5 w-full accent-accent"
                      />
                    </div>
                  )
                })}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="label mb-1 block">Response Length</label>
                  <select
                    value={editing.responseLength}
                    onChange={e => setEditing({ ...editing, responseLength: e.target.value as PersonalityProfile['responseLength'] })}
                    className="h-9 w-full rounded-xl border border-line bg-bg px-2.5 font-mono text-xs"
                  >
                    <option value="concise">Concise</option>
                    <option value="balanced">Balanced</option>
                    <option value="detailed">Detailed</option>
                  </select>
                </div>
                <div>
                  <label className="label mb-1 block">Emoji Usage</label>
                  <select
                    value={editing.emojiUsage}
                    onChange={e => setEditing({ ...editing, emojiUsage: e.target.value as PersonalityProfile['emojiUsage'] })}
                    className="h-9 w-full rounded-xl border border-line bg-bg px-2.5 font-mono text-xs"
                  >
                    <option value="none">None</option>
                    <option value="minimal">Minimal</option>
                    <option value="moderate">Moderate</option>
                    <option value="expressive">Expressive</option>
                  </select>
                </div>
                <div>
                  <label className="label mb-1 block">Language Preference</label>
                  <input
                    type="text"
                    value={editing.languagePreferences}
                    onChange={e => setEditing({ ...editing, languagePreferences: e.target.value })}
                    placeholder="en, ar, ja"
                    className="h-9 w-full rounded-xl border border-line bg-bg px-2.5 font-mono text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="label mb-1 block">System Instructions</label>
                <textarea
                  rows={3}
                  value={editing.systemInstructions}
                  onChange={e => setEditing({ ...editing, systemInstructions: e.target.value })}
                  className="w-full rounded-xl border border-line bg-bg p-3 text-xs font-mono leading-relaxed focus:border-accent focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <Button variant="accent" size="sm" onClick={handleSave}>
                  <Check size={13} /> Save Profile
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {profiles.map(profile => {
                const isActive = profile.id === activeId
                return (
                  <div
                    key={profile.id}
                    className={`rounded-2xl border p-4 transition-colors ${isActive ? 'border-accent bg-accent/5' : 'border-line bg-bg/50'}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-sm font-semibold">{profile.name}</h3>
                          <span className="rounded-full border border-line bg-surface px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-mute">
                            {profile.mode}
                          </span>
                          {isActive && (
                            <span className="rounded-full bg-accent px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-white">
                              Active
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-mute">{profile.characterDescription}</p>
                        <p className="font-mono text-[10px] text-mute">
                          Formality {profile.formality}% · Humor {profile.humor}% · Friendliness {profile.friendliness}% · {profile.responseLength}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {!isActive && (
                          <Button size="sm" variant="accent" onClick={() => handleSelect(profile.id)}>
                            Activate
                          </Button>
                        )}
                        <Button size="sm" variant="line" onClick={() => startEdit(profile)}>
                          Edit
                        </Button>
                        <button
                          type="button"
                          onClick={() => handleDuplicate(profile.id)}
                          title="Duplicate profile"
                          aria-label="Duplicate profile"
                          className="rounded-lg p-2 text-mute hover:bg-surface hover:text-ink"
                        >
                          <Copy size={13} />
                        </button>
                        {profiles.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDelete(profile.id)}
                            title="Delete profile"
                            aria-label="Delete profile"
                            className="rounded-lg p-2 text-mute hover:bg-surface hover:text-accent"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}

              <button
                type="button"
                onClick={startNew}
                className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-line p-3 font-mono text-xs text-mute transition-colors hover:border-accent hover:text-ink"
              >
                <Plus size={14} /> Create Custom Personality Profile
              </button>
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-line bg-bg/50 px-6 py-3">
          <Button size="sm" variant="line" onClick={onClose}>
            Done
          </Button>
        </div>
      </motion.div>
    </div>
  )
}
