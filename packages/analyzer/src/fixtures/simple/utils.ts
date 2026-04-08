export function formatDate(date: Date): string {
  return date.toISOString().split('T')[0] ?? ''
}

export function parseDate(str: string): Date {
  return new Date(str)
}

// internal helper — not exported
function pad(n: number): string {
  return String(n).padStart(2, '0')
}

export function formatTime(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}
