import { extname } from 'node:path'
import {
  formatError,
  listRepoFiles,
  readBytes,
  reportErrors,
  selectFiles,
  writeLine,
} from './lib.mts'

const MAX_ASSET_BYTES = 1024 * 1024
const MAX_DIMENSION = 8192

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const CRC_TABLE = new Uint32Array(256)
for (let index = 0; index < 256; index += 1) {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  }
  CRC_TABLE[index] = value >>> 0
}

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function validatePng(buffer: Buffer, file: string, errors: string[]): void {
  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    errors.push(`${file}: invalid PNG signature`)
    return
  }

  let offset = 8
  let changedHeader = false
  let imageDataChunks = 0
  let ended = false
  let width = 0
  let height = 0

  while (offset < buffer.length) {
    if (offset + 12 > buffer.length) {
      errors.push(`${file}: truncated PNG chunk`)
      return
    }
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    const dataStart = offset + 8
    const crcOffset = dataStart + length
    if (crcOffset + 4 > buffer.length) {
      errors.push(`${file}: PNG chunk ${type} exceeds file size`)
      return
    }
    const expectedCrc = buffer.readUInt32BE(crcOffset)
    const actualCrc = crc32(buffer.subarray(offset + 4, crcOffset))
    if (expectedCrc !== actualCrc) {
      errors.push(`${file}: PNG chunk ${type} has invalid CRC`)
      return
    }

    if (type === 'IHDR') {
      if (changedHeader) errors.push(`${file}: duplicate IHDR chunk`)
      if (offset !== 8 || length !== 13) {
        errors.push(`${file}: malformed IHDR chunk`)
      } else {
        width = buffer.readUInt32BE(dataStart)
        height = buffer.readUInt32BE(dataStart + 4)
        const bitDepth = buffer.readUInt8(dataStart + 8)
        const colorType = buffer.readUInt8(dataStart + 9)
        const compression = buffer.readUInt8(dataStart + 10)
        const filter = buffer.readUInt8(dataStart + 11)
        const interlace = buffer.readUInt8(dataStart + 12)
        changedHeader = true
        if (width === 0 || height === 0 || width > MAX_DIMENSION || height > MAX_DIMENSION) {
          errors.push(`${file}: PNG dimensions out of range (${String(width)}x${String(height)})`)
        }
        if (![1, 2, 4, 8, 16].includes(bitDepth)) {
          errors.push(`${file}: unsupported PNG bit depth ${String(bitDepth)}`)
        }
        if (![0, 2, 3, 4, 6].includes(colorType)) {
          errors.push(`${file}: unsupported PNG color type ${String(colorType)}`)
        }
        if (compression !== 0 || filter !== 0 || (interlace !== 0 && interlace !== 1)) {
          errors.push(`${file}: invalid PNG header settings`)
        }
      }
    } else if (type === 'IDAT') {
      if (!changedHeader) errors.push(`${file}: IDAT chunk appears before IHDR`)
      imageDataChunks += 1
    } else if (type === 'IEND') {
      if (length !== 0) errors.push(`${file}: IEND chunk must be empty`)
      offset = crcOffset + 4
      if (offset !== buffer.length) errors.push(`${file}: trailing bytes after IEND`)
      ended = true
      break
    }

    offset = crcOffset + 4
  }

  if (!changedHeader) errors.push(`${file}: missing IHDR chunk`)
  if (imageDataChunks === 0) errors.push(`${file}: missing IDAT chunk`)
  if (!ended) errors.push(`${file}: missing IEND chunk`)
}

function validateWebp(buffer: Buffer, file: string, errors: string[]): void {
  if (buffer.length < 20) {
    errors.push(`${file}: truncated WebP`)
    return
  }
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') {
    errors.push(`${file}: invalid WebP signature`)
    return
  }
  if (buffer.readUInt32LE(4) + 8 !== buffer.length) {
    errors.push(`${file}: RIFF size does not match file length`)
  }

  let offset = 12
  let firstChunk = true
  let dimensionsChecked = false
  let imageChunkSeen = false
  while (offset < buffer.length) {
    if (offset + 8 > buffer.length) {
      errors.push(`${file}: truncated WebP chunk header`)
      return
    }
    const fourCc = buffer.toString('ascii', offset, offset + 4)
    const size = buffer.readUInt32LE(offset + 4)
    const dataStart = offset + 8
    const nextOffset = dataStart + size + (size % 2)
    if (nextOffset > buffer.length) {
      errors.push(`${file}: WebP chunk ${fourCc} exceeds file size`)
      return
    }
    if (firstChunk) {
      firstChunk = false
      if (fourCc !== 'VP8X' && fourCc !== 'VP8 ' && fourCc !== 'VP8L') {
        errors.push(`${file}: first WebP chunk must be VP8X, VP8, or VP8L`)
      }
    }

    if (fourCc === 'VP8X' && size === 10) {
      const width =
        1 + (buffer[dataStart + 4] | (buffer[dataStart + 5] << 8) | (buffer[dataStart + 6] << 16))
      const height =
        1 + (buffer[dataStart + 7] | (buffer[dataStart + 8] << 8) | (buffer[dataStart + 9] << 16))
      dimensionsChecked = true
      if (width === 0 || height === 0 || width > MAX_DIMENSION || height > MAX_DIMENSION) {
        errors.push(`${file}: WebP dimensions out of range (${String(width)}x${String(height)})`)
      }
    } else if (fourCc === 'VP8 ' && size >= 10) {
      imageChunkSeen = true
      const signature = buffer.subarray(dataStart + 3, dataStart + 6)
      if (!signature.equals(Buffer.from([0x9d, 0x01, 0x2a]))) {
        errors.push(`${file}: invalid VP8 frame signature`)
      } else {
        const width = buffer.readUInt16LE(dataStart + 6) & 0x3fff
        const height = buffer.readUInt16LE(dataStart + 8) & 0x3fff
        dimensionsChecked = true
        if (width === 0 || height === 0 || width > MAX_DIMENSION || height > MAX_DIMENSION) {
          errors.push(`${file}: WebP dimensions out of range (${String(width)}x${String(height)})`)
        }
      }
    } else if (fourCc === 'VP8L' && size >= 5) {
      imageChunkSeen = true
      if (buffer[dataStart] !== 0x2f) {
        errors.push(`${file}: invalid VP8L signature`)
      } else {
        const bits =
          buffer[dataStart + 1] |
          (buffer[dataStart + 2] << 8) |
          (buffer[dataStart + 3] << 16) |
          (buffer[dataStart + 4] << 24)
        const width = (bits & 0x3fff) + 1
        const height = ((bits >>> 14) & 0x3fff) + 1
        dimensionsChecked = true
        if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
          errors.push(`${file}: WebP dimensions out of range (${String(width)}x${String(height)})`)
        }
      }
    }

    offset = nextOffset
  }

  if (offset !== buffer.length) errors.push(`${file}: malformed WebP chunk padding`)
  if (!dimensionsChecked) errors.push(`${file}: WebP dimensions could not be determined`)
  if (!imageChunkSeen && !dimensionsChecked) errors.push(`${file}: WebP image data missing`)
}

function validateSvg(buffer: Buffer, file: string, errors: string[]): void {
  let source: string
  try {
    source = buffer.toString('utf8')
  } catch (error) {
    errors.push(`${file}: ${formatError(error)}`)
    return
  }
  if (source.startsWith('\uFEFF')) errors.push(`${file}: UTF-8 BOM is not allowed`)
  if (source.includes('\r')) errors.push(`${file}: CR line endings are not allowed`)
  if (!source.endsWith('\n')) errors.push(`${file}: file must end with a newline`)

  const forbidden: [string, RegExp][] = [
    ['script element', /<script\b/i],
    ['event handler attribute', /\son[a-z]+\s*=/i],
    ['javascript URL', /javascript:/i],
    ['foreignObject element', /<foreignObject\b/i],
    ['iframe element', /<iframe\b/i],
    ['object element', /<object\b/i],
    ['embed element', /<embed\b/i],
    ['DOCTYPE declaration', /<!DOCTYPE\b/i],
  ]
  for (const [label, pattern] of forbidden) {
    if (pattern.test(source)) errors.push(`${file}: forbidden SVG content (${label})`)
  }

  if (!/<svg\b/i.test(source) || !/<\/svg>\s*$/i.test(source)) {
    errors.push(`${file}: SVG must have a single root svg element`)
    return
  }
  const rootMatch = /<svg\b([^>]*)>/i.exec(source)
  if (rootMatch === null) {
    errors.push(`${file}: missing root svg element`)
    return
  }
  const rootAttributes = rootMatch[1]
  if (!/xmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/i.test(rootAttributes)) {
    errors.push(`${file}: root svg element needs the SVG xmlns attribute`)
  }
  const viewBoxMatch = /viewBox\s*=\s*["']([^"']+)["']/i.exec(rootAttributes)
  if (viewBoxMatch !== null) {
    const numbers = viewBoxMatch[1]
      .trim()
      .split(/\s+/)
      .map((value) => Number.parseFloat(value))
    if (numbers.length !== 4 || numbers.some((value) => !Number.isFinite(value))) {
      errors.push(`${file}: invalid viewBox`)
    } else if (numbers[2] <= 0 || numbers[3] <= 0) {
      errors.push(`${file}: viewBox width and height must be positive`)
    }
  } else {
    const widthMatch = /\bwidth\s*=\s*["'](\d+(?:\.\d+)?)(?:px)?["']/i.exec(rootAttributes)
    const heightMatch = /\bheight\s*=\s*["'](\d+(?:\.\d+)?)(?:px)?["']/i.exec(rootAttributes)
    if (widthMatch === null || heightMatch === null) {
      errors.push(`${file}: root svg element needs viewBox or numeric width and height`)
    } else if (Number.parseFloat(widthMatch[1]) <= 0 || Number.parseFloat(heightMatch[1]) <= 0) {
      errors.push(`${file}: svg width and height must be positive`)
    }
  }

  const cleaned = source
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')

  const ids = new Set<string>()
  for (const match of cleaned.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)) {
    const id = match[1]
    if (ids.has(id)) errors.push(`${file}: duplicate id "${id}"`)
    ids.add(id)
  }
  for (const match of cleaned.matchAll(/url\(\s*#([^)\s]+)\s*\)/g)) {
    const id = match[1]
    if (!ids.has(id)) errors.push(`${file}: unresolved url(#${id}) reference`)
  }
  for (const match of cleaned.matchAll(/\b(?:href|xlink:href)\s*=\s*["']#([^"']+)["']/g)) {
    const id = match[1]
    if (!ids.has(id)) errors.push(`${file}: unresolved #${id} reference`)
  }

  const stack: string[] = []
  const tagPattern = /<(\/?)([A-Za-z][\w:.-]*)([^>]*?)(\/?)>/g
  for (const match of cleaned.matchAll(tagPattern)) {
    const closing = match[1] === '/'
    const name = match[2]
    const selfClosing = match[4] === '/'
    if (closing) {
      const open = stack.pop()
      if (open !== name) {
        errors.push(`${file}: mismatched closing tag </${name}>`)
        return
      }
    } else if (!selfClosing) {
      stack.push(name)
    }
  }
  if (stack.length > 0) {
    errors.push(`${file}: unclosed tag <${stack[stack.length - 1]}>`)
  }
}

function validateAsset(file: string, errors: string[]): void {
  let buffer: Buffer
  try {
    buffer = readBytes(file)
  } catch (error) {
    errors.push(formatError(error))
    return
  }
  if (buffer.length === 0) {
    errors.push(`${file}: empty asset`)
    return
  }
  if (buffer.length > MAX_ASSET_BYTES) {
    errors.push(`${file}: asset exceeds ${String(MAX_ASSET_BYTES)} bytes`)
  }
  const extension = extname(file).toLowerCase()
  if (extension === '.png') validatePng(buffer, file, errors)
  else if (extension === '.webp') validateWebp(buffer, file, errors)
  else if (extension === '.svg') validateSvg(buffer, file, errors)
}

function defaultAssetFiles(): string[] {
  return listRepoFiles().filter((file) =>
    ['.png', '.webp', '.svg'].includes(extname(file).toLowerCase()),
  )
}

function main(): void {
  const errors: string[] = []
  const files = selectFiles(process.argv.slice(2), defaultAssetFiles)
  for (const file of files) {
    validateAsset(file, errors)
  }
  reportErrors('Asset validation', errors)
  if (errors.length === 0) {
    writeLine(`Asset validation OK: ${String(files.length)} assets validated`)
  }
}

main()
