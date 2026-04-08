import { formatDate, truncate } from '../utils/format.ts'

export interface User {
  id: string
  email: string
  displayName: string
  createdAt: Date
}

export interface Session {
  token: string
  user: User
  expiresAt: Date
}

/** Format a session summary for logging */
export function formatSessionSummary(session: Session): string {
  const name = truncate(session.user.displayName, 30)
  const expiry = formatDate(session.expiresAt)
  return `Session[${session.token.slice(0, 8)}…] user="${name}" expires=${expiry}`
}

/** Check if a session has expired */
export function isExpired(session: Session): boolean {
  return session.expiresAt < new Date()
}

/** Create a new session object */
export function createSession(token: string, user: User, ttlMs = 86_400_000): Session {
  return {
    token,
    user,
    expiresAt: new Date(Date.now() + ttlMs),
  }
}
