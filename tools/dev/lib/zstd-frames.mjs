/**
 * Linear-time RFC 8878 multi-frame Zstandard decoder shared across dev probes and
 * session diagnosis tools.
 *
 * DSH appends one zstd frame per durable event batch, whereas Node's built-in
 * `zstdDecompressSync` stops after the first frame (and throws on concatenated or
 * actively growing trailing frames). Supports RFC 8878 §3.1.2 skippable frames
 * and linear frame-boundary scanning instead of O(N²) fallback slicing.
 *
 * @module tools/dev/lib/zstd-frames
 */
import { zstdDecompressSync } from 'node:zlib'

const ZSTD_MAGIC = 0xFD2FB528
const ZSTD_SKIPPABLE_MIN = 0x184D2A50
const ZSTD_SKIPPABLE_MAX = 0x184D2A5F

/**
 * Decode a single or concatenated multi-frame Zstandard buffer into UTF-8 text.
 * @param {Buffer | Uint8Array} input
 * @param {{ lenient?: boolean }} [options]
 * @returns {string}
 */
export function decodeMultiFrameZstd(input, options = {}) {
  const lenient = options.lenient !== false
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input)
  if (buffer.length === 0) return ''

  /** @type {Buffer[]} */
  const chunks = []
  let offset = 0

  const handleInvalid = (reason) => {
    if (!lenient) {
      throw new Error(`decodeMultiFrameZstd: ${reason} at byte offset ${offset}`)
    }
  }

  while (offset + 4 <= buffer.length) {
    const start = offset
    const magic = buffer.readUInt32LE(offset)
    if (magic >= ZSTD_SKIPPABLE_MIN && magic <= ZSTD_SKIPPABLE_MAX) {
      if (buffer.length - offset < 8) {
        handleInvalid('truncated skippable frame header')
        break
      }
      const skipSize = buffer.readUInt32LE(offset + 4)
      const nextOffset = offset + 8 + skipSize
      if (nextOffset > buffer.length) {
        handleInvalid('truncated skippable frame payload')
        break
      }
      offset = nextOffset
      continue
    }
    if (magic !== ZSTD_MAGIC) {
      handleInvalid(`unexpected frame magic 0x${magic.toString(16)}`)
      break
    }
    offset += 4
    if (offset >= buffer.length) {
      handleInvalid('truncated frame header descriptor')
      break
    }
    const desc = buffer.readUInt8(offset++)
    if ((desc & 0x18) !== 0) {
      handleInvalid('reserved frame header bits non-zero')
      break
    }
    const fcsFlag = desc >>> 6
    const singleSeg = (desc & 0x20) !== 0
    const checksum = (desc & 0x04) !== 0
    const dictFlag = desc & 0x03
    const dictBytes = dictFlag === 3 ? 4 : dictFlag
    const fcsBytes = fcsFlag === 0 ? (singleSeg ? 1 : 0) : (1 << fcsFlag)
    const hdrRem = (singleSeg ? 0 : 1) + dictBytes + fcsBytes
    if (buffer.length - offset < hdrRem) {
      handleInvalid('truncated frame header fields')
      break
    }
    offset += hdrRem

    let complete = true
    for (;;) {
      if (buffer.length - offset < 3) {
        complete = false
        handleInvalid('truncated block header')
        break
      }
      const bh = buffer.readUIntLE(offset, 3)
      offset += 3
      const lastBlock = (bh & 1) !== 0
      const blockType = (bh >>> 1) & 0x03
      const blockSize = bh >>> 3
      if (blockType === 0x03) {
        complete = false
        handleInvalid('reserved block type 3')
        break
      }
      const payloadBytes = blockType === 0x01 ? 1 : blockSize
      if (buffer.length - offset < payloadBytes) {
        complete = false
        handleInvalid('truncated block payload')
        break
      }
      offset += payloadBytes
      if (lastBlock) break
    }
    if (!complete) break
    if (checksum) {
      if (buffer.length - offset < 4) {
        handleInvalid('truncated content checksum')
        break
      }
      offset += 4
    }
    try {
      chunks.push(zstdDecompressSync(buffer.subarray(start, offset)))
    } catch (error) {
      if (!lenient) throw error
      break
    }
  }
  if (!lenient && offset < buffer.length && buffer.length - offset < 4) {
    throw new Error(`decodeMultiFrameZstd: trailing ${buffer.length - offset} incomplete bytes at offset ${offset}`)
  }
  return Buffer.concat(chunks).toString('utf8')
}
