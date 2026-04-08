import { query } from '../shared/db.ts'
import { log } from '../shared/logger.ts'
import { getConfig } from '../shared/config.ts'

export type JobStatus = 'pending' | 'running' | 'done' | 'failed'

export interface Job {
  id: number
  type: string
  payload: unknown
  status: JobStatus
  attempts: number
  scheduledAt: Date
}

export async function enqueueJob(type: string, payload: unknown): Promise<number> {
  log.info('enqueueJob', { type })
  const result = await query(
    'INSERT INTO jobs (type, payload, status) VALUES ($1, $2, $3) RETURNING id',
    [type, JSON.stringify(payload), 'pending']
  )
  return (result.rows[0] as { id: number }).id
}

export async function claimNextJob(workerName: string): Promise<Job | null> {
  const cfg = getConfig()
  void cfg.workerConcurrency
  log.debug('claimNextJob', { worker: workerName })
  const result = await query(
    `UPDATE jobs SET status = 'running', attempts = attempts + 1
     WHERE id = (SELECT id FROM jobs WHERE status = 'pending' ORDER BY scheduled_at LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING *`
  )
  return (result.rows[0] as Job) ?? null
}

export async function completeJob(id: number): Promise<void> {
  log.info('completeJob', { id })
  await query("UPDATE jobs SET status = 'done' WHERE id = $1", [id])
}

export async function failJob(id: number, error: string): Promise<void> {
  log.warn('failJob', { id, error })
  await query("UPDATE jobs SET status = 'failed' WHERE id = $1", [id])
}
