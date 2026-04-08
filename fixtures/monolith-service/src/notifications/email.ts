import { log } from '../shared/logger.ts'
import { getConfig } from '../shared/config.ts'
import { query } from '../shared/db.ts'

export interface EmailMessage {
  to: string
  subject: string
  body: string
  html?: string
}

export async function sendEmail(msg: EmailMessage): Promise<void> {
  const cfg = getConfig()
  log.info('sendEmail', { to: msg.to, subject: msg.subject, smtp: cfg.smtpHost })
  await query(
    'INSERT INTO email_log (to_addr, subject, sent_at) VALUES ($1, $2, NOW())',
    [msg.to, msg.subject]
  )
}

export async function sendBulkEmail(messages: EmailMessage[]): Promise<void> {
  log.info('sendBulkEmail', { count: messages.length })
  await Promise.all(messages.map(sendEmail))
}
