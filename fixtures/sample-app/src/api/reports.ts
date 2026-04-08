import { formatCurrency, formatDate, pluralize } from '../utils/format.ts'

export interface SalesReport {
  startDate: Date
  endDate: Date
  totalRevenue: number
  orderCount: number
}

/** Format a sales report as a human-readable summary */
export function formatSalesReport(report: SalesReport): string {
  const period = `${formatDate(report.startDate)} – ${formatDate(report.endDate)}`
  const revenue = formatCurrency(report.totalRevenue)
  const orders = pluralize('order', report.orderCount)
  return `Sales report (${period}): ${revenue} across ${report.orderCount} ${orders}`
}

/** Compute average order value */
export function averageOrderValue(report: SalesReport): number {
  if (report.orderCount === 0) return 0
  return report.totalRevenue / report.orderCount
}
