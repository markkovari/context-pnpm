import { formatCurrency, formatDate, toQueryString } from '../utils/format.ts'

export interface Product {
  id: string
  name: string
  price: number
  createdAt: Date
}

export interface ProductListResponse {
  items: Product[]
  total: number
}

/** Format a product for display */
export function formatProduct(product: Product): string {
  return `${product.name} — ${formatCurrency(product.price)} (added ${formatDate(product.createdAt)})`
}

/** Build the products API URL with optional filters */
export function buildProductsUrl(baseUrl: string, filters: Record<string, string>): string {
  return `${baseUrl}/products${toQueryString(filters)}`
}

/** Fetch products from the API */
export async function fetchProducts(baseUrl: string, filters: Record<string, string> = {}): Promise<ProductListResponse> {
  const url = buildProductsUrl(baseUrl, filters)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`)
  return res.json() as Promise<ProductListResponse>
}
