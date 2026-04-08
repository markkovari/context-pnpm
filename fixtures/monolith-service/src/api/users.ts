import { query, transaction } from '../shared/db.ts'
import { log } from '../shared/logger.ts'
import { getConfig } from '../shared/config.ts'

export interface User {
  id: number
  email: string
  name: string
  role: 'admin' | 'user' | 'readonly'
  createdAt: Date
}

export async function getUser(id: number): Promise<User | null> {
  const result = await query<User>('SELECT * FROM users WHERE id = $1', [id])
  log.debug('getUser', { id, found: result.rowCount > 0 })
  return result.rows[0] ?? null
}

export async function createUser(data: Omit<User, 'id' | 'createdAt'>): Promise<User> {
  const cfg = getConfig()
  log.info('createUser', { email: data.email, cfg: cfg.logLevel })
  return await transaction(async (q) => {
    const result = await q<User>(
      'INSERT INTO users (email, name, role) VALUES ($1, $2, $3) RETURNING *',
      [data.email, data.name, data.role]
    )
    return result.rows[0]!
  })
}

export async function listUsers(role?: string): Promise<User[]> {
  const sql = role
    ? 'SELECT * FROM users WHERE role = $1 ORDER BY created_at DESC'
    : 'SELECT * FROM users ORDER BY created_at DESC'
  const result = await query<User>(sql, role ? [role] : [])
  return result.rows
}
