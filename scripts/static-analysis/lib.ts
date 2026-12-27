import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, relative as relativePath, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TextDecoder } from 'node:util'

export const ROOT: string = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

export function listRepoFiles(): string[] {
  const output = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  )
  return output
    .split('\0')
    .filter((file) => file.length > 0 && existsSync(resolve(ROOT, file)))
    .map((file) => file.replaceAll('\\', '/'))
    .sort((left, right) => left.localeCompare(right))
}

export function normalizeFileArg(input: string): string {
  const absolute = resolve(ROOT, input)
  const relative = relativePath(ROOT, absolute).replaceAll('\\', '/')
  if (relative.startsWith('..') || relative === '') {
    throw new Error(`File is outside the repository: ${input}`)
  }
  return relative
}

export function selectFiles(args: string[], fallback: () => string[]): string[] {
  const files = args.length > 0 ? args.map(normalizeFileArg) : fallback()
  return [...new Set(files)].sort((left, right) => left.localeCompare(right))
}

export function readBytes(relativeFile: string): Buffer {
  return readFileSync(resolve(ROOT, relativeFile))
}

export function decodeUtf8(buffer: Buffer, label: string): string {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  try {
    return decoder.decode(buffer)
  } catch {
    throw new Error(`${label}: invalid UTF-8`)
  }
}

export function readText(relativeFile: string): string {
  return decodeUtf8(readBytes(relativeFile), relativeFile)
}

export function tryReadText(relativeFile: string, errors: string[]): string | undefined {
  try {
    return readText(relativeFile)
  } catch (error) {
    errors.push(formatError(error))
    return undefined
  }
}

export function parseJsonUnknown(text: string, label: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch (error) {
    throw new Error(`${label}: ${formatError(error)}`)
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value)
}

export function getStringArray(value: unknown, label: string, errors: string[]): string[] {
  if (!isUnknownArray(value)) {
    errors.push(`${label}: expected an array of strings`)
    return []
  }
  const result: string[] = []
  value.forEach((entry, index) => {
    if (typeof entry !== 'string') {
      errors.push(`${label}[${String(index)}]: expected a string`)
      return
    }
    result.push(entry)
  })
  return result
}

export function formatError(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

export function reportErrors(title: string, errors: string[]): void {
  if (errors.length === 0) return
  console.error(`${title}: ${String(errors.length)} issue(s) found`)
  for (const error of errors) {
    console.error(`  - ${error}`)
  }
  process.exitCode = 1
}

export function writeLine(message: string): void {
  process.stdout.write(`${message}\n`)
}
