export type DirectAction =
  | { type: 'create_task'; title: string }
  | { type: 'create_event'; title: string; date: string; startTime: string; endTime: string }
  | { type: 'request_event_details' }
  | { type: 'update_task_status'; label: string; status: 'todo' | 'doing' | 'done' }
  | { type: 'rename_task'; oldTitle: string; newTitle: string }
  | { type: 'update_task_due'; label: string; dueDate: string; dueTime?: string }
  | { type: 'update_task_priority'; label: string; priority: 'low' | 'normal' | 'high' | 'urgent' }
  | { type: 'update_event'; label: string; date: string; startTime: string; endTime: string }

export const isValidDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

const requestPrefix = '(?:(?:please\\s+|(?:can|could|would) you (?:please\\s+)?)?)'
const cleanLabel = (value: string): string => value.trim().replace(/[?؟]$/, '').trim()
const eventNoun = '(?:event|session|meeting|appointment)'
const eventModifier = '(?:(?:study|class|lab|review|revision)\\s+)?'
const arabicEventIntent = /(?:أضف|اضف|ضيف|أنشئ|انشئ|جدول|حدد)[^.!؟?]{0,60}(?:حدث|موعد|جلسة|حصة)/u

export function parseDirectActionRequest(message: string): DirectAction | null {
  const arabicTaskMatch = message.match(
    /^(?:(?:من فضلك|لو سمحت|ممكن)\s+)?(?:أضف|اضف|ضيف|أنشئ|انشئ|سجل|اعمل)\s+(?:لي\s+)?(?:مهمة|مهمه)\s+(?:إلى|الى)\s+(.+)\s*$/u
  ) ?? message.match(
    /^(?:(?:من فضلك|لو سمحت|ممكن)\s+)?(?:أضف|اضف|ضيف|أنشئ|انشئ|سجل|اعمل)\s+(?:لي\s+)?(?:مهمة|مهمه)\s+(.+)\s*$/u
  )
  if (arabicTaskMatch?.[1]?.trim()) return { type: 'create_task', title: cleanLabel(arabicTaskMatch[1]) }

  const arabicReminderMatch = message.match(/^(?:ذكرني|فكرني)\s+(?:بأن|أن|ان|ب)?\s*(.+)\s*$/u)
  if (arabicReminderMatch?.[1]?.trim()) return { type: 'create_task', title: cleanLabel(arabicReminderMatch[1]) }

  const arabicEventMatch = message.match(
    /^(?:(?:من فضلك|لو سمحت|ممكن)\s+)?(?:أضف|اضف|ضيف|أنشئ|انشئ|جدول|حدد)\s+(?:حدث|موعد|جلسة|حصة)\s+(.+?)\s+(?:يوم|في)\s+(\d{4}-\d{2}-\d{2})\s+(?:من\s+)?([01]\d|2[0-3]):([0-5]\d)\s+(?:إلى|الى|حتى)\s+([01]\d|2[0-3]):([0-5]\d)\s*[؟?]?$/u
  )
  if (arabicEventMatch) {
    const [, title, date, startHour, startMinute, endHour, endMinute] = arabicEventMatch
    return {
      type: 'create_event',
      title: cleanLabel(title),
      date,
      startTime: `${startHour}:${startMinute}`,
      endTime: `${endHour}:${endMinute}`,
    }
  }

  const arabicTaskStatusMatch = message.match(
    /^(?:(?:من فضلك|لو سمحت|ممكن)\s+)?(?:علّم|علم|اجعل|حدد)\s+(?:المهمة\s+)?(.+?)\s+(كمكتملة|كمنجزة|مكتملة|منجزة|منتهية|تمت|قيد التنفيذ|جاري العمل|جارية|للقيام بها)\s*[؟?]?$/u
  )
  if (arabicTaskStatusMatch) {
    const [, label, rawStatus] = arabicTaskStatusMatch
    const status = /^(?:قيد التنفيذ|جاري العمل|جارية)$/u.test(rawStatus) ? 'doing' : /^(?:للقيام بها)$/u.test(rawStatus) ? 'todo' : 'done'
    return { type: 'update_task_status', label: cleanLabel(label), status }
  }

  const arabicRenameMatch = message.match(
    /^(?:(?:من فضلك|لو سمحت|ممكن)\s+)?(?:غير|غيّر)\s+(?:اسم\s+)?المهمة\s+(.+?)\s+(?:إلى|الى)\s+(.+)\s*[؟?]?$/u
  )
  if (arabicRenameMatch) {
    return { type: 'rename_task', oldTitle: cleanLabel(arabicRenameMatch[1]), newTitle: cleanLabel(arabicRenameMatch[2]) }
  }

  const arabicTaskDueMatch = message.match(
    /^(?:(?:من فضلك|لو سمحت|ممكن)\s+)?(?:حدد|غير|غيّر)\s+(?:(?:تاريخ|موعد)\s+)?(?:استحقاق|تسليم)\s+(?:المهمة\s+)?(.+?)\s+(?:إلى|الى)\s+(\d{4}-\d{2}-\d{2})(?:\s+الساعة\s+([01]\d|2[0-3]):([0-5]\d))?\s*[؟?]?$/u
  )
  if (arabicTaskDueMatch) {
    const [, label, dueDate, hour, minute] = arabicTaskDueMatch
    return {
      type: 'update_task_due',
      label: cleanLabel(label),
      dueDate,
      ...(hour && minute ? { dueTime: `${hour}:${minute}` } : {}),
    }
  }

  const arabicTaskPriorityMatch = message.match(
    /^(?:(?:من فضلك|لو سمحت|ممكن)\s+)?(?:اجعل|حدد|غير|غيّر)\s+(?:أولوية|اولوية)\s+(?:المهمة\s+)?(.+?)\s+(?:إلى|الى)?\s*(منخفضة|عادية|متوسطة|عالية|عاجلة)\s*[؟?]?$/u
  )
  if (arabicTaskPriorityMatch) {
    const [, label, rawPriority] = arabicTaskPriorityMatch
    const priority = /^(?:منخفضة)$/u.test(rawPriority)
      ? 'low'
      : /^(?:عالية)$/u.test(rawPriority)
        ? 'high'
        : /^(?:عاجلة)$/u.test(rawPriority)
          ? 'urgent'
          : 'normal'
    return { type: 'update_task_priority', label: cleanLabel(label), priority }
  }

  const arabicUpdateEventMatch = message.match(
    /^(?:(?:من فضلك|لو سمحت|ممكن)\s+)?(?:انقل|غيّر|غير|أعد جدولة|اعد جدولة)\s+(?:ال)?(?:حدث|موعد)\s+(.+?)\s+(?:إلى|الى)\s+(\d{4}-\d{2}-\d{2})\s+(?:من\s+)?([01]\d|2[0-3]):([0-5]\d)\s+(?:إلى|الى|حتى)\s+([01]\d|2[0-3]):([0-5]\d)\s*[؟?]?$/u
  )
  if (arabicUpdateEventMatch) {
    const [, label, date, startHour, startMinute, endHour, endMinute] = arabicUpdateEventMatch
    return {
      type: 'update_event',
      label: cleanLabel(label),
      date,
      startTime: `${startHour}:${startMinute}`,
      endTime: `${endHour}:${endMinute}`,
    }
  }

  const createTaskMatch = message.match(
    new RegExp(`^${requestPrefix}(?:add|create|make|new)\\s+(?:a\\s+)?task(?:\\s+to|\\s*:)?\\s+(.+)$`, 'i')
  ) ?? message.match(new RegExp(`^${requestPrefix}remind\\s+me\\s+to\\s+(.+)$`, 'i'))
  if (createTaskMatch?.[1]?.trim()) {
    return { type: 'create_task', title: cleanLabel(createTaskMatch[1]) }
  }

  const createEventMatch = message.match(
    new RegExp(`^${requestPrefix}(?:add|create|schedule|put)\\s+(?:a\\s+)?${eventModifier}${eventNoun}\\s+(.+?)\\s+(?:on|for)\\s+(\\d{4}-\\d{2}-\\d{2})\\s+from\\s+([01]\\d|2[0-3]):([0-5]\\d)\\s+to\\s+([01]\\d|2[0-3]):([0-5]\\d)\\s*\\??$`, 'i')
  )
  if (createEventMatch) {
    const [, title, date, startHour, startMinute, endHour, endMinute] = createEventMatch
    return {
      type: 'create_event',
      title: cleanLabel(title),
      date,
      startTime: `${startHour}:${startMinute}`,
      endTime: `${endHour}:${endMinute}`,
    }
  }

  const taskStatusMatch = message.match(
    new RegExp(`^${requestPrefix}(?:mark|set)\\s+(?:the\\s+)?(?:task\\s+)?(.+?)\\s+(?:as|to)\\s+(done|complete|completed|in progress|doing|to do|todo)\\s*\\??$`, 'i')
  )
  if (taskStatusMatch) {
    const [, label, rawStatus] = taskStatusMatch
    const status = /^(?:done|complete|completed)$/i.test(rawStatus)
      ? 'done'
      : /^(?:in progress|doing)$/i.test(rawStatus)
        ? 'doing'
        : 'todo'
    return { type: 'update_task_status', label: cleanLabel(label), status }
  }

  const renameTaskMatch = message.match(new RegExp(`^${requestPrefix}rename\\s+(?:the\\s+)?task\\s+(.+?)\\s+to\\s+(.+)\\s*\\??$`, 'i'))
  if (renameTaskMatch) {
    return { type: 'rename_task', oldTitle: cleanLabel(renameTaskMatch[1]), newTitle: cleanLabel(renameTaskMatch[2]) }
  }

  const taskDueMatch = message.match(
    new RegExp(`^${requestPrefix}(?:set|change|update|move)\\s+(?:the\\s+)?(?:due\\s+date|deadline)\\s+(?:for\\s+)?(?:task\\s+)?(.+?)\\s+to\\s+(\\d{4}-\\d{2}-\\d{2})(?:\\s+at\\s+([01]\\d|2[0-3]):([0-5]\\d))?\\s*\\??$`, 'i')
  )
  if (taskDueMatch) {
    const [, label, dueDate, hour, minute] = taskDueMatch
    return {
      type: 'update_task_due',
      label: cleanLabel(label),
      dueDate,
      ...(hour && minute ? { dueTime: `${hour}:${minute}` } : {}),
    }
  }

  const taskPriorityMatch = message.match(
    new RegExp(`^${requestPrefix}(?:set|change|update)\\s+(?:the\\s+)?priority\\s+(?:of\\s+)?(?:task\\s+)?(.+?)\\s+to\\s+(low|normal|high|urgent)\\s*\\??$`, 'i')
  )
  if (taskPriorityMatch) {
    return {
      type: 'update_task_priority',
      label: cleanLabel(taskPriorityMatch[1]),
      priority: taskPriorityMatch[2].toLowerCase() as 'low' | 'normal' | 'high' | 'urgent',
    }
  }

  const updateEventMatch = message.match(
    new RegExp(`^${requestPrefix}(?:move|reschedule|update)\\s+(?:the\\s+)?event\\s+(.+?)\\s+to\\s+(\\d{4}-\\d{2}-\\d{2})\\s+from\\s+([01]\\d|2[0-3]):([0-5]\\d)\\s+to\\s+([01]\\d|2[0-3]):([0-5]\\d)\\s*\\??$`, 'i')
  )
  if (updateEventMatch) {
    const [, label, date, startHour, startMinute, endHour, endMinute] = updateEventMatch
    return {
      type: 'update_event',
      label: cleanLabel(label),
      date,
      startTime: `${startHour}:${startMinute}`,
      endTime: `${endHour}:${endMinute}`,
    }
  }

  if (
    /\b(?:add|create|schedule|put)\b(?:\s+\w+){0,5}\s+\b(?:event|session|meeting|appointment)\b/i.test(message) ||
    arabicEventIntent.test(message)
  ) {
    return { type: 'request_event_details' }
  }

  return null
}
