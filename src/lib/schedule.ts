import type { Data, Ev, Own, State } from './types.ts'
import { iso, mins, addDays } from './time.ts'
import type { EventRec } from './events.ts'
import {
  getExamKind,
  getExamsForDate,
  getExamTime,
  getRoomForCode,
  shouldHideRegularClasses,
  type ExamData,
  type ExamKind
} from './exams.ts'
import { forStudentSection } from './studentSchedule.ts'

export { forStudentSection } from './studentSchedule.ts'

export type Row = Ev & {
  own?: Own
  ownEventId?: string
  date?: string
  isExam?: boolean
  examKind?: ExamKind
  examBuilding?: string
  examNotes?: string
  subtitle?: string | null
}

const GREY = '#8d8675'

export function info(data: Data, label: string) {
  const keys = label
    .split('/')
    .map(p => p.trim().toLowerCase())
    .map(p => Object.keys(data.courses).find(k => k.toLowerCase() === p || data.courses[k].name.toLowerCase() === p))

  if (!keys.length || !keys.every(Boolean)) return { name: label, color: GREY }
  return {
    name: keys.map(k => data.courses[k!].name).join(' / '),
    color: data.courses[keys[0]!].color
  }
}

export const forSection = (data: Data, sec: number): Ev[] => data.schedules[String(sec)] ?? []

export function eventsOn(
  s: State,
  data: Data,
  d: Date,
  dbEvents?: EventRec[],
  examData?: ExamData | null
): Row[] {
  const dIso = iso(d)
  const hideRegular = shouldHideRegularClasses(examData ?? null, dIso)

  // 1. Regular classes: hidden during midterm week, finals period, and post-exam vacation.
  // Historical dates (e.g. Dec 21-27, 2026) and future terms (Feb 2027+) remain intact.
  const regularClasses: Row[] = hideRegular
    ? []
    : forStudentSection(s, data).filter(e => e.day === d.getDay())

  // 2. Official examinations for this date (supports midterms & finals, multiple per day)
  const exams = getExamsForDate(examData ?? null, dIso)
  const examRows: Row[] = exams.map(exam => {
    const kind = getExamKind(exam)
    const { start, end } = getExamTime(examData ?? null, exam)
    const building = exam.building ?? examData?.building ?? '18'
    const assignedRoom = s.code ? getRoomForCode(exam, s.code) : (exam.defaultRoom ?? null)
    const roomStr = assignedRoom
      ? `B${building} · Room ${assignedRoom}`
      : `B${building} · Room by Student ID`

    return {
      course: exam.courseCode,
      title: kind === 'final' ? 'Final Exam (期末試験)' : 'Midterm Exam (中間試験)',
      subtitle: exam.subtitle,
      date: dIso,
      day: d.getDay(),
      start,
      end,
      room: roomStr,
      staff: exam.instructor,
      isExam: true,
      examKind: kind,
      examBuilding: building,
      examNotes: exam.notes
    }
  })

  // 3. User's personal events: NEVER hidden by exam or vacation periods.
  // Read from IndexedDB events if supplied, else fallback to legacy s.mine
  const personalRows: Row[] = dbEvents
    ? dbEvents
        .filter(m => !m.deletedAt && m.date === dIso)
        .map(m => ({
          course: m.title,
          title: 'Personal',
          date: m.date,
          day: d.getDay(),
          start: m.startTime,
          end: m.endTime,
          room: '',
          staff: '',
          ownEventId: m.id
        }))
    : (s.mine ?? [])
        .filter(m => m.date === dIso)
        .map(m => ({
          course: m.course,
          title: m.title,
          date: m.date,
          day: d.getDay(),
          start: m.start,
          end: m.end,
          room: '',
          staff: '',
          own: m
        }))

  return [...regularClasses, ...examRows, ...personalRows].sort(
    (a, b) => mins(a.start) - mins(b.start)
  )
}

export function nextClass(
  s: State,
  data: Data,
  n: Date,
  dbEvents?: EventRec[],
  examData?: ExamData | null
) {
  const nm = n.getHours() * 60 + n.getMinutes()
  for (let i = 0; i < 7; i++) {
    const d = addDays(n, i)
    const evs = eventsOn(s, data, d, dbEvents, examData)
    if (i === 0) {
      const cur = evs.find(e => mins(e.start) <= nm && nm < mins(e.end))
      if (cur) return { e: cur, i, d, now: true, nm }
      const nx = evs.find(e => mins(e.start) > nm)
      if (nx) return { e: nx, i, d, now: false, nm }
    } else if (evs.length) {
      return { e: evs[0], i, d, now: false, nm }
    }
  }
  return null
}
