import { createEvent, listEvents, updateEvent } from '@/lib/events'
import { createTask, listTasks, updateTask } from '@/lib/tasks'
import { isValidDate, type DirectAction } from './actionParser'

export { parseDirectActionRequest } from './actionParser'
export type { DirectAction } from './actionParser'

export interface DirectActionResult {
  content: string
  changed: boolean
}

const normalize = (value: string): string => value.trim().replace(/^["']|["']$/g, '').toLocaleLowerCase()
type ActionLanguage = 'ar' | 'en'

function validDateAndTime(date: string, startTime: string, endTime: string): boolean {
  return isValidDate(date) && startTime < endTime
}

export async function executeDirectAction(action: DirectAction, language: ActionLanguage = 'en'): Promise<DirectActionResult> {
  const result = (english: string, arabic: string, changed: boolean): DirectActionResult => ({
    content: language === 'ar' ? arabic : english,
    changed,
  })

  if (action.type === 'request_event_details') {
    return result(
      'I haven’t changed your schedule yet. Send the session title, date (YYYY-MM-DD), and start/end times (HH:MM), for example: “Add session Study group on 2026-12-10 from 14:00 to 15:00.”',
      'لم أضف الجلسة بعد. أرسل اسمها والتاريخ بصيغة YYYY-MM-DD ووقت البداية والنهاية بصيغة HH:MM، مثل: «أضف جلسة مراجعة يوم 2026-12-10 من 14:00 إلى 15:00».',
      false
    )
  }

  if (action.type === 'create_task') {
    if (!action.title.trim()) return result('I couldn’t add that task because its title is empty.', 'لم أتمكن من إضافة المهمة لأن عنوانها فارغ.', false)
    if (action.title.length > 120) return result('Please shorten the task title to 120 characters or fewer.', 'اختصر عنوان المهمة إلى 120 حرفًا أو أقل.', false)
    const task = await createTask({ title: action.title })
    return result(`Done — I added “${task.title}” to your Tasks list.`, `تمت الإضافة — أضفت “${task.title}” إلى قائمة المهام.`, true)
  }

  if (action.type === 'create_event') {
    if (!action.title.trim()) return result('I couldn’t add that event because its title is empty.', 'لم أتمكن من إضافة الحدث لأن عنوانه فارغ.', false)
    if (action.title.length > 60) return result('Please shorten the event title to 60 characters or fewer.', 'اختصر عنوان الحدث إلى 60 حرفًا أو أقل.', false)
    if (!validDateAndTime(action.date, action.startTime, action.endTime)) {
      return result('I couldn’t add that event: check the date and make sure the end time is later than the start time.', 'لم أتمكن من إضافة الحدث. تحقق من التاريخ واجعل وقت النهاية بعد وقت البداية.', false)
    }
    const event = await createEvent(action)
    return result(`Done — I added “${event.title}” on ${action.date}, ${action.startTime}–${action.endTime}.`, `تمت الإضافة — أضفت “${event.title}” يوم ${action.date}، من ${action.startTime} إلى ${action.endTime}.`, true)
  }

  if (
    action.type === 'update_task_status' ||
    action.type === 'rename_task' ||
    action.type === 'update_task_due' ||
    action.type === 'update_task_priority'
  ) {
    const label = action.type === 'rename_task' ? action.oldTitle : action.label
    const matches = (await listTasks()).filter(task =>
      !task.deletedAt && (task.id === label || normalize(task.title) === normalize(label))
    )
    if (matches.length !== 1) {
      return {
        ...result(
          matches.length
            ? `I found more than one task named “${label}”. Please identify the exact task.`
            : `I couldn’t find a task named “${label}”.`,
          matches.length
            ? `وجدت أكثر من مهمة باسم “${label}”. حدّد المهمة المقصودة بدقة.`
            : `لم أجد مهمة باسم “${label}”.`,
          false
        ),
      }
    }

    if (action.type === 'update_task_status') {
      await updateTask(matches[0].id, { status: action.status })
      const stateName = action.status === 'done' ? 'complete' : action.status === 'doing' ? 'in progress' : 'to do'
      const arabicState = action.status === 'done' ? 'مكتملة' : action.status === 'doing' ? 'قيد التنفيذ' : 'للقيام بها'
      return result(`Done — I marked “${matches[0].title}” as ${stateName}.`, `تم — حدّثت حالة “${matches[0].title}” إلى ${arabicState}.`, true)
    }
    if (action.type === 'rename_task') {
      if (!action.newTitle.trim()) return result('I couldn’t rename that task because the new title is empty.', 'لم أتمكن من تغيير اسم المهمة لأن العنوان الجديد فارغ.', false)
      if (action.newTitle.length > 120) return result('Please shorten the task title to 120 characters or fewer.', 'اختصر عنوان المهمة إلى 120 حرفًا أو أقل.', false)
      await updateTask(matches[0].id, { title: action.newTitle })
      return result(`Done — I renamed the task to “${action.newTitle}”.`, `تم — غيّرت اسم المهمة إلى “${action.newTitle}”.`, true)
    }
    if (action.type === 'update_task_due') {
      if (!isValidDate(action.dueDate)) return result('I couldn’t update that task: the due date is not valid.', 'لم أتمكن من تحديث المهمة لأن تاريخ التسليم غير صالح.', false)
      await updateTask(matches[0].id, { dueDate: action.dueDate, ...(action.dueTime ? { dueTime: action.dueTime } : {}) })
      return result(`Done — I updated “${matches[0].title}” to be due ${action.dueDate}${action.dueTime ? ` at ${action.dueTime}` : ''}.`, `تم — حدّثت موعد تسليم “${matches[0].title}” إلى ${action.dueDate}${action.dueTime ? ` الساعة ${action.dueTime}` : ''}.`, true)
    }
    await updateTask(matches[0].id, { priority: action.priority })
    const arabicPriority = action.priority === 'low' ? 'منخفضة' : action.priority === 'high' ? 'عالية' : action.priority === 'urgent' ? 'عاجلة' : 'عادية'
    return result(`Done — I set “${matches[0].title}” to ${action.priority} priority.`, `تم — ضبطت أولوية “${matches[0].title}” على ${arabicPriority}.`, true)
  }

  if (!validDateAndTime(action.date, action.startTime, action.endTime)) {
    return result('I couldn’t move that event: check the date and make sure the end time is later than the start time.', 'لم أتمكن من نقل الحدث. تحقق من التاريخ واجعل وقت النهاية بعد وقت البداية.', false)
  }
  const matches = (await listEvents()).filter(event =>
    !event.deletedAt && (event.id === action.label || normalize(event.title) === normalize(action.label))
  )
  if (matches.length !== 1) {
    return {
      ...result(
        matches.length
          ? `I found more than one event named “${action.label}”. Please identify the exact event.`
          : `I couldn’t find an event named “${action.label}”.`,
        matches.length
          ? `وجدت أكثر من حدث باسم “${action.label}”. حدّد الحدث المقصود بدقة.`
          : `لم أجد حدثًا باسم “${action.label}”.`,
        false
      ),
    }
  }
  await updateEvent(matches[0].id, { date: action.date, startTime: action.startTime, endTime: action.endTime })
  return result(`Done — I moved “${matches[0].title}” to ${action.date}, ${action.startTime}–${action.endTime}.`, `تم — نقلت “${matches[0].title}” إلى ${action.date}، من ${action.startTime} إلى ${action.endTime}.`, true)
}
