import { query } from '../shared/db.ts'
import { log } from '../shared/logger.ts'
import { getConfig } from '../shared/config.ts'

export interface ReportRow {
  date: string
  revenue: number
  orders: number
  users: number
}

export async function getDailyReport(from: Date, to: Date): Promise<ReportRow[]> {
  const cfg = getConfig()
  log.info('getDailyReport', { from, to, level: cfg.logLevel })
  const result = await query(
    `SELECT date_trunc('day', created_at) as date,
            SUM(total) as revenue,
            COUNT(*) as orders
     FROM orders WHERE created_at BETWEEN $1 AND $2
     GROUP BY 1 ORDER BY 1`,
    [from, to]
  )
  return result.rows as ReportRow[]
}

export async function getUserGrowthReport(days: number): Promise<ReportRow[]> {
  log.debug('getUserGrowthReport', { days })
  const result = await query(
    `SELECT date_trunc('day', created_at) as date, COUNT(*) as users
     FROM users WHERE created_at > NOW() - INTERVAL '${days} days'
     GROUP BY 1 ORDER BY 1`
  )
  return result.rows as ReportRow[]
}
