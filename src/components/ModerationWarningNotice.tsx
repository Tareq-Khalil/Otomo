import { useEffect, useState } from 'react'
import { AlertTriangle, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getAccessToken, useSync } from '@/lib/sync'
import { acknowledgeWarning, listMyWarnings, type OtomoWarning } from '@/lib/otomo/moderation'

export function ModerationWarningNotice() {
  const sync = useSync()
  const [warning, setWarning] = useState<OtomoWarning | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    setWarning(null)
    setError('')
    if (!sync.signedIn) return () => { active = false }

    const refresh = async () => {
      try {
        const token = await getAccessToken()
        if (!token) throw new Error('Your sign-in session has expired.')
        const warnings = await listMyWarnings(token)
        if (active) {
          setWarning(warnings[0] ?? null)
          setError('')
        }
      } catch (cause) {
        console.error('Could not load account warnings:', cause)
        if (active) setError('Could not load your account notices. Please try again later.')
      }
    }

    void refresh()
    const interval = window.setInterval(() => void refresh(), 60_000)
    const onFocus = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)

    return () => {
      active = false
      window.clearInterval(interval)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [sync.signedIn, sync.email])

  const acknowledge = async () => {
    if (!warning) return
    setSaving(true)
    setError('')
    try {
      const token = await getAccessToken()
      if (!token) throw new Error('Your sign-in session has expired.')
      await acknowledgeWarning(token, warning.id)
      const remaining = await listMyWarnings(token)
      setWarning(remaining[0] ?? null)
    } catch (cause) {
      console.error('Could not acknowledge account warning:', cause)
      setError(cause instanceof Error ? cause.message : 'Could not acknowledge this notice.')
    } finally {
      setSaving(false)
    }
  }

  if (!warning && !error) return null

  return (
    <aside
      role={warning ? 'alert' : 'status'}
      aria-live={warning ? 'assertive' : 'polite'}
      className="fixed inset-x-3 top-3 z-50 mx-auto max-w-xl rounded-2xl border border-gold/35 bg-surface p-4 shadow-lg"
    >
      {warning ? (
        <div className="flex items-start gap-3">
          <AlertTriangle size={18} className="mt-0.5 shrink-0 text-gold" />
          <div className="min-w-0 flex-1">
            <p className="label !text-gold">Account warning · {new Date(warning.created_at).toLocaleDateString()}</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink">{warning.message}</p>
            <Button className="mt-3" size="sm" variant="line" disabled={saving} onClick={() => void acknowledge()}>
              <Check size={14} /> {saving ? 'Saving…' : 'I understand'}
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-mute">{error}</p>
      )}
    </aside>
  )
}
