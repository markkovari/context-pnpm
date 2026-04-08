import type { Product } from '../core/types.ts'
import { clamp } from '../core/math.ts'
import { formatPrice, formatDate } from '../utils/format.ts'

export function renderProduct(p: Product, asOf: Date): string {
  const price = formatPrice(p.price * 100)
  const date = formatDate(asOf)
  const stock = clamp(p.stock, 0, 999)
  return `${p.name} — ${price} (${stock} in stock as of ${date})`
}
