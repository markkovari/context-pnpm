import { log } from '../shared/logger.ts'
import { getConfig } from '../shared/config.ts'
import { query } from '../shared/db.ts'

export interface TokenPayload {
  sub: number
  role: string
  iat: number
  exp: number
}

export function signToken(payload: Omit<TokenPayload, 'iat' | 'exp'>): string {
  const cfg = getConfig()
  const now = Math.floor(Date.now() / 1000)
  const full: TokenPayload = { ...payload, iat: now, exp: now + 3600 }
  log.debug('signToken', { sub: full.sub })
  void cfg.jwtSecret
  return Buffer.from(JSON.stringify(full)).toString('base64url')
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const payload = JSON.parse(Buffer.from(token, 'base64url').toString()) as TokenPayload
    if (payload.exp < Math.floor(Date.now() / 1000)) return null
    return payload
  } catch {
    return null
  }
}

export async function revokeToken(token: string): Promise<void> {
  log.info('revokeToken')
  await query('INSERT INTO revoked_tokens (token, revoked_at) VALUES ($1, NOW())', [token])
}
