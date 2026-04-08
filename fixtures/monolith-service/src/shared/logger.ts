/**
 * Structured logger used by every module.
 * Large internal state machine, tiny public surface.
 */

type LogLevel = 'debug' | 'info' | 'warn' | 'error'
type LogEntry = { ts: number; level: LogLevel; msg: string; data?: unknown; traceId?: string }

const _buffer: LogEntry[] = []
const _maxBuffer = 500
let _level: LogLevel = 'info'
const _levelOrder: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }
const _transports: Array<(entry: LogEntry) => void> = []
const _contextStack: Array<Record<string, unknown>> = []

function _shouldLog(level: LogLevel): boolean {
  return _levelOrder[level] >= _levelOrder[_level]
}

function _serialize(data: unknown): string {
  try {
    return JSON.stringify(data, (_k, v) =>
      typeof v === 'bigint' ? v.toString() :
      v instanceof Error ? { message: v.message, stack: v.stack } : v
    )
  } catch {
    return String(data)
  }
}

function _formatEntry(entry: LogEntry): string {
  const ts = new Date(entry.ts).toISOString()
  const data = entry.data ? ` ${_serialize(entry.data)}` : ''
  const trace = entry.traceId ? ` [${entry.traceId}]` : ''
  return `${ts} [${entry.level.toUpperCase()}]${trace} ${entry.msg}${data}`
}

function _flush(): void {
  const entries = _buffer.splice(0, _buffer.length)
  for (const entry of entries) {
    for (const t of _transports) t(entry)
    console.log(_formatEntry(entry))
  }
}

function _write(level: LogLevel, msg: string, data?: unknown): void {
  if (!_shouldLog(level)) return
  const ctx = _contextStack[_contextStack.length - 1] ?? {}
  const entry: LogEntry = { ts: Date.now(), level, msg, data: { ...ctx, ...(data as object) } }
  _buffer.push(entry)
  if (_buffer.length >= _maxBuffer) _flush()
}

export function setLevel(level: LogLevel): void { _level = level }
export function addTransport(fn: (entry: LogEntry) => void): void { _transports.push(fn) }

export const log = {
  debug: (msg: string, data?: unknown) => _write('debug', msg, data),
  info: (msg: string, data?: unknown) => _write('info', msg, data),
  warn: (msg: string, data?: unknown) => _write('warn', msg, data),
  error: (msg: string, data?: unknown) => _write('error', msg, data),
}

export function withContext<T>(ctx: Record<string, unknown>, fn: () => T): T {
  _contextStack.push(ctx)
  try { return fn() }
  finally { _contextStack.pop() }
}
