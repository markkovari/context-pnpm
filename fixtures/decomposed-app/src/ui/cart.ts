import type { Order, OrderLine } from '../core/types.ts'
import { roundTo, sumBy } from '../core/math.ts'
import { formatPrice } from '../utils/format.ts'

export function calcTotal(lines: OrderLine[]): number {
  return roundTo(sumBy(lines, l => l.qty * l.unitPrice), 2)
}

export function renderCartSummary(order: Order): string {
  const total = formatPrice(order.total * 100)
  return `${order.lines.length} items — ${total}`
}
