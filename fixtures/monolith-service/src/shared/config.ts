/**
 * Configuration loader with environment variable parsing,
 * validation, and default merging. Used by every module.
 */

type ConfigValue = string | number | boolean
type RawConfig = Record<string, ConfigValue>

interface AppConfig {
  port: number
  host: string
  dbUrl: string
  jwtSecret: string
  logLevel: string
  maxRequestSize: number
  corsOrigins: string[]
  rateLimitRpm: number
  workerConcurrency: number
  smtpHost: string
  smtpPort: number
  smtpUser: string
  smtpPass: string
  s3Bucket: string
  s3Region: string
  redisUrl: string
  featureFlags: Record<string, boolean>
}

const _defaults: AppConfig = {
  port: 3000,
  host: '0.0.0.0',
  dbUrl: '',
  jwtSecret: '',
  logLevel: 'info',
  maxRequestSize: 1024 * 1024,
  corsOrigins: [],
  rateLimitRpm: 60,
  workerConcurrency: 4,
  smtpHost: '',
  smtpPort: 587,
  smtpUser: '',
  smtpPass: '',
  s3Bucket: '',
  s3Region: 'us-east-1',
  redisUrl: '',
  featureFlags: {},
}

let _config: AppConfig | null = null
const _overrides: Partial<AppConfig> = {}
const _validators: Array<(c: AppConfig) => string | null> = []

function _parseNumber(val: string, fallback: number): number {
  const n = Number(val)
  return Number.isFinite(n) ? n : fallback
}

function _parseBool(val: string): boolean {
  return val === '1' || val.toLowerCase() === 'true' || val.toLowerCase() === 'yes'
}

function _parseList(val: string): string[] {
  return val.split(',').map(s => s.trim()).filter(Boolean)
}

function _parseFlags(val: string): Record<string, boolean> {
  const result: Record<string, boolean> = {}
  for (const part of _parseList(val)) {
    const [k, v = '1'] = part.split('=')
    if (k) result[k] = _parseBool(v)
  }
  return result
}

function _loadFromEnv(): RawConfig {
  const env: RawConfig = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v
  }
  return env
}

function _validate(cfg: AppConfig): void {
  const errors: string[] = []
  if (!cfg.dbUrl) errors.push('DB_URL is required')
  if (!cfg.jwtSecret || cfg.jwtSecret.length < 32) errors.push('JWT_SECRET must be at least 32 chars')
  for (const v of _validators) {
    const msg = v(cfg)
    if (msg) errors.push(msg)
  }
  if (errors.length) throw new Error(`Config invalid:\n${errors.join('\n')}`)
}

export function loadConfig(): AppConfig {
  if (_config) return _config
  const env = _loadFromEnv()
  _config = {
    ..._defaults,
    port: _parseNumber(String(env['PORT'] ?? _defaults.port), _defaults.port),
    host: String(env['HOST'] ?? _defaults.host),
    dbUrl: String(env['DB_URL'] ?? ''),
    jwtSecret: String(env['JWT_SECRET'] ?? ''),
    logLevel: String(env['LOG_LEVEL'] ?? _defaults.logLevel),
    maxRequestSize: _parseNumber(String(env['MAX_REQUEST_SIZE'] ?? _defaults.maxRequestSize), _defaults.maxRequestSize),
    corsOrigins: env['CORS_ORIGINS'] ? _parseList(String(env['CORS_ORIGINS'])) : [],
    rateLimitRpm: _parseNumber(String(env['RATE_LIMIT_RPM'] ?? _defaults.rateLimitRpm), _defaults.rateLimitRpm),
    workerConcurrency: _parseNumber(String(env['WORKER_CONCURRENCY'] ?? _defaults.workerConcurrency), _defaults.workerConcurrency),
    smtpHost: String(env['SMTP_HOST'] ?? ''),
    smtpPort: _parseNumber(String(env['SMTP_PORT'] ?? _defaults.smtpPort), _defaults.smtpPort),
    smtpUser: String(env['SMTP_USER'] ?? ''),
    smtpPass: String(env['SMTP_PASS'] ?? ''),
    s3Bucket: String(env['S3_BUCKET'] ?? ''),
    s3Region: String(env['S3_REGION'] ?? _defaults.s3Region),
    redisUrl: String(env['REDIS_URL'] ?? ''),
    featureFlags: env['FEATURE_FLAGS'] ? _parseFlags(String(env['FEATURE_FLAGS'])) : {},
    ..._overrides,
  }
  return _config
}

export function getConfig(): AppConfig {
  return _config ?? loadConfig()
}

export function addValidator(fn: (c: AppConfig) => string | null): void {
  _validators.push(fn)
}
