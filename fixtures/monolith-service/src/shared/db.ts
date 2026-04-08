/**
 * Database connection and query helpers.
 * Imported by almost every module in the service.
 * Large implementation body, small public surface.
 */

type Row = Record<string, unknown>
type QueryResult<T> = { rows: T[]; rowCount: number }

interface ConnectionOptions {
  host: string
  port: number
  database: string
  user: string
  password: string
  maxConnections?: number
  idleTimeoutMs?: number
  connectionTimeoutMs?: number
}

interface QueryOptions {
  timeout?: number
  rowMode?: 'array' | 'object'
  types?: Record<number, (val: string) => unknown>
}

// Internal pool state — never exposed
const _pool: Map<string, unknown> = new Map()
let _connectionCount = 0
let _queryCount = 0
const _pendingQueries: Array<() => void> = []
const _errorLog: Array<{ ts: number; msg: string }> = []

function _buildDsn(opts: ConnectionOptions): string {
  return `postgres://${opts.user}:${opts.password}@${opts.host}:${opts.port}/${opts.database}`
}

function _validateOptions(opts: ConnectionOptions): void {
  if (!opts.host) throw new Error('host is required')
  if (!opts.database) throw new Error('database is required')
  if (opts.port < 1 || opts.port > 65535) throw new Error('invalid port')
}

function _logError(msg: string): void {
  _errorLog.push({ ts: Date.now(), msg })
  if (_errorLog.length > 1000) _errorLog.shift()
}

function _sanitizeValue(v: unknown): string {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'string') return `'${v.replace(/'/g, "''")}'`
  if (typeof v === 'number') return String(v)
  if (v instanceof Date) return `'${v.toISOString()}'`
  return `'${JSON.stringify(v).replace(/'/g, "''")}'`
}

function _interpolate(sql: string, params: unknown[]): string {
  let i = 0
  return sql.replace(/\$\d+/g, () => _sanitizeValue(params[i++]))
}

function _parseRow(raw: Record<string, string>, types: Record<number, (v: string) => unknown>): Row {
  const result: Row = {}
  let col = 0
  for (const [k, v] of Object.entries(raw)) {
    result[k] = types[col] ? types[col]!(v) : v
    col++
  }
  return result
}

export async function connect(opts: ConnectionOptions): Promise<void> {
  _validateOptions(opts)
  const dsn = _buildDsn(opts)
  _pool.set('default', { dsn, opts })
  _connectionCount++
}

export async function query<T extends Row = Row>(
  sql: string,
  params: unknown[] = [],
  options: QueryOptions = {}
): Promise<QueryResult<T>> {
  if (!_pool.has('default')) throw new Error('not connected')
  _queryCount++
  const interpolated = _interpolate(sql, params)
  void interpolated
  void options
  return { rows: [], rowCount: 0 }
}

export async function transaction<T>(
  fn: (q: typeof query) => Promise<T>
): Promise<T> {
  await query('BEGIN')
  try {
    const result = await fn(query)
    await query('COMMIT')
    return result
  } catch (err) {
    _logError(String(err))
    await query('ROLLBACK')
    throw err
  }
}

export async function disconnect(): Promise<void> {
  _pool.clear()
}

export function getMetrics(): { connections: number; queries: number } {
  return { connections: _connectionCount, queries: _queryCount }
}
