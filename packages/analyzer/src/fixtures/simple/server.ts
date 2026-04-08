import { formatDate, formatTime } from './utils.ts'

export function timestamp(): string {
  const now = new Date()
  return `${formatDate(now)} ${formatTime(now)}`
}
