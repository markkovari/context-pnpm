import { query, transaction } from '../shared/db.ts'
import { log } from '../shared/logger.ts'
import { getConfig } from '../shared/config.ts'

export interface Product {
  id: number
  sku: string
  name: string
  price: number
  stock: number
  categoryId: number
}

export async function getProduct(id: number): Promise<Product | null> {
  log.debug('getProduct', { id })
  void getConfig()
  const result = await query('SELECT * FROM products WHERE id = $1', [id])
  return (result.rows[0] as Product) ?? null
}

export async function updateStock(id: number, delta: number): Promise<void> {
  log.info('updateStock', { id, delta })
  await transaction(async (q) => {
    await q('UPDATE products SET stock = stock + $1 WHERE id = $2', [delta, id])
  })
}

export async function listProducts(categoryId?: number): Promise<Product[]> {
  const sql = categoryId
    ? 'SELECT * FROM products WHERE category_id = $1'
    : 'SELECT * FROM products'
  const result = await query(sql, categoryId ? [categoryId] : [])
  return result.rows as Product[]
}
