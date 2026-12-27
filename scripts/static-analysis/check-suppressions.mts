import {
  decodeUtf8,
  formatError,
  listRepoFiles,
  readBytes,
  reportErrors,
  selectFiles,
  writeLine,
} from './lib.mts'

interface SuppressionPattern {
  label: string
  regex: RegExp
}

const dash = '-'
const colon = ':'
const space = ' '

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function makePattern(label: string, token: string, wordBoundary = false): SuppressionPattern {
  const escaped = token
    .split(space)
    .map((part) => escapeRegExp(part))
    .join('\\s+')
  return {
    label,
    regex: new RegExp(wordBoundary ? `\\b${escaped}\\b` : escaped),
  }
}

const patterns: SuppressionPattern[] = [
  makePattern('ESLint disable directive', ['eslint', 'disable'].join(dash)),
  makePattern('ESLint enable directive', ['eslint', 'enable'].join(dash)),
  makePattern('TypeScript ignore directive', ['@ts', 'ignore'].join(dash)),
  makePattern('TypeScript expect-error directive', ['@ts', 'expect', 'error'].join(dash)),
  makePattern('TypeScript nocheck directive', ['@ts', 'nocheck'].join(dash)),
  makePattern('Prettier ignore directive', ['prettier', 'ignore'].join(dash)),
  makePattern('Stylelint disable directive', ['stylelint', 'disable'].join(dash)),
  makePattern('Stylelint enable directive', ['stylelint', 'enable'].join(dash)),
  makePattern('Markdownlint disable directive', ['markdownlint', 'disable'].join(dash)),
  makePattern('Markdownlint enable directive', ['markdownlint', 'enable'].join(dash)),
  makePattern('Markdownlint configure directive', ['markdownlint', 'configure', 'file'].join(dash)),
  makePattern('YAML lint disable directive', ['yamllint', 'disable'].join(space)),
  makePattern('Shell lint disable directive', ['shellcheck', 'disable'].join(space)),
  makePattern('Spelling ignore directive', ['codespell', 'ignore'].join(colon)),
  makePattern('Secret scanner allow directive', ['gitleaks', 'allow'].join(colon)),
  makePattern(
    'Secret scanner allowlist comment',
    ['pragma', ['allowlist', 'secret'].join(space)].join(`${colon}${space}`),
  ),
  makePattern('Type-checker ignore comment', ['type', 'ignore'].join(`${colon}${space}`)),
  makePattern('Pyright ignore comment', ['pyright', 'ignore'].join(`${colon}${space}`)),
  makePattern('Python lint suppression comment', ['no', 'qa'].join(''), true),
  makePattern('Pylint disable directive', ['pylint', 'disable'].join(`${colon}${space}`)),
  makePattern('Python security suppression comment', ['no', 'sec'].join(''), true),
  makePattern('Semgrep skip directive', ['nose', 'mgrep'].join(''), true),
  makePattern('Coverage ignore directive (Istanbul)', ['istanbul', 'ignore'].join(space)),
  makePattern('Coverage ignore directive (c8)', ['c8', 'ignore'].join(space)),
  makePattern('Coverage ignore directive (v8)', ['v8', 'ignore'].join(space)),
  makePattern('Webpack ignore comment', ['webpack', 'Ignore'].join('')),
  makePattern('Vite ignore directive', ['@vite', 'ignore'].join(dash)),
  makePattern('Turbopack ignore directive', ['turbo', 'ignore'].join(dash)),
  makePattern('Biome ignore directive', ['biome', 'ignore'].join(dash)),
  makePattern('Oxlint disable directive', ['oxlint', 'disable'].join(dash)),
  makePattern('Deno lint ignore directive', ['deno', 'lint', 'ignore'].join(dash)),
  makePattern('Dead-code ignore directive', ['ts', 'prune', 'ignore'].join(dash)),
  makePattern('Duplicate-code ignore directive', ['jscpd', 'ignore'].join(colon)),
]

function scanFile(file: string, errors: string[]): number {
  let source: string
  try {
    const buffer = readBytes(file)
    if (buffer.includes(0)) return 0
    source = decodeUtf8(buffer, file)
  } catch (error) {
    if (error instanceof Error && error.message.endsWith('invalid UTF-8')) return 0
    errors.push(formatError(error))
    return 0
  }

  let findings = 0
  const lines = source.split('\n')
  lines.forEach((rawLine, index) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    for (const pattern of patterns) {
      if (pattern.regex.test(line)) {
        errors.push(
          `${file}:${String(index + 1)}: forbidden suppression directive (${pattern.label})`,
        )
        findings += 1
      }
    }
  })
  return findings
}

function main(): void {
  const errors: string[] = []
  const files = selectFiles(process.argv.slice(2), listRepoFiles)
  let scanned = 0
  for (const file of files) {
    scanned += 1
    scanFile(file, errors)
  }
  reportErrors('Suppression check', errors)
  if (errors.length === 0) {
    writeLine(`Suppression check OK: ${String(scanned)} files scanned`)
  }
}

main()
