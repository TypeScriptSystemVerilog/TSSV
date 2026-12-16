// The register map of FPGATop (doc/framework/fpga-top.md, "The register map"): where a host finds
// each register, each pattern memory's load window and each check's first-error record. FPGATop
// builds its RegisterBlock from it, FPGASimTop reads and writes through it, and the testbench
// generator writes it beside the SV as <top>.map.json, for a host's driver.
//
// The offsets of the registers are the same for every harness. Only the number of fail words, of
// memories and of records depends on it.
import { writeFileSync } from 'fs'
import { type Harness } from './Harness.js'

/** The register map's version, in the VERSION register. It goes up when an offset or a meaning changes. */
export const FPGA_MAP_VERSION = 1
/** What the ID register reads: `FPGT` in ASCII. */
export const FPGA_ID = 0x46504754

/** The bytes in a register, and in a word of a record. */
export const WORD_BYTES = 4
const WORD_BITS = 32

/** The offsets of the registers that every FPGATop has. */
export const FPGA_REGISTERS = {
  /** FPGA_ID */
  ID: 0x00,
  /** FPGA_MAP_VERSION */
  VERSION: 0x04,
  /** CONFIG_FIELDS */
  CONFIG: 0x08,
  /** bit 0, START: 0 holds the harness in reset, 1 lets it run */
  CTRL: 0x0c,
  /** STATUS_FIELDS */
  STATUS: 0x10,
  /** the report domain's cycles from reset to the end of the run; 0 until it ends */
  CYCLES: 0x14,
  /** the bytes from one record to the next in a load window; 0 without one */
  LOAD_STRIDE: 0x18
} as const

/** CONFIG's fields, as `[msb, lsb]`. */
export const CONFIG_FIELDS = { CHECKS: [11, 0], MEMORIES: [23, 12], RELOADED: [31, 31] } as const
/** STATUS's bits. */
export const STATUS_BITS = { DONE: 0, PASS: 1, FAIL: 2, RUNNING: 3, READY: 4 } as const

/** Where the blocks whose size depends on the harness start. */
export const FPGA_BLOCKS = {
  /** FAIL_<i>: 32 checks a word, check 0 in bit 0 of the first */
  FAIL: 0x100,
  /** SIM_ONLY_<i>: the same bits, set for a check that only a simulation build makes */
  SIM_ONLY: 0x200,
  /** MEM_<k>: MEMORY_REGISTERS for each pattern memory, MEMORY_BYTES apart */
  MEMORIES: 0x1000,
  /** the first-error records */
  RECORDS: 0x10000,
  /** the load windows */
  LOAD: 0x100000
} as const

/** A pattern memory's registers, from its own start. */
export const MEMORY_REGISTERS = {
  /** its load window's offset in this map; 0 when preloaded */
  BASE: 0x0,
  /** the records it holds */
  DEPTH: 0x4,
  /** the bits in a record's word */
  WORD_WIDTH: 0x8,
  /** the records the testcase has: written by the host when reloaded, constant when preloaded */
  LENGTH: 0xc
} as const
/** The bytes from one memory's registers to the next one's. */
export const MEMORY_BYTES = 0x10

const MAX_CHECKS = (FPGA_BLOCKS.SIM_ONLY - FPGA_BLOCKS.FAIL) * 8
const MAX_MEMORIES = (FPGA_BLOCKS.RECORDS - FPGA_BLOCKS.MEMORIES) / MEMORY_BYTES
const MAX_RECORD_WORDS = (FPGA_BLOCKS.LOAD - FPGA_BLOCKS.RECORDS) / WORD_BYTES

/** One value of a check's first-error record. */
export interface FPGARecordValue {
  /** The harness signal it is, `chk_s_out.err_got`: an arg of the check's CheckDetail. */
  signal: string
  width: number
  /** The offset of its lowest word. Its other words follow, each 32 bits, zero-extended. */
  offset: number
}

/** A check, and where the host reads its result. */
export interface FPGACheck {
  name: string
  description: string
  /** Its fail bit: bit `bit` of the word at `offset`. */
  fail: { offset: number, bit: number }
  /** Whether only a simulation build makes it. Then its fail bit is 0 on an FPGA, which says nothing. */
  simOnly: boolean
  /** Its first-error record, valid once its fail bit is set: a `$display` format and the values it takes. */
  record?: { format: string, values: FPGARecordValue[] }
}

/** A pattern memory, and where the host loads it. */
export interface FPGAMemory {
  /** Its path in a testcase's manifest, `h.inj_s_in.pattern`. */
  memory: string
  /** The offset of its registers (MEMORY_REGISTERS). */
  registers: number
  depth: number
  wordWidth: number
  /** The 32-bit writes a record takes, lowest word first. */
  words: number
  /** Its load window's offset: record `i` starts at `window + i * loadStride`. Reloaded only. */
  window?: number
}

/** An FPGATop's register map, with the parts that depend on its harness. */
export interface FPGARegisterMap {
  /** The FPGATop. */
  top: string
  /** The harness it holds. */
  harness: string
  version: number
  mode: 'preloaded' | 'reloaded'
  registers: typeof FPGA_REGISTERS
  /** The bytes from one record to the next in a load window: 0 when preloaded. */
  loadStride: number
  memories: FPGAMemory[]
  checks: FPGACheck[]
  /** The bytes of address space the map spans. A board's window must be at least this. */
  size: number
}

/** The smallest power of two that is at least `n`. */
const powerOfTwo = (n: number): number => 2 ** Math.ceil(Math.log2(n))

/**
 * The register map of an FPGATop named `top` around `harness`, which must have called `finish()`.
 * Throws if the harness has more checks, memories or record words than the map has room for, or
 * load windows past a 32-bit address.
 */
export function fpgaRegisterMap (top: string, harness: Harness): FPGARegisterMap {
  const { checks, memories } = harness
  const port = harness.loadPort
  const mode = harness.mode ?? 'preloaded'
  if (checks.length === 0) throw Error(`${top}: harness ${harness.name} has no checks; it must call finish()`)
  if (mode === 'reloaded' && port === undefined) throw Error(`${top}: harness ${harness.name} has reloaded memories but no load port; it must call finish()`)
  if (checks.length > MAX_CHECKS) throw Error(`${top}: harness ${harness.name} has ${checks.length} checks, and the register map has room for ${MAX_CHECKS}`)
  if (memories.length > MAX_MEMORIES) throw Error(`${top}: harness ${harness.name} has ${memories.length} pattern memories, and the register map has room for ${MAX_MEMORIES}`)

  // One load window per memory, all of one size, in load_sel order. So a window's number is the
  // memory's load_sel, and an offset in it is a record's address and a word of the record
  const loadStride = port === undefined ? 0 : powerOfTwo(Math.ceil(port.dataWidth / WORD_BITS)) * WORD_BYTES
  const windowBytes = port === undefined ? 0 : loadStride * 2 ** port.addrWidth

  let next: number = FPGA_BLOCKS.RECORDS
  const mapped = checks.map((c, i): FPGACheck => {
    const check = { name: c.name, description: c.description, fail: { offset: FPGA_BLOCKS.FAIL + WORD_BYTES * Math.floor(i / WORD_BITS), bit: i % WORD_BITS }, simOnly: c.simOnly }
    // A simulation-only check's component isn't in the synthesizable harness, so nor is its record
    if (c.detail === undefined || c.simOnly) return check
    const values = c.detail.args.map(signal => {
      const width = harness.signalWidth(signal)
      const value = { signal, width, offset: next }
      next += WORD_BYTES * Math.ceil(width / WORD_BITS)
      return value
    })
    return { ...check, record: { format: c.detail.format, values } }
  })
  const recordWords = (next - FPGA_BLOCKS.RECORDS) / WORD_BYTES
  if (recordWords > MAX_RECORD_WORDS) throw Error(`${top}: harness ${harness.name}'s first-error records take ${recordWords} words, and the register map has room for ${MAX_RECORD_WORDS}`)

  const size = port === undefined ? FPGA_BLOCKS.LOAD : FPGA_BLOCKS.LOAD + windowBytes * memories.length
  if (size > 2 ** 32) throw Error(`${top}: harness ${harness.name}'s ${memories.length} load windows of ${windowBytes} bytes don't fit in a 32-bit address`)
  return {
    top,
    harness: harness.name,
    version: FPGA_MAP_VERSION,
    mode,
    registers: FPGA_REGISTERS,
    loadStride,
    memories: memories.map((m, k) => ({
      memory: `h.${m.path}`,
      registers: FPGA_BLOCKS.MEMORIES + k * MEMORY_BYTES,
      depth: m.depth,
      wordWidth: m.layout.wordWidth,
      words: Math.ceil(m.layout.wordWidth / WORD_BITS),
      ...(port === undefined ? {} : { window: FPGA_BLOCKS.LOAD + k * windowBytes })
    })),
    checks: mapped,
    size
  }
}

/** Writes `map` as JSON to `path`: `<top>.map.json`, beside the top's SV. */
export function writeRegisterMap (path: string, map: FPGARegisterMap): void {
  writeFileSync(path, `${JSON.stringify(map, null, 2)}\n`)
}
