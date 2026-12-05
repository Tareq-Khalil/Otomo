import { getAccessToken } from '@/lib/sync'

export { isSexualChatRequest } from './moderationPolicy'

const URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '')
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export type ModerationReportStatus = 'new' | 'reviewed' | 'dismissed' | 'warned'

export interface ModerationReport {
  id: string
  user_id: string
  content: string
  status: ModerationReportStatus
  created_at: string
  expires_at: string
}

export interface OtomoWarning {
  id: string
  message: string
  created_at: string
}

async function request(path: string, method: string, token: string, body?: unknown): Promise<Response> {
  if (!URL || !KEY) throw new Error('Moderation reports require Supabase to be configured.')
  const response = await fetch(`${URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(method === 'POST' ? { Prefer: 'return=minimal' } : {}),
      ...(method === 'PATCH' ? { Prefer: 'return=representation' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: `HTTP ${response.status}` })) as { message?: string }
    throw new Error(error.message || `Moderation request failed: ${response.status}`)
  }
  return response
}

export async function reportSexualChat(message: string): Promise<{ stored: boolean }> {
  const token = await getAccessToken()
  if (!token) return { stored: false }
  await request('otomo_moderation_reports', 'POST', token, {
    content: message.slice(0, 4000),
  })
  return { stored: true }
}

export async function listModerationReports(token: string): Promise<ModerationReport[]> {
  const response = await request(
    'otomo_moderation_reports?select=id,user_id,content,status,created_at,expires_at&expires_at=gt.' +
      encodeURIComponent(new Date().toISOString()) +
      '&order=created_at.desc',
    'GET',
    token
  )
  return response.json() as Promise<ModerationReport[]>
}

export async function updateModerationReport(
  token: string,
  id: string,
  status: Exclude<ModerationReportStatus, 'warned'>
): Promise<void> {
  const response = await request(
    `otomo_moderation_reports?id=eq.${encodeURIComponent(id)}`,
    'PATCH',
    token,
    { status }
  )
  const rows = await response.json() as { id: string }[]
  if (!rows.some(row => row.id === id)) throw new Error('This report could not be updated; it may have expired or already been handled.')
}

export async function sendModerationWarning(token: string, reportId: string, message: string): Promise<void> {
  const response = await request('rpc/send_otomo_warning', 'POST', token, {
    p_report_id: reportId,
    p_message: message.trim().slice(0, 500),
  })
  await response.text()
}

export async function listMyWarnings(token: string): Promise<OtomoWarning[]> {
  const response = await request(
    'otomo_user_warnings?select=id,message,created_at&revoked_at=is.null&read_at=is.null&order=created_at.desc',
    'GET',
    token
  )
  return response.json() as Promise<OtomoWarning[]>
}

export async function acknowledgeWarning(token: string, warningId: string): Promise<void> {
  const response = await request('rpc/acknowledge_otomo_warning', 'POST', token, {
    p_warning_id: warningId,
  })
  await response.text()
}
