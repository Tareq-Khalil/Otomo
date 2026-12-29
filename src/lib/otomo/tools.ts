/**
 * Otomo-chan Restricted Skill Registry
 *
 * Reuses existing Otomo business logic (tasks, schedule, events, exams, focus timer)
 * with strict validation, zero arbitrary code/SQL/shell execution, and explicit
 * user confirmation gating for consequential actions.
 */

import type { Data, MemoryCategory, State } from '@/lib/types'
import {
  createTask as idbCreateTask,
  listTasks as idbListTasks,
  updateTask as idbUpdateTask,
} from '@/lib/tasks'
import { createEvent as idbCreateEvent, listEvents as idbListEvents, updateEvent as idbUpdateEvent } from '@/lib/events'
import { eventsOn, forStudentSection, info } from '@/lib/schedule'
import { getExamKind, getExamTime, getRoomForCode, getUpcomingExams, isMidtermWeek, type ExamData } from '@/lib/exams'
import { addDays, iso } from '@/lib/time'
import { proposeMemory } from './memory'
import { searchConversations } from './conversations'
import { isValidDate } from './actionParser'

export interface ToolDefinition {
  name: string
  description: string
  requiresConfirmation?: boolean
  parameters: Record<string, { type: string; description: string; required?: boolean }>
  execute: (args: Record<string, unknown>, context: ToolContext) => Promise<ToolResult>
}

export interface ToolContext {
  state: State
  data: Data
  owner: string
}

export interface ToolResult {
  success: boolean
  requiresConfirmation?: boolean
  proposedAction?: {
    skillName: string
    summary: string
    arguments: Record<string, unknown>
  }
  data?: unknown
  error?: string
}

const BUILTIN_KNOWLEDGE = [
  {
    title: 'E-JUST FOE Academic Regulations (Level 1–4)',
    faculty: 'foe',
    tags: ['regulations', 'grading', 'credits', 'gpa', 'pass'],
    content:
      'The credit-hour system requires 140 credit hours for graduation in Engineering. The minimum passing grade for a course is D (50%). Midterm exams typically account for 20–30% of the total course grade.',
  },
  {
    title: 'Midterm & Final Examination Rules',
    faculty: 'all',
    tags: ['exams', 'midterms', 'building 18', 'rules', 'id'],
    content:
      'Students must carry their university ID card at all times and arrive at least 15 minutes before the exam starts. Midterm halls are in Building 18 (assigned by student code), and mobile phones are strictly prohibited inside examination halls.',
  },
  {
    title: 'Pomodoro Focus Method in Otomo',
    faculty: 'all',
    tags: ['focus', 'pomodoro', 'study', 'timer'],
    content:
      'Otomo uses 25-minute focus rounds followed by 5-minute breaks (and a 15-minute long break after 4 cycles). You can pick your course subject in the Focus tab.',
  },
]

async function loadExamDataForState(state: State): Promise<ExamData | null> {
  const faculty = state.faculty || 'foe'
  const level = state.level || 1
  const lsKey = `uh:exams:${faculty}:${level}`
  try {
    const cached = JSON.parse(localStorage.getItem(lsKey) ?? 'null') as ExamData | null
    if (cached && Array.isArray(cached.exams)) return cached
  } catch {
    // Ignore cache parse error
  }
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}exams-${faculty}-l${level}.json`, { cache: 'no-cache' })
    if (!res.ok) return null
    const json = (await res.json()) as ExamData
    if (json && Array.isArray(json.exams)) return json
  } catch {
    // Offline or unavailable
  }
  return null
}

const lookupSchedule: ToolDefinition = {
  name: 'lookup_schedule',
  description: "Look up the student's class schedule, personal events, and exams for a specific day or the full week.",
  parameters: {
    day: { type: 'string', description: 'Day of the week (e.g. "monday", "tomorrow", "today"). Omit for full week.' },
    date: { type: 'string', description: 'Specific date in YYYY-MM-DD format.' },
  },
  async execute(args, ctx) {
    const { data, state } = ctx
    const [dbEvents, examData] = await Promise.all([
      idbListEvents(),
      loadExamDataForState(state),
    ])

    const dayMap: Record<string, number> = {
      sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
    }
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    const scheduleForDate = (targetDate: Date) => {
      const rows = eventsOn(state, data, targetDate, dbEvents, examData)
      const date = iso(targetDate)
      return {
        day: dayNames[targetDate.getDay()],
        date,
        isMidtermWeek: isMidtermWeek(examData, date),
        events: rows.map(e => ({
          date,
          day: dayNames[e.day],
          course: e.course,
          courseName: e.ownEventId || e.own ? e.course : e.isExam ? `${e.course} ${e.examKind === 'final' ? 'Final' : 'Midterm'}` : info(data, e.course).name,
          title: e.title,
          time: `${e.start} - ${e.end}`,
          room: e.room,
          staff: e.staff,
          isExam: Boolean(e.isExam),
          isPersonal: Boolean(e.ownEventId || e.own),
        })),
      }
    }

    if (typeof args.date === 'string') {
      if (!isValidDate(args.date)) return { success: false, error: 'Date must be a real date in YYYY-MM-DD format.' }
      const [year, month, day] = args.date.split('-').map(Number)
      return { success: true, data: scheduleForDate(new Date(year, month - 1, day)) }
    }

    if (args.day && typeof args.day === 'string') {
      const lower = args.day.toLowerCase()
      let targetDate = new Date()
      if (lower === 'tomorrow') {
        targetDate = addDays(targetDate, 1)
      } else if (lower !== 'today') {
        const dayNum = dayMap[lower]
        if (dayNum === undefined) return { success: false, error: 'Invalid day name.' }
        const diff = (dayNum - targetDate.getDay() + 7) % 7
        targetDate = addDays(targetDate, diff)
      }
      return { success: true, data: scheduleForDate(targetDate) }
    }

    const allEvents: {
      day: string
      date: string
      course: string
      courseName: string
      title: string
      time: string
      room: string
      staff: string
      isExam: boolean
      isPersonal: boolean
    }[] = []
    const today = new Date()
    for (let i = 0; i < 7; i++) {
      const d = addDays(today, i)
      const rows = eventsOn(state, data, d, dbEvents, examData)
      for (const e of rows) {
        allEvents.push({
          day: dayNames[d.getDay()],
          date: iso(d),
          course: e.course,
          courseName: e.ownEventId || e.own ? e.course : e.isExam ? `${e.course} ${e.examKind === 'final' ? 'Final' : 'Midterm'}` : info(data, e.course).name,
          title: e.title,
          time: `${e.start} - ${e.end}`,
          room: e.room,
          staff: e.staff,
          isExam: Boolean(e.isExam),
          isPersonal: Boolean(e.ownEventId || e.own),
        })
      }
    }

    return { success: true, data: { events: allEvents } }
  },
}

const lookupTasks: ToolDefinition = {
  name: 'lookup_tasks',
  description: "View the student's current tasks filtered by status.",
  parameters: {
    status: { type: 'string', description: 'Filter by status: "todo", "doing", "done", or "all". Defaults to "all".' },
  },
  async execute(args) {
    try {
      const tasks = await idbListTasks()
      const active = tasks.filter(t => !t.deletedAt)
      let filtered = active

      if (args.status && typeof args.status === 'string' && args.status !== 'all') {
        const validStatuses = ['todo', 'doing', 'done']
        if (!validStatuses.includes(args.status)) {
          return { success: false, error: 'Invalid status. Use "todo", "doing", "done", or "all".' }
        }
        filtered = active.filter(t => t.status === args.status)
      }

      return {
        success: true,
        data: {
          count: filtered.length,
          tasks: filtered.slice(0, 20).map(t => ({
            id: t.id,
            title: t.title,
            notes: t.notes,
            status: t.status,
            priority: t.priority,
            dueDate: t.dueDate,
            dueTime: t.dueTime,
            startDate: t.startDate,
            startTime: t.startTime,
            category: t.category,
          })),
        },
      }
    } catch (error) {
      return {
        success: false,
        error: `Could not access tasks: ${error instanceof Error ? error.message : 'Unknown error'}`,
      }
    }
  },
}

const lookupEvents: ToolDefinition = {
  name: 'lookup_events',
  description: "Read the current student's personal events from their own Otomo account.",
  parameters: {},
  async execute() {
    try {
      const events = await idbListEvents()
      return {
        success: true,
        data: events
          .filter(event => !event.deletedAt)
          .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))
          .map(({ id, title, date, startTime, endTime }) => ({ id, title, date, startTime, endTime })),
      }
    } catch (error) {
      return { success: false, error: `Could not access personal events: ${error instanceof Error ? error.message : 'Unknown error'}` }
    }
  },
}

const lookupProfile: ToolDefinition = {
  name: 'lookup_profile',
  description: 'Read the current student’s own profile and academic section, excluding private student ID codes.',
  parameters: {},
  async execute(_args, ctx) {
    const { state } = ctx
    return {
      success: true,
      data: {
        name: state.name,
        username: state.username,
        faculty: state.faculty,
        level: state.level,
        group: state.group,
        section: state.section,
        language: state.lang,
      },
    }
  },
}

const searchConversationHistory: ToolDefinition = {
  name: 'search_conversations',
  description: 'Search only the current student’s own past Otomo conversations for requested details.',
  parameters: {
    query: { type: 'string', description: 'A distinctive topic or phrase from the past conversation', required: true },
  },
  async execute(args, ctx) {
    const query = typeof args.query === 'string' ? args.query.trim().slice(0, 100) : ''
    if (query.length < 2) return { success: false, error: 'Enter at least two characters to search your chat history.' }
    const results = await searchConversations(ctx.owner, query)
    return {
      success: true,
      data: results.slice(0, 10).map(({ conversation, matchingMessages }) => ({
        title: conversation.title,
        updatedAt: new Date(conversation.updatedAt).toISOString(),
        messages: matchingMessages.map(message => ({
          role: message.role,
          content: message.content.slice(0, 600),
        })),
      })),
    }
  },
}

const createTaskTool: ToolDefinition = {
  name: 'create_task',
  description: 'Create a new task in the student task list.',
  requiresConfirmation: true,
  parameters: {
    title: { type: 'string', description: 'Short task title', required: true },
    dueDate: { type: 'string', description: 'Optional YYYY-MM-DD due date' },
    priority: { type: 'string', description: 'low | normal | high | urgent' },
    category: { type: 'string', description: 'Optional course or category' },
  },
  async execute(args) {
    const title = typeof args.title === 'string' ? args.title.trim() : ''
    if (!title) return { success: false, error: 'Task title is required.' }
    const validPrio = ['low', 'normal', 'high', 'urgent'].includes(String(args.priority))
      ? (args.priority as 'low' | 'normal' | 'high' | 'urgent')
      : 'normal'
    const dueDate = typeof args.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.dueDate) ? args.dueDate : null
    const category = typeof args.category === 'string' && args.category.trim() ? args.category.trim() : null

    const created = await idbCreateTask({
      title,
      dueDate,
      priority: validPrio,
      category,
    })
    return {
      success: true,
      data: { id: created.id, title: created.title, dueDate: created.dueDate, priority: created.priority },
    }
  },
}

const createEventTool: ToolDefinition = {
  name: 'create_event',
  description: 'Create a personal calendar event for the current student.',
  requiresConfirmation: true,
  parameters: {
    title: { type: 'string', description: 'Event title', required: true },
    date: { type: 'string', description: 'Date in YYYY-MM-DD format', required: true },
    startTime: { type: 'string', description: 'Start time in HH:MM format', required: true },
    endTime: { type: 'string', description: 'End time in HH:MM format', required: true },
  },
  async execute(args) {
    const title = typeof args.title === 'string' ? args.title.trim() : ''
    const date = typeof args.date === 'string' ? args.date : ''
    const startTime = typeof args.startTime === 'string' ? args.startTime : ''
    const endTime = typeof args.endTime === 'string' ? args.endTime : ''
    if (!title || !isValidDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime) || startTime >= endTime) {
      return { success: false, error: 'Provide a title, valid date, and an end time later than the start time.' }
    }
    const event = await idbCreateEvent({ title, date, startTime, endTime })
    return { success: true, data: { id: event.id, title: event.title, date, startTime, endTime } }
  },
}

const updateEventTool: ToolDefinition = {
  name: 'update_event',
  description: 'Edit the date and time of one of the current student’s personal events.',
  requiresConfirmation: true,
  parameters: {
    eventId: { type: 'string', description: 'ID of the event to update', required: true },
    date: { type: 'string', description: 'Date in YYYY-MM-DD format' },
    startTime: { type: 'string', description: 'Start time in HH:MM format' },
    endTime: { type: 'string', description: 'End time in HH:MM format' },
  },
  async execute(args) {
    const eventId = typeof args.eventId === 'string' ? args.eventId.trim() : ''
    const date = typeof args.date === 'string' ? args.date : undefined
    const startTime = typeof args.startTime === 'string' ? args.startTime : undefined
    const endTime = typeof args.endTime === 'string' ? args.endTime : undefined
    if (!eventId || (!date && !startTime && !endTime)) {
      return { success: false, error: 'Provide an event ID and at least one valid field to update.' }
    }
    if (date && !isValidDate(date)) return { success: false, error: 'Provide a real date in YYYY-MM-DD format.' }
    if (startTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) return { success: false, error: 'Provide a valid start time in HH:MM format.' }
    if (endTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)) return { success: false, error: 'Provide a valid end time in HH:MM format.' }
    const event = (await idbListEvents()).find(item => item.id === eventId && !item.deletedAt)
    if (!event) return { success: false, error: 'That personal event could not be found.' }
    const nextStart = startTime ?? event.startTime
    const nextEnd = endTime ?? event.endTime
    if (nextStart >= nextEnd) return { success: false, error: 'The event end time must be later than its start time.' }
    await idbUpdateEvent(eventId, { ...(date ? { date } : {}), ...(startTime ? { startTime } : {}), ...(endTime ? { endTime } : {}) })
    return { success: true, data: { eventId, date: date ?? event.date, startTime: nextStart, endTime: nextEnd } }
  },
}

const updateTaskTool: ToolDefinition = {
  name: 'updateTask',
  description: "Update an existing task's status, priority, due date, or title.",
  requiresConfirmation: true,
  parameters: {
    taskId: { type: 'string', description: 'ID of the task to update', required: true },
    status: { type: 'string', description: 'todo | doing | done' },
    priority: { type: 'string', description: 'low | normal | high | urgent' },
    dueDate: { type: 'string', description: 'YYYY-MM-DD' },
    title: { type: 'string', description: 'Updated title' },
  },
  async execute(args) {
    const taskId = typeof args.taskId === 'string' ? args.taskId.trim() : ''
    if (!taskId) return { success: false, error: 'taskId is required.' }
    const patch: Record<string, unknown> = {}
    if (typeof args.status === 'string' && ['todo', 'doing', 'done'].includes(args.status)) {
      patch.status = args.status
    }
    if (typeof args.priority === 'string' && ['low', 'normal', 'high', 'urgent'].includes(args.priority)) {
      patch.priority = args.priority
    }
    if (typeof args.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.dueDate)) {
      patch.dueDate = args.dueDate
    }
    if (typeof args.title === 'string' && args.title.trim()) {
      patch.title = args.title.trim().slice(0, 120)
    }
    if (Object.keys(patch).length === 0) {
      return { success: false, error: 'No valid update fields supplied.' }
    }
    await idbUpdateTask(taskId, patch)
    return { success: true, data: { taskId, updated: patch } }
  },
}

const getCoursesTool: ToolDefinition = {
  name: 'getCourses',
  description: "List the student's courses from their Otomo schedule and faculty catalog.",
  parameters: {},
  async execute(_args, ctx) {
    const sectionKey = String(ctx.state.section || '')
    const sectionEvents = forStudentSection(ctx.state, ctx.data)
    const seen = new Set<string>()
    const courses: { code: string; name: string; color: string }[] = []

    for (const ev of sectionEvents) {
      if (!ev.course || seen.has(ev.course)) continue
      seen.add(ev.course)
      const meta = info(ctx.data, ev.course)
      courses.push({ code: ev.course, name: meta.name, color: meta.color })
    }

    if (courses.length === 0) {
      for (const [code, meta] of Object.entries(ctx.data.courses)) {
        courses.push({ code, name: meta.name, color: meta.color })
      }
    }

    return { success: true, data: { section: sectionKey, courses } }
  },
}

const createStudySessionTool: ToolDefinition = {
  name: 'createStudySession',
  description: 'Start a Pomodoro focus study session in Otomo Focus mode.',
  requiresConfirmation: true,
  parameters: {
    subject: { type: 'string', description: 'Course code or study subject', required: true },
    durationMinutes: { type: 'number', description: 'Duration in minutes (5-90, defaults to 25)' },
  },
  async execute(args) {
    const subject = typeof args.subject === 'string' && args.subject.trim() ? args.subject.trim().slice(0, 60) : 'General'
    const rawMins = typeof args.durationMinutes === 'number' ? args.durationMinutes : 25
    const minutes = Math.max(5, Math.min(90, Math.round(rawMins)))
    const dur = minutes * 60_000
    try {
      const existing = JSON.parse(localStorage.getItem('uh:study') ?? 'null') as { log?: unknown[]; cyc?: number } | null
      const next = {
        run: { kind: 'focus', dur, end: Date.now() + dur, subj: subject },
        log: Array.isArray(existing?.log) ? existing.log : [],
        cyc: typeof existing?.cyc === 'number' ? existing.cyc : 0,
        subj: subject,
      }
      localStorage.setItem('uh:study', JSON.stringify(next))
      return { success: true, data: { subject, durationMinutes: minutes, status: 'started' } }
    } catch {
      return { success: false, error: 'Could not start study session in browser storage.' }
    }
  },
}

const lookupExams: ToolDefinition = {
  name: 'lookup_exams',
  description: 'Look up upcoming midterm exams and personalized Building 18 room assignments.',
  parameters: {},
  async execute(_args, ctx) {
    const examData = await loadExamDataForState(ctx.state)
    if (!examData) {
      return { success: true, data: { exams: [], message: 'No exam schedule available for your faculty/level yet.' } }
    }
    const today = iso(new Date())
    const upcoming = getUpcomingExams(examData, today)
    if (!upcoming.length) {
      const lastListedDate = [...examData.exams].sort((a, b) => b.date.localeCompare(a.date))[0]?.date
      return {
        success: true,
        data: {
          term: examData.term,
          building: examData.building,
          midtermWeek: examData.midtermWeek,
          exams: [],
          message: lastListedDate
            ? `No upcoming exams are listed for ${examData.term}. The latest exam date in the loaded schedule was ${lastListedDate}, which has passed.`
            : `No exam dates are listed for ${examData.term}.`,
        },
      }
    }
    const list = upcoming.map(e => {
      const { start, end } = getExamTime(examData, e)
      return {
        kind: getExamKind(e),
        courseCode: e.courseCode,
        courseName: e.courseName,
        subtitle: e.subtitle,
        date: e.date,
        time: `${start} - ${end}`,
        room: ctx.state.code ? getRoomForCode(e, ctx.state.code) : null,
        instructor: e.instructor,
      }
    })
    return {
      success: true,
      data: {
        term: examData.term,
        building: examData.building,
        midtermWeek: examData.midtermWeek,
        exams: list,
      },
    }
  },
}

const queryKnowledge: ToolDefinition = {
  name: 'query_knowledge',
  description: 'Search university regulations, grading rules, and exam guidelines.',
  parameters: {
    query: { type: 'string', description: 'Search keywords', required: true },
  },
  async execute(args) {
    const q = typeof args.query === 'string' ? args.query.toLowerCase() : ''
    const matches = BUILTIN_KNOWLEDGE.filter(
      doc =>
        !q ||
        doc.title.toLowerCase().includes(q) ||
        doc.content.toLowerCase().includes(q) ||
        doc.tags.some(t => q.includes(t))
    )
    return {
      success: true,
      data: { documents: matches.length ? matches : BUILTIN_KNOWLEDGE },
    }
  },
}

const saveMemoryTool: ToolDefinition = {
  name: 'saveMemory',
  description: 'Propose saving a long-term memory about the student (requires explicit user approval).',
  requiresConfirmation: true,
  parameters: {
    category: { type: 'string', description: 'profile | preferences | projects | goals | important_facts', required: true },
    content: { type: 'string', description: 'Memory text to remember', required: true },
    importance: { type: 'number', description: '1-5 importance score' },
  },
  async execute(args, ctx) {
    const content = typeof args.content === 'string' ? args.content.trim() : ''
    if (!content) return { success: false, error: 'Memory content is required.' }
    const category = (typeof args.category === 'string' ? args.category : 'important_facts') as MemoryCategory
    const importance = typeof args.importance === 'number' ? args.importance : 3
    const mem = await proposeMemory(ctx.owner, category, content, importance)
    return {
      success: true,
      data: { id: mem.id, category: mem.category, content: mem.content, approvalStatus: mem.approvalStatus },
    }
  },
}

const focusTimerStatus: ToolDefinition = {
  name: 'focus_timer_status',
  description: 'Check the current status of the Pomodoro focus timer.',
  parameters: {},
  async execute() {
    try {
      const raw = localStorage.getItem('uh:study')
      if (!raw) return { success: true, data: { status: 'idle', message: 'No active focus session.' } }
      const study = JSON.parse(raw) as {
        run: { kind: string; dur: number; end: number; left?: number; subj: string } | null
        cyc: number
        subj: string
      }

      if (!study.run) {
        return { success: true, data: { status: 'idle', message: 'No active focus session.', subject: study.subj } }
      }

      const { run } = study
      const remaining = run.left ?? Math.max(0, run.end - Date.now())
      return {
        success: true,
        data: {
          status: run.kind,
          subject: run.subj,
          remainingMinutes: Math.round(remaining / 60000),
          paused: run.left !== undefined,
          cycle: study.cyc,
        },
      }
    } catch {
      return { success: false, error: 'Could not read focus timer data.' }
    }
  },
}

const registry = new Map<string, ToolDefinition>()

function registerTool(tool: ToolDefinition) {
  registry.set(tool.name, tool)
}

function registerAlias(alias: string, target: ToolDefinition) {
  registry.set(alias, { ...target, name: alias })
}

registerTool(lookupSchedule)
registerTool(lookupTasks)
registerTool(lookupEvents)
registerTool(lookupProfile)
registerTool(searchConversationHistory)
registerTool(createTaskTool)
registerTool(updateTaskTool)
registerTool(createEventTool)
registerTool(updateEventTool)
registerTool(getCoursesTool)
registerTool(createStudySessionTool)
registerTool(lookupExams)
registerTool(queryKnowledge)
registerTool(saveMemoryTool)
registerTool(focusTimerStatus)

// Register canonical skill names alongside legacy tool names
registerAlias('createTask', createTaskTool)
registerAlias('getTasks', lookupTasks)
registerAlias('getSchedule', lookupSchedule)
registerAlias('searchNotes', queryKnowledge)

export function getTool(name: string): ToolDefinition | undefined {
  return registry.get(name)
}

export function listToolNames(): string[] {
  return Array.from(registry.keys())
}

export function getToolDescriptions(enabledTools: string[]): string {
  return enabledTools
    .map(name => {
      const tool = registry.get(name)
      if (!tool) return null
      return `${tool.name}: ${tool.description}`
    })
    .filter(Boolean)
    .join('\n')
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  context: ToolContext,
  options?: { confirmed?: boolean }
): Promise<ToolResult> {
  const tool = registry.get(name)
  if (!tool) return { success: false, error: `Unknown skill: ${name}` }

  if (tool.requiresConfirmation && !options?.confirmed) {
    return {
      success: false,
      requiresConfirmation: true,
      proposedAction: {
        skillName: name,
        summary: `Confirm ${name}(${JSON.stringify(args)})`,
        arguments: args,
      },
      error: `Action '${name}' requires explicit user confirmation before executing.`,
    }
  }

  try {
    return await tool.execute(args, context)
  } catch (err) {
    return {
      success: false,
      error: `Tool execution failed: ${err instanceof Error ? err.message : 'Unknown error'}`,
    }
  }
}

/**
 * Builds a concise, accurate real-time snapshot of the student's Otomo state
 * so the model can answer schedule/task/exam/focus questions truthfully.
 */
export async function buildLiveAppContext(ctx: ToolContext, enabledTools: string[], userMessage = ''): Promise<string> {
  const parts: string[] = []
  const enabled = new Set(enabledTools)
  const requestedDate = userMessage.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]
  const requestedDay =
    userMessage.match(/\b(?:today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i)?.[0] ??
    (userMessage.includes('اليوم') ? 'today' : /(?:غدا|غدًا|غداً)/u.test(userMessage) ? 'tomorrow' : undefined)
  const asksAboutSchedule =
    /\b(?:schedule|timetable|class(?:es)?|lecture(?:s)?|calendar|events?|appointments?|weekly|next week)\b/i.test(userMessage) ||
    (/\b(?:what|which|when|have|am i)\b/i.test(userMessage) && /\b(?:today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.test(userMessage)) ||
    (Boolean(requestedDate) && /\b(?:what|which|when|have|schedule|timetable|class|event)\b/i.test(userMessage)) ||
    /(?:جدول|الجدول|جدولي|الحصص|المحاضرات|مواعيدي|أحداثي|احداثي|اليوم|غدا|غدًا|غداً)/u.test(userMessage)

  if (enabled.has('lookup_schedule') || enabled.has('getSchedule')) {
    const scheduleArgs = asksAboutSchedule
      ? requestedDate
        ? { date: requestedDate }
        : requestedDay
          ? { day: requestedDay.toLowerCase() }
          : {}
      : { day: 'today' }
    const res = await executeTool('lookup_schedule', scheduleArgs, ctx)
    if (res.success && res.data) {
      const d = res.data as {
        day?: string
        date?: string
        events: {
          date: string
          day: string
          courseName: string
          title: string
          time: string
          room: string
          staff: string
          isExam: boolean
          isPersonal: boolean
        }[]
      }
      if (d.events.length > 0) {
        const scope = d.date
          ? `on ${d.date} (${d.day})`
          : d.day
            ? `for ${d.day}`
            : 'for the next seven days'
        parts.push(
          asksAboutSchedule
            ? `Student's schedule ${scope} (each entry includes its date):\n${d.events.map(e => `- ${e.date} ${e.day}: ${e.courseName} (${e.isPersonal ? 'personal event' : e.isExam ? 'exam' : e.title}) at ${e.time}${e.room ? ` in ${e.room}` : ''}${e.staff ? ` · ${e.staff}` : ''}`).join('\n')}`
            : `Today's schedule (${d.day}):\n${d.events.map(e => `- ${e.courseName} (${e.title}) at ${e.time}${e.room ? ` in ${e.room}` : ''}`).join('\n')}`
        )
      } else {
        const scope = d.date ? `on ${d.date} (${d.day})` : d.day ? `for ${d.day}` : 'for the next seven days'
        parts.push(
          asksAboutSchedule
            ? `Student's schedule ${scope}: No classes, exams, or personal events are scheduled.`
            : `Today's schedule (${d.day}): No classes, exams, or personal events scheduled.`
        )
      }
    } else {
      parts.push(`${asksAboutSchedule ? 'Student schedule' : "Today's schedule"} could not be read: ${res.error || 'unknown error'}.`)
    }
  }

  if (enabled.has('lookup_tasks') || enabled.has('getTasks')) {
    const res = await executeTool('lookup_tasks', { status: 'all' }, ctx)
    if (res.success && res.data) {
      const d = res.data as { count: number; tasks: { title: string; status: string; priority: string; dueDate: string | null; dueTime: string | null; notes: string }[] }
      if (d.count > 0) {
        parts.push(
          `Student-owned tasks (${d.count}, up to 20 shown):\n` +
            d.tasks.map(t => `- ${t.title} [${t.status}, ${t.priority}${t.dueDate ? `, due ${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ''}` : ''}]${t.notes ? ` — ${t.notes}` : ''}`).join('\n')
        )
      } else {
        parts.push('Student-owned tasks: None.')
      }
    } else {
      parts.push(`Student-owned tasks could not be read: ${res.error || 'unknown error'}.`)
    }
  }

  if (enabled.has('lookup_events') && asksAboutSchedule && !requestedDate && !requestedDay) {
    const res = await executeTool('lookup_events', {}, ctx)
    if (res.success && res.data) {
      const events = res.data as { title: string; date: string; startTime: string; endTime: string }[]
      parts.push(
        events.length
          ? `All student-owned personal schedule events (${events.length}):\n${events.map(e => `- ${e.title} on ${e.date}, ${e.startTime}–${e.endTime}`).join('\n')}`
          : 'Student-owned personal events: None.'
      )
    } else {
      parts.push(`Student-owned personal events could not be read: ${res.error || 'unknown error'}.`)
    }
  }

  const asksAboutHistory =
    /\b(?:previous|earlier|last time|past conversation|chat history|what did (?:we|i) (?:discuss|say)|what did you say|remember when|i told you before)\b/i.test(userMessage) ||
    /(?:ماذا\s+(?:ناقشنا|قلت)|ما\s+الذي\s+ناقشناه|تحدثنا\s+سابقا|ناقشنا\s+سابقا|محادثة\s+سابقة|المحادثات\s+السابقة|(?:أخبرتك|اخبرتك)\s+سابقا)/u.test(userMessage)
  if (enabled.has('search_conversations') && asksAboutHistory) {
    const stopWords = new Set([
      'what', 'did', 'we', 'you', 'say', 'discuss', 'about', 'earlier', 'before', 'last', 'time', 'previous', 'conversation', 'chat', 'history', 'remember', 'when', 'told', 'me', 'i',
      'ماذا', 'ناقشنا', 'قلت', 'ما', 'الذي', 'ناقشناه', 'تحدثنا', 'سابقا', 'محادثة', 'سابقة', 'المحادثات', 'السابقة', 'أخبرتك', 'اخبرتك', 'عن',
    ])
    const terms = userMessage.match(/[\p{L}\d]{3,}/gu)?.filter(term => !stopWords.has(term.toLowerCase())) ?? []
    const matches = new Map<string, { title: string; updatedAt: string; role: string; content: string }>()
    const historyErrors: string[] = []
    for (const term of terms.slice(-4)) {
      const result = await executeTool('search_conversations', { query: term }, ctx)
      if (!result.success) {
        historyErrors.push(result.error || 'unknown error')
        continue
      }
      if (!Array.isArray(result.data)) continue
      for (const conversation of result.data as { title: string; updatedAt: string; messages: { role: string; content: string }[] }[]) {
        for (const message of conversation.messages) {
          const key = `${conversation.title}:${message.role}:${message.content}`
          matches.set(key, { title: conversation.title, updatedAt: conversation.updatedAt, ...message })
        }
      }
    }
    const history = [...matches.values()].slice(0, 8)
    if (history.length) {
      parts.push(`Relevant messages from this student's own past Otomo conversations:\n${history.map(m => `- [${m.title}, ${m.role}] ${m.content}`).join('\n')}`)
    } else if (historyErrors.length) {
      parts.push(`Past conversation search failed: ${historyErrors[0]}.`)
    } else {
      parts.push('No matching messages were found in this student’s past Otomo conversations.')
    }
  }

  if (enabled.has('lookup_exams')) {
    const res = await executeTool('lookup_exams', {}, ctx)
    if (res.success && res.data) {
      const d = res.data as { exams: { courseCode: string; date: string; room: string | null }[] }
      if (d.exams.length > 0) {
        parts.push(
          'Upcoming exams:\n' +
            d.exams.slice(0, 5).map(e => `- ${e.courseCode} on ${e.date}${e.room ? ` (Room ${e.room})` : ''}`).join('\n')
        )
      } else {
        parts.push(typeof (res.data as { message?: unknown }).message === 'string'
          ? `Exam data: ${(res.data as { message: string }).message}`
          : 'No upcoming exam information is available.')
      }
    } else {
      parts.push(`Upcoming exams could not be read: ${res.error || 'unknown error'}.`)
    }
  }

  if (enabled.has('focus_timer_status')) {
    const res = await executeTool('focus_timer_status', {}, ctx)
    if (res.success && res.data) {
      const d = res.data as { status: string; subject?: string; remainingMinutes?: number; paused?: boolean }
      parts.push(
        d.status === 'idle'
          ? 'Focus timer: Idle.'
          : `Focus timer: ${d.status} (${d.subject || 'General'}), ${d.remainingMinutes ?? 0} min left${d.paused ? ' (paused)' : ''}.`
      )
    } else {
      parts.push(`Focus timer status could not be read: ${res.error || 'unknown error'}.`)
    }
  }

  return parts.join('\n\n')
}
