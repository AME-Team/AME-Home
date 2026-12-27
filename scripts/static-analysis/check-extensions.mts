import { extname } from 'node:path'
import {
  formatError,
  getStringArray,
  isRecord,
  listRepoFiles,
  parseJsonUnknown,
  reportErrors,
  tryReadText,
  writeLine,
} from './lib.mts'

interface AnalysisConfig {
  version: number
  globalHooks: string[]
  extensions: Record<string, string[]>
  paths: Record<string, string[]>
  files: Record<string, string[]>
}

const HOOK_ID_PATTERN = /^\s*-\s+id:\s*['"]?([A-Za-z0-9_-]+)['"]?\s*$/gm

function isStringRecord(value: unknown): value is Record<string, string[]> {
  return isRecord(value) && Object.values(value).every((entry) => Array.isArray(entry))
}

function parseHookMap(value: unknown, label: string, errors: string[]): Record<string, string[]> {
  if (value === undefined) return {}
  if (!isRecord(value)) {
    errors.push(`${label}: expected an object`)
    return {}
  }
  if (!isStringRecord(value)) {
    errors.push(`${label}: every value must be an array of strings`)
    return {}
  }
  const result: Record<string, string[]> = {}
  for (const [key, hookValue] of Object.entries(value)) {
    result[key] = getStringArray(hookValue, `${label}.${key}`, errors)
  }
  return result
}

function loadConfig(errors: string[]): AnalysisConfig | undefined {
  let raw: unknown
  try {
    raw = parseJsonUnknown(
      tryReadText('.static-analysis.json', errors) ?? '',
      '.static-analysis.json',
    )
  } catch (error) {
    errors.push(formatError(error))
    return undefined
  }
  if (!isRecord(raw)) {
    errors.push('.static-analysis.json: root must be an object')
    return undefined
  }

  if (raw.version !== 1) errors.push('.static-analysis.json: version must be 1')

  const globalHooks = getStringArray(raw.globalHooks, 'globalHooks', errors)
  const parsedExtensions = parseHookMap(raw.extensions, 'extensions', errors)
  const extensions: Record<string, string[]> = {}
  for (const [extension, hooks] of Object.entries(parsedExtensions)) {
    if (!extension.startsWith('.') || extension.length < 2) {
      errors.push(`extensions.${extension}: extension must start with a dot`)
      continue
    }
    if (hooks.length === 0) {
      errors.push(`extensions.${extension}: at least one hook is required`)
      continue
    }
    extensions[extension] = hooks
  }

  return {
    version: 1,
    globalHooks,
    extensions,
    paths: parseHookMap(raw.paths, 'paths', errors),
    files: parseHookMap(raw.files, 'files', errors),
  }
}

function configuredHookIds(errors: string[]): Set<string> {
  const text = tryReadText('.pre-commit-config.yaml', errors)
  const hooks = new Set<string>()
  if (text === undefined) return hooks
  for (const match of text.matchAll(HOOK_ID_PATTERN)) {
    hooks.add(match[1].trim())
  }
  if (hooks.size === 0) errors.push('.pre-commit-config.yaml: no hook ids found')
  return hooks
}

function checkWiring(errors: string[]): void {
  const ciText = tryReadText('.github/workflows/check.yml', errors)
  if (ciText !== undefined && !ciText.includes('pre-commit run --all-files')) {
    errors.push('.github/workflows/check.yml: must run "pre-commit run --all-files"')
  }
  const huskyText = tryReadText('.husky/pre-commit', errors)
  if (huskyText !== undefined && !huskyText.includes('pre-commit run')) {
    errors.push('.husky/pre-commit: must run "pre-commit run"')
  }
}

function hooksForFile(file: string, config: AnalysisConfig, errors: string[]): string[] {
  const hooks = new Set(config.globalHooks)
  let classified = false

  const extension = extname(file).toLowerCase()
  if (extension.length > 0) {
    const extensionHooks = config.extensions[extension]
    if (Object.hasOwn(config.extensions, extension)) {
      classified = true
      for (const hook of extensionHooks) hooks.add(hook)
    }
  }

  for (const [prefix, prefixHooks] of Object.entries(config.paths)) {
    if (file.startsWith(prefix)) {
      classified = true
      for (const hook of prefixHooks) hooks.add(hook)
    }
  }

  for (const [exactFile, fileHooks] of Object.entries(config.files)) {
    if (file === exactFile) {
      classified = true
      for (const hook of fileHooks) hooks.add(hook)
    }
  }

  if (!classified) {
    errors.push(`${file}: unsupported file extension or path`)
  }
  return [...hooks].sort((left, right) => left.localeCompare(right))
}

function main(): void {
  const errors: string[] = []
  const config = loadConfig(errors)
  const configuredHooks = configuredHookIds(errors)
  checkWiring(errors)

  if (config === undefined) {
    reportErrors('Extension coverage check', errors)
    return
  }

  const files = listRepoFiles()
  const mappedHooks = new Set<string>(config.globalHooks)
  const extensions = new Set<string>()

  for (const file of files) {
    const extension = extname(file).toLowerCase()
    if (extension.length > 0) extensions.add(extension)
    const hooks = hooksForFile(file, config, errors)
    for (const hook of hooks) {
      mappedHooks.add(hook)
      if (!configuredHooks.has(hook)) {
        errors.push(`${file}: hook "${hook}" is missing from .pre-commit-config.yaml`)
      }
    }
  }

  for (const extension of Object.keys(config.extensions)) {
    if (!extensions.has(extension)) {
      errors.push(`extensions.${extension}: configured but not used by any repository file`)
    }
  }
  for (const hook of configuredHooks) {
    if (!mappedHooks.has(hook)) {
      errors.push(`.pre-commit-config.yaml: hook "${hook}" is not mapped in .static-analysis.json`)
    }
  }

  reportErrors('Extension coverage check', errors)
  if (errors.length === 0) {
    writeLine(
      `Extension coverage OK: ${String(files.length)} files, ${String(extensions.size)} extensions, ${String(configuredHooks.size)} hooks`,
    )
  }
}

main()
