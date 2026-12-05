import type { Data, Ev, State } from './types'

export function forStudentSection(s: State, data: Data): Ev[] {
  const events = data.schedules[String(s.section)] ?? []
  if (s.faculty !== 'bas' || s.level !== 1 || s.isProvisionalStudent !== false) return events
  return events.filter(event => event.course !== 'ENG-PRV')
}
