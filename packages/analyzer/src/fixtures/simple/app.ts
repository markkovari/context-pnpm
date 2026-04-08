import { formatDate } from './utils.ts'

export function greet(name: string): string {
  return `Hello ${name}, today is ${formatDate(new Date())}`
}
