import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  JAPANESE_PHRASES,
  localDateKey,
  pickBonusPhrase,
  pickDailyPhrase,
  type JapanesePracticeState
} from '../src/lib/japanese/dailyPhrase.ts'
import { threeWay, type Fields } from '../src/lib/merge.ts'
import { addDays, clock, dur, iso, mins, secsOf, weekStart } from '../src/lib/time.ts'
import { getGroupForSection, getGroups, getSections, isSupported } from '../src/lib/faculties.ts'
import { isData, type Data, type State } from '../src/lib/types.ts'
import { getUpcomingExams, type Exam, type ExamData } from '../src/lib/exams.ts'
import { withBasSchedule } from '../src/lib/basSchedule.ts'
import { forStudentSection } from '../src/lib/studentSchedule.ts'

test('Japanese Daily Phrase catalog integrity', () => {
  assert.ok(JAPANESE_PHRASES.length >= 24)
  const ids = new Set<string>()
  for (const p of JAPANESE_PHRASES) {
    assert.ok(!ids.has(p.id), `Duplicate phrase id: ${p.id}`)
    ids.add(p.id)
    assert.ok(p.japanese.trim().length > 0)
    assert.ok(p.kana.trim().length > 0)
    assert.ok(p.romaji.trim().length > 0)
    assert.ok(p.english.trim().length > 0)
    assert.ok(p.arabic.trim().length > 0)
    assert.ok(p.dialogue.length >= 1)
    if (p.challenge.type === 'reply') {
      assert.ok(p.challenge.answerIndex >= 0 && p.challenge.answerIndex < p.challenge.choices.length)
    } else {
      assert.ok(p.challenge.choices.includes(p.challenge.answer), `Missing answer in choices for ${p.id}`)
    }
  }
})

test('Daily & bonus phrase selection avoids recent repetition', () => {
  const state: JapanesePracticeState = {
    streak: 3,
    lastCompleted: '2026-11-25',
    completedIds: ['naruhodo'],
    recentIds: ['naruhodo', 'otsukaresama', 'chotto-matte'],
    totalCompleted: 3
  }
  const daily = pickDailyPhrase(new Date('2026-11-26T10:00:00Z'), state)
  assert.ok(!state.recentIds.includes(daily.id))

  const bonus = pickBonusPhrase(daily.id, state)
  assert.notEqual(bonus.id, daily.id)
  assert.ok(!state.recentIds.includes(bonus.id))
  assert.equal(localDateKey(new Date(2026, 10, 26)), '2026-11-26')
})

test('Three-way task merge resolves clean edits and flags true conflicts', () => {
  const base: Fields = {
    title: 'Lab report',
    notes: '',
    priority: 'normal',
    category: 'PHY',
    status: 'todo',
    completedAt: null,
    dueDate: '2026-11-30',
    dueTime: '17:00',
    startDate: null,
    startTime: null,
    estMin: 60,
    remindMin: 30,
    deletedAt: null
  }
  const local: Fields = { ...base, status: 'done', completedAt: 1000 }
  const server: Fields = { ...base, priority: 'high' }
  const clean = threeWay(local, server, base)
  assert.deepEqual(clean.conflicts, [])
  assert.equal(clean.merged.status, 'done')
  assert.equal(clean.merged.priority, 'high')
  assert.equal(clean.merged.completedAt, 1000)

  const conflict = threeWay(
    { ...base, title: 'Local title' },
    { ...base, title: 'Server title' },
    base
  )
  assert.deepEqual(conflict.conflicts, ['title'])
})

test('Time and faculty helpers', () => {
  assert.equal(mins('09:30'), 570)
  assert.equal(clock('00:05'), '12:05 AM')
  assert.equal(clock('14:00'), '2:00 PM')
  assert.equal(dur(90), '1h 30m')
  assert.equal(iso(addDays(new Date(2026, 10, 25), 1)), '2026-11-26')
  assert.equal(weekStart(new Date(2026, 10, 25)).getDay(), 6) // Saturday start for E-JUST week
  assert.deepEqual(secsOf(2), [4, 5, 6])
  assert.equal(isSupported('foe', 1), true)
  assert.equal(isSupported('foe', 2), false)
  assert.equal(isSupported('bas', 1), true)
  assert.equal(isSupported('csit', 1), true)
  assert.equal(getGroups('foe').length, 8)
  assert.deepEqual(getSections('foe', 2), [4, 5, 6])
  assert.deepEqual(getGroups('bas'), [1, 2, 3])
  assert.deepEqual(getSections('bas', 1), [1, 2])
  assert.deepEqual(getSections('bas', 2), [3])
  assert.deepEqual(getSections('bas', 3), [4, 5])
  assert.equal(getGroupForSection('bas', 4), 3)
  assert.equal(getGroupForSection('bas', 5), 3)
  assert.deepEqual(getGroups('csit'), [1, 2])
  assert.deepEqual(getSections('csit', 1), [1, 2, 3])
  assert.deepEqual(getSections('csit', 2), [4, 5])
})

test('Upcoming exams exclude past dates and sort remaining exams chronologically', () => {
  const exam = (id: string, date: string): Exam => ({
    id,
    courseCode: id.toUpperCase(),
    courseName: id,
    subtitle: null,
    date,
    instructor: 'Instructor',
    rooms: [],
  })
  const examData: ExamData = {
    faculty: 'foe',
    level: 1,
    term: 'Fall 2026 Midterm',
    building: '18',
    defaultTime: { start: '09:00', end: '10:15' },
    midtermWeek: { start: '2026-11-08', end: '2026-11-13' },
    exams: [
      exam('past', '2026-11-08'),
      exam('later', '2026-12-12'),
      exam('earlier', '2026-12-10'),
    ],
  }

  assert.deepEqual(getUpcomingExams(examData, '2026-12-05').map(item => item.id), ['earlier', 'later'])
  assert.deepEqual(getUpcomingExams(examData, '2026-12-13'), [])
})

test('BAS Level 1 timetable data covers all five sections', async () => {
  const json = await readFile(new URL('../public/data-bas-l1.json', import.meta.url), 'utf8')
  const timetable: unknown = JSON.parse(json)

  assert.ok(isData(timetable))
  assert.deepEqual(Object.keys(timetable.schedules).sort(), ['1', '2', '3', '4', '5'])
  const resolvedTimetable = withBasSchedule(timetable)
  const schedules = resolvedTimetable.schedules
  for (const events of Object.values(schedules)) {
    assert.ok(events.length > 0)
    assert.ok(events.every(event => event.start < event.end))
    for (let i = 0; i < events.length; i++) {
      for (let j = i + 1; j < events.length; j++) {
        if (events[i].day === events[j].day) {
          assert.ok(
            events[i].end <= events[j].start || events[j].end <= events[i].start,
            `BAS section has overlapping events: ${events[i].course} / ${events[j].course}`
          )
        }
      }
    }
  }
  assert.equal(schedules['2'].filter(event => event.course === 'BIO-116' && event.title === 'Laboratory').length, 2)

  const weekdaysOutsideMonday = (section: string) =>
    schedules[section]
      .filter(event => event.day !== 1)
      .map(event => JSON.stringify(event))
      .sort()
  assert.deepEqual(weekdaysOutsideMonday('4'), weekdaysOutsideMonday('5'))

  const section4Monday = schedules['4'].filter(event => event.day === 1)
  const section5Monday = schedules['5'].filter(event => event.day === 1)
  assert.ok(section4Monday.some(event => event.course === 'CSC-115' && event.title === 'Laboratory' && event.start === '09:00'))
  assert.ok(section4Monday.some(event => event.course === 'MTH-111' && event.title === 'Tutorial' && event.start === '10:45'))
  assert.ok(section5Monday.some(event => event.course === 'MTH-111' && event.title === 'Tutorial' && event.start === '09:00'))
  assert.ok(section5Monday.some(event => event.course === 'CSC-115' && event.title === 'Laboratory' && event.start === '10:45'))
})

test('Non-provisional BAS Level 1 students do not see provisional English', () => {
  const data: Data = {
    courses: {
      'ENG-PRV': { name: 'English for Provisional Students', color: '#f472b6' },
      'CSC-115': { name: 'Computer Science', color: '#2dd4bf' },
    },
    schedules: {
      '1': [
        { course: 'ENG-PRV', title: 'Class', day: 0, start: '09:00', end: '10:00', room: '', staff: '' },
        { course: 'CSC-115', title: 'Lecture', day: 0, start: '10:00', end: '11:00', room: '', staff: '' },
      ],
    },
  }
  const student: State = {
    name: '', username: '', group: 1, section: 1, faculty: 'bas', level: 1,
    isProvisionalStudent: true, code: '', theme: 'dark', lang: 'en', tasks: [], mine: [],
  }

  assert.deepEqual(forStudentSection({ ...student, isProvisionalStudent: false }, data).map(event => event.course), ['CSC-115'])
  assert.deepEqual(forStudentSection(student, data).map(event => event.course), ['ENG-PRV', 'CSC-115'])
  assert.deepEqual(
    forStudentSection({ ...student, faculty: 'foe', isProvisionalStudent: false }, data).map(event => event.course),
    ['ENG-PRV', 'CSC-115']
  )
})

test('CSIT Level 1 timetable data covers all five sections and core courses', async () => {
  const json = await readFile(new URL('../public/data-csit-l1.json', import.meta.url), 'utf8')
  const timetable: unknown = JSON.parse(json)

  assert.ok(isData(timetable))
  assert.deepEqual(Object.keys(timetable.schedules).sort(), ['1', '2', '3', '4', '5'])
  assert.ok(timetable.courses['CSC-111'])
  assert.ok(timetable.courses['ECE-111'])
  for (const events of Object.values(timetable.schedules)) {
    assert.ok(events.length > 0)
    assert.ok(events.every(event => event.start < event.end))
    assert.ok(events.every(event => event.day >= 0 && event.day <= 4))
    const ordered = [...events].sort((a, b) => a.day - b.day || a.start.localeCompare(b.start))
    for (let i = 1; i < ordered.length; i++) {
      if (ordered[i - 1].day === ordered[i].day) {
        assert.ok(ordered[i - 1].end <= ordered[i].start, 'CSIT section has overlapping classes')
      }
    }
  }
})
