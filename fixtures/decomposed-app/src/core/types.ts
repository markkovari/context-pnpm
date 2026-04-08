/** Domain types — almost entirely surface, very few hidden implementation lines. */

export type UserId = number
export type ProductId = number
export type OrderId = number

export interface User {
  id: UserId
  email: string
  name: string
  role: 'admin' | 'user'
}

export interface Product {
  id: ProductId
  name: string
  price: number
  stock: number
}

export interface OrderLine {
  productId: ProductId
  qty: number
  unitPrice: number
}

export interface Order {
  id: OrderId
  userId: UserId
  lines: OrderLine[]
  total: number
  createdAt: Date
}

export type Result<T, E = Error> =
  | { ok: true; value: T }
  | { ok: false; error: E }

export function ok<T>(value: T): Result<T> {
  return { ok: true, value }
}

export function err<E = Error>(error: E): Result<never, E> {
  return { ok: false, error }
}
