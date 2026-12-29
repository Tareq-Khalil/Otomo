import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { CalendarOff, ChevronLeft, ChevronRight, GraduationCap, MapPin, Pencil, Plus, Trash2 } from 'lucide-react'
import { Head } from '@/components/Head'
import { Ticket } from '@/components/Ticket'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/ui/dialog'
import { eventsOn, info, type Row } from '@/lib/schedule'
import { useApp } from '@/lib/store'
import { addDays, clock, iso, mins, weekStart } from '@/lib/time'
import { cn } from '@/lib/utils'
import { DayTasks } from '@/components/DayTasks'
import { useEvents, createEvent, updateEvent, removeEvent, type EventRec } from '@/lib/events'
import { useExams, getAcademicPeriod, getExamsForDate, FALL_2026_FINALS_PERIOD, FALL_2026_VACATION_PERIOD } from '@/lib/exams'
import type { View } from '@/App'

export function Schedule({ go }: { go: (v: View) => void }) {
  const { s, set, data } = useApp()
  const [sel, setSel] = useState(() => new Date())
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<EventRec | null>(null)
  const [detail, setDetail] = useState<Row | null>(null)

  // Load IndexedDB events & Exam Schedule for student's faculty & level
  const { events: dbEvents } = useEvents()
  const { examData } = useExams(s.faculty || 'foe', s.level || 1)

  const ws = weekStart(sel)
  const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i))
  const evs = eventsOn(s, data, sel, dbEvents, examData)
  const today = iso(new Date())
  const selIso = iso(sel)
  const period = getAcademicPeriod(examData, selIso)
  const inMidterm = period === 'midterm'
  const inFinals = period === 'finals'
  const inVacation = period === 'vacation'
  const isExamPeriod = inMidterm || inFinals
  const fmtRange = (r: { start: string; end: string }) => {
    const fmt = (d: string) => {
      const [y, m, day] = d.split('-').map(Number)
      return new Date(y, m - 1, day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
    }
    return `${fmt(r.start)} – ${fmt(r.end)}, ${r.end.slice(0, 4)}`
  }
  const finalsLabel = fmtRange(examData?.finalsPeriod ?? FALL_2026_FINALS_PERIOD)
  const vacationLabel = fmtRange(examData?.vacationPeriod ?? FALL_2026_VACATION_PERIOD)

  const headerLabel = evs.length
    ? `${evs.length} ${
        evs.length > 1
          ? isExamPeriod ? 'exams & events' : inVacation ? 'events' : 'classes'
          : isExamPeriod ? 'exam/event' : inVacation ? 'event' : 'class'
      } · ${clock(evs[0].start)} – ${clock(
        evs.reduce((a, e) => (mins(e.end) > mins(a) ? e.end : a), evs[0].end)
      )}`
    : isExamPeriod
    ? 'No exams today'
    : inVacation
    ? 'No personal events'
    : 'No classes'

  const emptyLabel = isExamPeriod
    ? 'No examination scheduled for this day.'
    : inVacation
    ? 'End-of-term vacation · Add personal events anytime.'
    : 'Free day · No classes scheduled.'

  return (
    <>
      <Head kicker={sel.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })} title="This week." jp="今週" />

      {/* Week Navigator */}
      <div className="mb-4 flex items-center gap-1">
        <Button variant="ghost" size="icon" aria-label="Previous week" onClick={() => setSel(addDays(sel, -7))}>
          <ChevronLeft size={18} />
        </Button>
        <div className="grid flex-1 grid-cols-7 gap-1">
          {days.map(d => {
            const dIso = iso(d)
            const on = dIso === selIso
            const dayExams = getExamsForDate(examData, dIso)
            const hasExam = dayExams.length > 0
            return (
              <button
                key={dIso}
                onClick={() => setSel(d)}
                className="relative grid place-items-center rounded-md py-2"
              >
                {on && (
                  <motion.span
                    layoutId="day"
                    className="absolute inset-0 rounded-md bg-ink"
                    transition={{ type: 'spring', stiffness: 500, damping: 34 }}
                  />
                )}
                <span className={cn('label relative !text-[9px]', on && '!text-bg/70')}>
                  {d.toLocaleDateString('en', { weekday: 'short' })}
                </span>
                <b className={cn('relative font-display text-lg', on ? 'text-bg' : dIso === today && 'text-accent')}>
                  {d.getDate()}
                </b>
                {hasExam && (
                  <span className={cn('absolute -bottom-1 h-1.5 w-1.5 rounded-full', on ? 'bg-gold' : 'bg-gold/90')} />
                )}
              </button>
            )
          })}
        </div>
        <Button variant="ghost" size="icon" aria-label="Next week" onClick={() => setSel(addDays(sel, 7))}>
          <ChevronRight size={18} />
        </Button>
      </div>

      {/* Period notice banners */}
      {inMidterm && (
        <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-gold/40 bg-gold/10 p-3 text-xs text-ink">
          <GraduationCap size={18} className="shrink-0 text-gold" />
          <div className="min-w-0">
            <span className="font-semibold block text-gold">Midterm Examination Week (No Regular Classes)</span>
            <span className="text-[11px] text-mute">
              Exam halls are in Building 18. Rooms are personalized based on your student code ({s.code || 'Not set'}).
            </span>
          </div>
        </div>
      )}

      {inFinals && (
        <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-gold/40 bg-gold/10 p-3 text-xs text-ink">
          <GraduationCap size={18} className="shrink-0 text-gold" />
          <div className="min-w-0">
            <span className="font-semibold block text-gold">Final Examination Period (No Regular Classes)</span>
            <span className="text-[11px] text-mute">
              {finalsLabel} · Rooms are assigned by your student code ({s.code || 'Not set'}). Personal events stay active.
            </span>
          </div>
        </div>
      )}

      {inVacation && (
        <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-line bg-surface/60 p-3 text-xs text-ink">
          <CalendarOff size={18} className="shrink-0 text-mute" />
          <div className="min-w-0">
            <span className="font-semibold block text-ink">End-of-Term Vacation</span>
            <span className="text-[11px] text-mute">
              {vacationLabel} · Regular classes resume next term. Your personal events remain fully available.
            </span>
          </div>
        </div>
      )}

      {/* Header bar */}
      <div className="mb-4 flex items-center justify-between">
        <p className="label">{headerLabel}</p>
        <Button variant="line" size="sm" onClick={() => { setEditing(null); setAdding(true) }}>
          <Plus size={14} /> Event
        </Button>
      </div>

      {/* Tickets List */}
      <div className="grid gap-3 md:grid-cols-2">
        {evs.map((e, i) => (
          <Ticket
            key={e.ownEventId ?? e.own?.id ?? `${selIso}-${e.course}-${e.start}-${i}`}
            e={e}
            i={i}
            onClick={() => setDetail(e)}
          />
        ))}
        {evs.length === 0 && (
          <div className="col-span-full py-8 text-center rounded-2xl border border-line/60 bg-surface/30">
            <p className="label">{emptyLabel}</p>
          </div>
        )}
      </div>

      <DayTasks date={selIso} go={go} />

      <EventForm
        open={adding}
        onClose={() => { setAdding(false); setEditing(null) }}
        date={selIso}
        editing={editing}
      />

      {/* Event Details Sheet */}
      <Sheet
        open={!!detail}
        onOpenChange={o => !o && setDetail(null)}
        title={
          detail
            ? detail.isExam
              ? `${detail.course} ${detail.examKind === 'final' ? 'Final' : 'Midterm'} Exam`
              : detail.own || detail.ownEventId
              ? detail.course
              : info(data, detail.course).name
            : ''
        }
      >
        {detail && (
          <>
            <dl className="space-y-3 pt-1">
              {([
                ...(detail.date ? [['Date', detail.date] as const] : []),
                ['Time', `${clock(detail.start)} – ${clock(detail.end)}`] as const,
                ['Type', detail.title] as const,
                ...(detail.subtitle ? [['Details', detail.subtitle] as const] : []),
                ['Room / Hall', detail.room || 'Not announced yet'] as const,
                ['Staff / Instructor', detail.staff || 'Not listed yet'] as const
              ]).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-6 border-b border-line pb-2">
                  <dt className="label">{k}</dt>
                  <dd className="text-right text-sm text-ink">{v}</dd>
                </div>
              ))}

              {detail.isExam && (
                <div className="rounded-xl border border-gold/30 bg-gold/5 p-3 mt-3 text-xs text-mute space-y-1">
                  <p className="text-ink font-medium flex items-center gap-1.5">
                    <MapPin size={14} className="text-gold" /> Examination Location: Building {detail.examBuilding || '18'}
                  </p>
                  <p>
                    Your room was determined by your student code:{' '}
                    <span className="font-mono text-ink font-semibold">{s.code || 'None'}</span>.
                  </p>
                  {detail.examNotes && (
                    <p className="text-[11px] text-ink/80">{detail.examNotes}</p>
                  )}
                  <p className="text-[11px]">
                    Be present 15 minutes before {clock(detail.start)} with your university ID card.
                  </p>
                </div>
              )}
            </dl>

            {detail.ownEventId && (
              <div className="mt-5 grid grid-cols-2 gap-2.5">
                <Button
                  variant="line"
                  className="w-full"
                  onClick={() => {
                    const rec = dbEvents.find(ev => ev.id === detail.ownEventId)
                    if (!rec) return
                    setDetail(null)
                    setEditing(rec)
                    setAdding(true)
                  }}
                >
                  <Pencil size={14} className="mr-1.5" /> Edit
                </Button>
                <Button
                  variant="line"
                  className="w-full text-accent hover:bg-accent/10"
                  onClick={async () => {
                    await removeEvent(detail.ownEventId!)
                    setDetail(null)
                  }}
                >
                  <Trash2 size={14} className="mr-1.5" /> Delete
                </Button>
              </div>
            )}

            {detail.own && (
              <Button
                variant="line"
                className="mt-5 w-full text-accent hover:bg-accent/10"
                onClick={() => {
                  set({ mine: s.mine.filter(m => m.id !== detail.own!.id) })
                  setDetail(null)
                }}
              >
                <Trash2 size={14} className="mr-1.5" /> Delete personal event
              </Button>
            )}
          </>
        )}
      </Sheet>
    </>
  )
}

function EventForm({
  open,
  onClose,
  date,
  editing
}: {
  open: boolean
  onClose: () => void
  date: string
  editing: EventRec | null
}) {
  const [f, setF] = useState({ course: '', date, start: '14:00', end: '15:00' })
  useEffect(() => {
    if (!open) return
    if (editing) {
      setF({ course: editing.title, date: editing.date, start: editing.startTime, end: editing.endTime })
    } else {
      setF({ course: '', date, start: '14:00', end: '15:00' })
    }
  }, [open, date, editing])
  const bad = !f.course.trim() || mins(f.end) <= mins(f.start)
  const field = 'mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 text-base text-ink'

  const handleSave = async () => {
    if (bad) return
    if (editing) {
      await updateEvent(editing.id, {
        title: f.course.trim(),
        date: f.date,
        startTime: f.start,
        endTime: f.end
      })
    } else {
      await createEvent({
        title: f.course.trim(),
        date: f.date,
        startTime: f.start,
        endTime: f.end
      })
    }
    setF(x => ({ ...x, course: '' }))
    onClose()
  }

  return (
    <Sheet
      open={open}
      onOpenChange={o => {
        if (!o) onClose()
      }}
      title={editing ? 'Edit Personal Event' : 'New Personal Event'}
    >
      <div className="space-y-3 pt-1">
        <label className="label block">
          Title
          <input
            className={field}
            maxLength={60}
            placeholder="e.g. Study Group, Lab Prep, Project Meeting"
            value={f.course}
            onChange={e => setF({ ...f, course: e.target.value })}
          />
        </label>
        <label className="label block">
          Date
          <input
            type="date"
            className={field}
            value={f.date}
            onChange={e => setF({ ...f, date: e.target.value })}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="label block">
            Start
            <input
              type="time"
              className={field}
              value={f.start}
              onChange={e => setF({ ...f, start: e.target.value })}
            />
          </label>
          <label className="label block">
            End
            <input
              type="time"
              className={field}
              value={f.end}
              onChange={e => setF({ ...f, end: e.target.value })}
            />
          </label>
        </div>
        <p className="label">Saved locally &amp; synced across devices when signed in</p>
        <Button
          variant="accent"
          className="w-full"
          disabled={bad}
          onClick={handleSave}
        >
          {editing ? 'Save changes' : 'Add to schedule'}
        </Button>
      </div>
    </Sheet>
  )
}
