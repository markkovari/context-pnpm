import { parse } from '@typescript-eslint/typescript-estree'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'

export interface ImportEdge {
  fromFile: string
  toSource: string // raw import specifier as written in source
  namedBindings: string[] // imported names, empty if namespace/default only
}

export interface ExportedSymbol {
  name: string
  startLine: number
  endLine: number
}

export interface ParsedFile {
  filePath: string
  source: string
  imports: ImportEdge[]
  exports: ExportedSymbol[]
}

export function parseFile(filePath: string): ParsedFile {
  const source = readFileSync(filePath, 'utf-8')
  const ast = parse(source, {
    jsx: filePath.endsWith('.tsx') || filePath.endsWith('.jsx'),
    loc: true,
    range: false,
    errorOnUnknownASTType: false,
    allowInvalidAST: true,
  })

  const imports: ImportEdge[] = []
  const exports: ExportedSymbol[] = []

  for (const node of ast.body) {
    // import declarations: import { a, b } from './foo'
    if (node.type === 'ImportDeclaration') {
      const named = node.specifiers
        .filter((s): s is import('@typescript-eslint/typescript-estree').TSESTree.ImportSpecifier => s.type === 'ImportSpecifier')
        .map((s) => s.local.name)
      imports.push({
        fromFile: filePath,
        toSource: String(node.source.value),
        namedBindings: named,
      })
    }

    // export declarations
    if (
      node.type === 'ExportNamedDeclaration' ||
      node.type === 'ExportDefaultDeclaration'
    ) {
      const loc = node.loc
      if (!loc) continue

      if (node.type === 'ExportDefaultDeclaration') {
        exports.push({ name: 'default', startLine: loc.start.line, endLine: loc.end.line })
        continue
      }

      // named export with inline declaration
      if (node.declaration) {
        const decl = node.declaration
        if (
          decl.type === 'FunctionDeclaration' ||
          decl.type === 'ClassDeclaration'
        ) {
          if (decl.id) {
            exports.push({ name: decl.id.name, startLine: loc.start.line, endLine: loc.end.line })
          }
        } else if (decl.type === 'VariableDeclaration') {
          for (const declarator of decl.declarations) {
            if (declarator.id.type === 'Identifier') {
              exports.push({ name: declarator.id.name, startLine: loc.start.line, endLine: loc.end.line })
            }
          }
        } else if (decl.type === 'TSTypeAliasDeclaration' || decl.type === 'TSInterfaceDeclaration') {
          exports.push({ name: decl.id.name, startLine: loc.start.line, endLine: loc.end.line })
        } else if (decl.type === 'TSEnumDeclaration') {
          exports.push({ name: decl.id.name, startLine: loc.start.line, endLine: loc.end.line })
        }
      }

      // export { a, b } or export { a as b }
      for (const specifier of node.specifiers) {
        if (specifier.type === 'ExportSpecifier') {
          const exported = specifier.exported
          const name = exported.type === 'Identifier' ? exported.name : String((exported as unknown as { value: unknown }).value)
          exports.push({ name, startLine: loc.start.line, endLine: loc.end.line })
        }
      }
    }

    // export * from './foo' — re-export, no named symbols from this file's perspective
    if (node.type === 'ExportAllDeclaration') {
      // treated as a transparent re-export; importers see through to the source
      // we record it as a wildcard import so graph can follow it
      imports.push({
        fromFile: filePath,
        toSource: String(node.source.value),
        namedBindings: ['*'],
      })
    }
  }

  return { filePath, source, imports, exports }
}

export function resolveImportPath(
  fromFile: string,
  toSource: string,
): string | null {
  if (!toSource.startsWith('.')) return null // external package

  const base = resolve(dirname(fromFile), toSource)

  // NodeNext / ESM style: imports written as .js but files are .ts on disk.
  // Strip any existing extension so we can probe all candidates uniformly.
  const baseWithoutExt = base.replace(/\.(js|jsx|ts|tsx|mjs|cjs)$/, '')

  // Probe order: .ts before .js so TypeScript source is preferred over compiled output.
  const probeExtensions = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']

  // try exact path with each extension
  for (const ext of probeExtensions) {
    const candidate = baseWithoutExt + ext
    try {
      readFileSync(candidate)
      return candidate
    } catch {
      // not found, try next
    }
  }

  // try index file
  for (const ext of probeExtensions) {
    const candidate = resolve(baseWithoutExt, `index${ext}`)
    try {
      readFileSync(candidate)
      return candidate
    } catch {
      // not found
    }
  }

  return null
}
