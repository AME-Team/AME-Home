import { execFileSync } from 'node:child_process'
import { lstatSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  ROOT,
  decodeUtf8,
  formatError,
  listRepoFiles,
  readBytes,
  reportErrors,
  selectFiles,
  writeLine,
} from './lib.mts'

const MAX_FILE_BYTES = 1024 * 1024

function loadGitModes(errors: string[]): Map<string, string> {
  const modes = new Map<string, string>()
  try {
    const output = execFileSync('git', ['ls-files', '-s', '-z'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
    for (const entry of output.split('\0')) {
      if (entry.length === 0) continue
      const match = /^(\d{6}) [0-9a-f]+ \d+\t(.+)$/.exec(entry)
      if (match === null) continue
      modes.set(match[2].replaceAll('\\', '/'), match[1])
    }
  } catch (error) {
    errors.push(`git ls-files -s failed: ${formatError(error)}`)
  }
  return modes
}

function checkCaseConflicts(files: string[], errors: string[]): void {
  const seen = new Map<string, string>()
  for (const file of files) {
    const lower = file.toLowerCase()
    const previous = seen.get(lower)
    if (previous !== undefined && previous !== file) {
      errors.push(`case-insensitive path collision: ${previous} and ${file}`)
    } else {
      seen.set(lower, file)
    }
  }
}

function checkFile(file: string, gitModes: Map<string, string>, errors: string[]): void {
  const absolute = resolve(ROOT, file)
  let stats
  try {
    stats = lstatSync(absolute)
  } catch (error) {
    errors.push(`${file}: ${formatError(error)}`)
    return
  }

  if (stats.isSymbolicLink()) {
    try {
      realpathSync(absolute)
    } catch {
      errors.push(`${file}: broken symbolic link`)
    }
    return
  }

  let buffer: Buffer
  try {
    buffer = readBytes(file)
  } catch (error) {
    errors.push(`${file}: ${formatError(error)}`)
    return
  }
  if (buffer.length > MAX_FILE_BYTES) {
    errors.push(`${file}: file exceeds ${String(MAX_FILE_BYTES)} bytes`)
  }
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    errors.push(`${file}: UTF-8 BOM is not allowed`)
  }
  if (buffer.includes(0)) return

  let source: string
  try {
    source = decodeUtf8(buffer, file)
  } catch {
    errors.push(`${file}: invalid UTF-8 text`)
    return
  }

  if (source.length > 0 && !source.endsWith('\n')) {
    errors.push(`${file}: file must end with a newline`)
  }
  if (source.endsWith('\n\n')) {
    errors.push(`${file}: multiple trailing newlines are not allowed`)
  }
  if (source.includes('\r')) {
    errors.push(`${file}: CR line endings are not allowed`)
  }

  const lines = source.split('\n')
  lines.forEach((line, index) => {
    if (/[ \t]+$/.test(line)) {
      errors.push(`${file}:${String(index + 1)}: trailing whitespace`)
    }
    if (/^(<{7} |={7}$|>{7} )/.test(line)) {
      errors.push(`${file}:${String(index + 1)}: merge conflict marker`)
    }
  })

  const mode = gitModes.get(file)
  if (source.startsWith('#!')) {
    if (mode !== undefined && mode !== '100755') {
      errors.push(`${file}: script with a shebang must be executable (mode 100755)`)
    }
  } else if (mode === '100755') {
    errors.push(`${file}: executable file must start with a shebang`)
  }
}

function main(): void {
  const errors: string[] = []
  const allFiles = listRepoFiles()
  checkCaseConflicts(allFiles, errors)
  const gitModes = loadGitModes(errors)
  const files = selectFiles(process.argv.slice(2), () => allFiles)
  for (const file of files) {
    checkFile(file, gitModes, errors)
  }
  reportErrors('File hygiene check', errors)
  if (errors.length === 0) {
    writeLine(`File hygiene OK: ${String(files.length)} files validated`)
  }
}

main()
