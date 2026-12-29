import { useCallback, useEffect, useState } from 'react'

// ─── Types ───────────────────────────────────────────────────────────────────

export type ExamKind = 'midterm' | 'final'

export type AcademicPeriod = 'regular' | 'midterm' | 'finals' | 'vacation' | 'future'

export interface DateRange {
  start: string // YYYY-MM-DD (inclusive)
  end: string   // YYYY-MM-DD (inclusive)
}

export interface ExamRoom {
  room: string
  from: string
  to: string
}

export interface Exam {
  id: string
  courseCode: string
  courseName: string
  subtitle: string | null
  date: string          // YYYY-MM-DD
  instructor: string
  rooms: ExamRoom[]
  kind?: ExamKind
  start?: string        // HH:MM override
  end?: string          // HH:MM override
  building?: string     // Building override
  defaultRoom?: string  // Used when exam applies to all students in one room
  notes?: string        // Additional official notes (e.g. Old Bylaw / other levels rooms)
}

export interface ExamData {
  faculty: string
  level: number
  term: string
  building: string
  defaultTime: { start: string; end: string }
  midtermWeek: DateRange
  finalsPeriod?: DateRange
  vacationPeriod?: DateRange
  finalsDefaultTime?: { start: string; end: string }
  exams: Exam[]
}

// ─── Academic Transition Constants ───────────────────────────────────────────

/** Official Fall 2026 final examination window (inclusive). */
export const FALL_2026_FINALS_PERIOD: DateRange = {
  start: '2026-12-28',
  end: '2027-01-13'
}

/** End-of-term vacation window after Fall 2026 finals (inclusive). */
export const FALL_2026_VACATION_PERIOD: DateRange = {
  start: '2027-01-14',
  end: '2027-01-31'
}

/** Start of the next academic term (timetable system remains active for future terms). */
export const SPRING_2027_START = '2027-02-01'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function inRange(date: string, range: DateRange): boolean {
  return date >= range.start && date <= range.end
}

/**
 * Returns all exams scheduled on a given date (YYYY-MM-DD).
 */
export function getExamsForDate(data: ExamData | null, date: string): Exam[] {
  if (!data) return []
  return data.exams.filter(e => e.date === date)
}

/**
 * Returns the first exam scheduled on a given date, or null if none.
 * `date` is a YYYY-MM-DD string.
 */
export function getExamForDate(data: ExamData | null, date: string): Exam | null {
  return getExamsForDate(data, date)[0] ?? null
}

/**
 * Returns whether a given date falls within the midterm week.
 */
export function isMidtermWeek(data: ExamData | null, date: string): boolean {
  if (!data) return false
  return inRange(date, data.midtermWeek)
}

/**
 * Returns whether a given date falls within the final examination period.
 */
export function isFinalsPeriod(data: ExamData | null, date: string): boolean {
  return inRange(date, data?.finalsPeriod ?? FALL_2026_FINALS_PERIOD)
}

/**
 * Returns whether a given date falls within the post-examination vacation period.
 */
export function isVacationPeriod(data: ExamData | null, date: string): boolean {
  return inRange(date, data?.vacationPeriod ?? FALL_2026_VACATION_PERIOD)
}

/**
 * Centralized academic period classifier for any calendar date (YYYY-MM-DD).
 * - 'midterm'  : Fall 2026 midterm week (no regular classes; midterms shown)
 * - 'finals'   : Dec 28, 2026 – Jan 13, 2027 (no regular classes; finals shown)
 * - 'vacation' : Jan 14, 2027 – Jan 31, 2027 (no regular classes; personal events only)
 * - 'future'   : Feb 1, 2027 onwards (next term; system preserved)
 * - 'regular'  : Historical/regular academic dates (e.g. Dec 21–27, 2026)
 */
export function getAcademicPeriod(data: ExamData | null, date: string): AcademicPeriod {
  if (isMidtermWeek(data, date)) return 'midterm'
  if (isFinalsPeriod(data, date)) return 'finals'
  if (isVacationPeriod(data, date)) return 'vacation'
  if (date >= SPRING_2027_START) return 'future'
  return 'regular'
}

/**
 * Returns true when official regular lectures/sections must be hidden.
 * Personal events are NEVER affected by this check.
 */
export function shouldHideRegularClasses(data: ExamData | null, date: string): boolean {
  const period = getAcademicPeriod(data, date)
  return period === 'midterm' || period === 'finals' || period === 'vacation'
}

export function getExamKind(exam: Exam): ExamKind {
  return exam.kind ?? 'midterm'
}

export function getExamTime(data: ExamData | null, exam: Exam): { start: string; end: string } {
  const fallback =
    getExamKind(exam) === 'final'
      ? (data?.finalsDefaultTime ?? { start: '09:30', end: '12:30' })
      : (data?.defaultTime ?? { start: '09:00', end: '10:15' })
  return {
    start: exam.start ?? fallback.start,
    end: exam.end ?? fallback.end
  }
}

export function getUpcomingExams(data: ExamData, today: string): Exam[] {
  return data.exams
    .filter(exam => exam.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * Given a student code (numeric string like "120260123"),
 * returns the room label for a specific exam, or null if not found.
 */
export function getRoomForCode(exam: Exam, studentCode: string): string | null {
  const code = studentCode.replace(/\D/g, '')  // keep digits only
  if (!code) return exam.defaultRoom ?? null
  const num = parseInt(code, 10)
  if (isNaN(num)) return exam.defaultRoom ?? null
  for (const r of exam.rooms) {
    const lo = parseInt(r.from, 10)
    const hi = parseInt(r.to, 10)
    if (num >= lo && num <= hi) return r.room
  }
  return exam.defaultRoom ?? null
}

/**
 * Returns the exam file URL for a given faculty/level combination.
 */
function examFileUrl(faculty: string, level: number): string {
  return `${import.meta.env.BASE_URL}exams-${faculty}-l${level}.json`
}

// ─── Hook ────────────────────────────────────────────────────────────────────

const LS_KEY = (f: string, l: number) => `uh:exams:${f}:${l}`

/**
 * Loads and caches the exam schedule for a faculty/level combination.
 * Uses localStorage as an offline cache (like data.json).
 * Returns null while loading or if the faculty/level has no exam file.
 */
export function useExams(faculty: string, level: number): {
  examData: ExamData | null
  loading: boolean
  failed: boolean
} {
  const key = LS_KEY(faculty, level)

  const [examData, setExamData] = useState<ExamData | null>(() => {
    if (!faculty || !level) return null
    try {
      const cached = JSON.parse(localStorage.getItem(key) ?? 'null')
      return isExamData(cached) ? cached : null
    } catch {
      return null
    }
  })
  const [loading, setLoading] = useState(!examData && !!faculty && !!level)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    if (!faculty || !level) return
    try {
      const r = await fetch(examFileUrl(faculty, level), { cache: 'no-cache' })
      if (!r.ok) { setFailed(true); return }
      const json: unknown = await r.json()
      if (!isExamData(json)) { setFailed(true); return }
      setExamData(json)
      setFailed(false)
      try { localStorage.setItem(key, JSON.stringify(json)) } catch { /* storage full */ }
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [faculty, level, key])

  useEffect(() => {
    void load()
    const handleOnline = () => void load()
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [load])

  return { examData, loading, failed }
}

// ─── Validation ───────────────────────────────────────────────────────────────

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isExamData(v: unknown): v is ExamData {
  if (!isObj(v)) return false
  if (typeof v.faculty !== 'string' || typeof v.level !== 'number') return false
  if (!isObj(v.defaultTime) || !isObj(v.midtermWeek)) return false
  if (!Array.isArray(v.exams)) return false
  return v.exams.every(e =>
    isObj(e) &&
    typeof e.id === 'string' &&
    typeof e.courseCode === 'string' &&
    typeof e.courseName === 'string' &&
    typeof e.date === 'string' &&
    Array.isArray(e.rooms) &&
    e.rooms.every((r: unknown) => isObj(r) && typeof (r as unknown as ExamRoom).room === 'string')
  )
}

