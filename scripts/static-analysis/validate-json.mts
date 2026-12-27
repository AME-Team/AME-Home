import {
  decodeUtf8,
  formatError,
  listRepoFiles,
  readBytes,
  reportErrors,
  selectFiles,
  writeLine,
} from './lib.mts'

interface ParserState {
  file: string
  source: string
  index: number
  errors: string[]
}

function lineColumn(state: ParserState, offset = state.index): { line: number; column: number } {
  const prefix = state.source.slice(0, offset)
  const lastNewline = prefix.lastIndexOf('\n')
  return {
    line: prefix.split('\n').length,
    column: offset - lastNewline,
  }
}

function errorAt(state: ParserState, message: string, offset = state.index): void {
  const { line, column } = lineColumn(state, offset)
  state.errors.push(`${state.file}:${String(line)}:${String(column)}: ${message}`)
}

function syntaxError(state: ParserState, message: string): never {
  const { line, column } = lineColumn(state)
  throw new SyntaxError(`${state.file}:${String(line)}:${String(column)}: ${message}`)
}

function currentChar(state: ParserState): string {
  return state.source.charAt(state.index)
}

function skipWhitespace(state: ParserState): void {
  for (;;) {
    const char = currentChar(state)
    if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
      state.index += 1
      continue
    }
    return
  }
}

function parseString(state: ParserState): string {
  if (currentChar(state) !== '"') syntaxError(state, 'Expected a string')
  state.index += 1
  let result = ''
  while (state.index < state.source.length) {
    const char = currentChar(state)
    if (char === '"') {
      state.index += 1
      return result
    }
    if (char === '\\') {
      state.index += 1
      const escaped = currentChar(state)
      if (escaped === '') syntaxError(state, 'Unterminated escape sequence')
      if (escaped === '"' || escaped === '\\' || escaped === '/') {
        result += escaped
        state.index += 1
        continue
      }
      if (escaped === 'b') {
        result += '\b'
        state.index += 1
        continue
      }
      if (escaped === 'f') {
        result += '\f'
        state.index += 1
        continue
      }
      if (escaped === 'n') {
        result += '\n'
        state.index += 1
        continue
      }
      if (escaped === 'r') {
        result += '\r'
        state.index += 1
        continue
      }
      if (escaped === 't') {
        result += '\t'
        state.index += 1
        continue
      }
      if (escaped === 'u') {
        const hex = state.source.slice(state.index + 1, state.index + 5)
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) syntaxError(state, 'Invalid unicode escape')
        result += String.fromCharCode(Number.parseInt(hex, 16))
        state.index += 5
        continue
      }
      syntaxError(state, 'Invalid escape sequence')
    }
    if (char.charCodeAt(0) < 0x20) {
      syntaxError(state, 'Unescaped control character in string')
    }
    result += char
    state.index += 1
  }
  syntaxError(state, 'Unterminated string')
}

function parseNumber(state: ParserState): void {
  const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(state.source.slice(state.index))
  if (match === null) syntaxError(state, 'Invalid number')
  const token = match[0]
  const next = state.source.charAt(state.index + token.length)
  if (/[0-9.eE+-]/.test(next)) syntaxError(state, 'Invalid number')
  state.index += token.length
}

function parseArray(state: ParserState, path: string): void {
  state.index += 1
  skipWhitespace(state)
  if (currentChar(state) === ']') {
    state.index += 1
    return
  }
  let index = 0
  for (;;) {
    parseValue(state, `${path}[${String(index)}]`)
    index += 1
    skipWhitespace(state)
    const next = currentChar(state)
    if (next === ',') {
      state.index += 1
      skipWhitespace(state)
      if (currentChar(state) === ']') syntaxError(state, 'Trailing comma in array')
      continue
    }
    if (next === ']') {
      state.index += 1
      return
    }
    syntaxError(state, 'Expected a comma or closing bracket')
  }
}

function parseObject(state: ParserState, path: string): void {
  state.index += 1
  skipWhitespace(state)
  if (currentChar(state) === '}') {
    state.index += 1
    return
  }
  const seen = new Set<string>()
  for (;;) {
    skipWhitespace(state)
    if (currentChar(state) !== '"') syntaxError(state, 'Expected a property name')
    const keyStart = state.index
    const key = parseString(state)
    skipWhitespace(state)
    if (currentChar(state) !== ':') syntaxError(state, 'Expected a colon after property name')
    state.index += 1
    if (seen.has(key)) {
      errorAt(state, `Duplicate object key ${JSON.stringify(key)} in ${path}`, keyStart)
    } else {
      seen.add(key)
    }
    parseValue(state, `${path}.${key}`)
    skipWhitespace(state)
    const next = currentChar(state)
    if (next === ',') {
      state.index += 1
      skipWhitespace(state)
      if (currentChar(state) === '}') syntaxError(state, 'Trailing comma in object')
      continue
    }
    if (next === '}') {
      state.index += 1
      return
    }
    syntaxError(state, 'Expected a comma or closing brace')
  }
}

function parseValue(state: ParserState, path: string): void {
  skipWhitespace(state)
  const char = currentChar(state)
  if (char === '') syntaxError(state, 'Unexpected end of JSON input')
  if (char === '{') {
    parseObject(state, path)
    return
  }
  if (char === '[') {
    parseArray(state, path)
    return
  }
  if (char === '"') {
    parseString(state)
    return
  }
  if (char === '-' || (char >= '0' && char <= '9')) {
    parseNumber(state)
    return
  }
  for (const literal of ['true', 'false', 'null']) {
    if (state.source.startsWith(literal, state.index)) {
      state.index += literal.length
      return
    }
  }
  syntaxError(state, `Unexpected token ${JSON.stringify(char)}`)
}

function validateFile(file: string, errors: string[]): void {
  let source: string
  try {
    const buffer = readBytes(file)
    source = decodeUtf8(buffer, file)
  } catch (error) {
    if (error instanceof Error && error.message.endsWith('invalid UTF-8')) {
      errors.push(`${file}: invalid UTF-8`)
    } else {
      errors.push(formatError(error))
    }
    return
  }

  if (source.startsWith('\uFEFF')) errors.push(`${file}: UTF-8 BOM is not allowed`)
  if (source.includes('\r')) errors.push(`${file}: CR line endings are not allowed`)
  if (!source.endsWith('\n')) errors.push(`${file}: file must end with a single newline`)
  if (source.endsWith('\n\n')) errors.push(`${file}: multiple trailing newlines are not allowed`)
  if (source.trim().length === 0) {
    errors.push(`${file}: empty JSON document`)
    return
  }

  const state: ParserState = {
    file,
    source,
    index: 0,
    errors,
  }
  try {
    parseValue(state, '$')
    skipWhitespace(state)
    if (state.index < state.source.length) {
      syntaxError(state, 'Unexpected trailing content after JSON value')
    }
  } catch (error) {
    if (error instanceof SyntaxError) {
      errors.push(error.message)
    } else {
      throw error
    }
  }
}

function defaultJsonFiles(): string[] {
  return listRepoFiles().filter(
    (file) => file.endsWith('.json') || file.endsWith('.jsonc') || file === '.prettierrc',
  )
}

function main(): void {
  const errors: string[] = []
  const files = selectFiles(process.argv.slice(2), defaultJsonFiles)
  for (const file of files) {
    validateFile(file, errors)
  }
  reportErrors('Strict JSON validation', errors)
  if (errors.length === 0) {
    writeLine(`Strict JSON validation OK: ${String(files.length)} files validated`)
  }
}

main()
