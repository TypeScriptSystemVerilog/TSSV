import TSSV, { Expr } from 'tssv/lib/core/TSSV'
import { RegisterBlock, RegisterType, type Register, type RegisterBlockDef } from 'tssv/lib/core/Registers'
import { Memory } from 'tssv/lib/interfaces/Memory'
import { AXI4Lite_to_Memory, axi4LitePorts } from 'tssv/lib/modules/AXI4Lite_to_Memory'
import { CDCSynchronizer } from 'tssv/lib/modules/CDCSynchronizer'
import { type Harness, type HarnessMemory, type LoadPort } from './Harness.js'
import {
  CONFIG_FIELDS, FPGA_BLOCKS, FPGA_ID, FPGA_MAP_VERSION, FPGA_REGISTERS, MEMORY_REGISTERS, STATUS_BITS, WORD_BYTES,
  fpgaRegisterMap, type FPGARegisterMap
} from './fpgaRegisterMap.js'

export interface FPGATop_Parameters {
  /** The top's name: its module, written to `<name>.sv`. */
  name: string
  harness: Harness
}

/** One clock domain of the harness, as FPGATop names its nets. */
interface Domain {
  /** `''` for a harness without domains, otherwise `_<name>`. */
  suffix: string
  clk: string
  rst_b: string
  /** The suffix of the domain whose reset is released first. */
  after?: string
}

const BITS = 32

/**
 * FPGATop — the synthesizable top that stands in for SimTop on a board
 * (doc/framework/fpga-top.md). It takes any harness, and gives a host one AXI4-Lite port from which
 * it loads the harness's pattern memories, starts a run, waits for its end and reads the result.
 *
 * Ports:
 *   - `clk_mmio`, `rst_b_mmio` (active low, released on `clk_mmio`): the host's clock and reset;
 *   - `s_axil_*`: the AXI4-Lite subordinate port, 32 bits wide, on `clk_mmio`;
 *   - the harness's clocks, `clk`, or `clk_<d>` per domain, from the board. They need no relation to
 *     `clk_mmio`. The harness's resets aren't ports: FPGATop drives them.
 *
 * **A run.** While CTRL.START is 0 the harness is in reset, and the host may load its memories.
 * Setting START releases each domain's reset on its own clock, after that of the domain its
 * `releaseAfter` names. The run ends as SimTop's does, at the report domain's first cycle with a
 * `fail` bit or `done` high. FPGATop latches `fail` and the cycle count there, and raises
 * STATUS.DONE. START = 0 then puts the harness back in reset. The memories keep their contents, so
 * one image runs testcase after testcase. START is 1 after reset in a preloaded build, whose
 * memories the bitstream fills, and 0 in a reloaded one.
 *
 * **Crossings.** The registers are on `clk_mmio`, so a host can read them whatever the harness's
 * clocks do. Each signal that crosses is one of:
 *   - one bit from a flop, through a CDCSynchronizer;
 *   - a value that holds while a synchronized bit says it may be read: the loaded word, while its
 *     request toggles there and back; a record's address and word, the same; the result, once the
 *     end of the run has crossed; the record counts, while the harness is in reset.
 *
 * The first-error records are the signals that each check's detail line prints, read by hierarchical
 * reference, as SimTop reads them.
 */
export class FPGATop extends TSSV.Module {
  /** An FPGA top takes a `name`: synthesis and its register map refer to it by name. */
  static takesName = true
  /** Where a host finds everything (fpgaRegisterMap.ts). */
  readonly registerMap: FPGARegisterMap
  readonly harness: Harness

  constructor (params: FPGATop_Parameters) {
    super({ name: params.name })
    const h = params.harness
    const map = fpgaRegisterMap(params.name, h)
    this.harness = h
    this.registerMap = map
    if (h.domains.some(d => d.name === 'mmio')) throw Error(`${params.name}: harness ${h.name} has a clock domain named mmio, which is the name of the host's`)
    const domains: Domain[] = h.domains.length === 0
      ? [{ suffix: '', clk: 'clk', rst_b: 'rst_b' }]
      : h.domains.map(d => ({ suffix: `_${d.name}`, clk: `clk_${d.name}`, rst_b: `rst_b_${d.name}`, ...(d.releaseAfter === undefined ? {} : { after: `_${d.releaseAfter}` }) }))
    const suffixOf = (name: string | undefined): string => name === undefined ? '' : `_${name}`

    this.IOs = {
      clk_mmio: { direction: 'input', isClock: 'posedge' },
      rst_b_mmio: { direction: 'input', isReset: 'lowasync' },
      ...axi4LitePorts(BITS, BITS)
    }
    for (const d of domains) this.IOs[d.clk] = { direction: 'input', isClock: 'posedge' }

    // The nets between the register block and the rest: what the host writes, and what it reads
    this.addInterface('regs', new Memory())
    if (recordWords(map) > 0) this.addInterface('rec', new Memory({ type: 'rd_only' }))
    if (h.loadPort !== undefined) {
      this.addInterface('load', new Memory())
      for (const m of h.memories) this.signal(`length_${m.select}`, m.recordsWidth)
    }
    for (const net of ['start', 'pass', 'failed', 'running', 'ready']) this.signal(net)
    this.signal('cycles', BITS)
    this.signal('fails', h.checks.length)

    // The bus: AXI4-Lite onto the register block
    const axil = Object.fromEntries(Object.keys(axi4LitePorts(BITS, BITS)).map(p => [p, p]))
    this.addSubmodule('axil_to_regs', new AXI4Lite_to_Memory(), { clk: 'clk_mmio', rst_b: 'rst_b_mmio', ...axil, mem: 'regs' }, false)

    // START lets the harness run. The flop drives the asynchronous resets, so they come from a flop
    // and fall with the board's
    this.addSignal('run_q', { width: 1, isReset: 'lowasync' })
    this.addRegister({ d: 'start', clk: 'clk_mmio', reset: 'rst_b_mmio', q: 'run_q' })
    const report = domains.find(d => d.suffix === suffixOf(h.reportDomain))
    if (report === undefined) throw Error(`${params.name}: harness ${h.name} has no report domain`)
    // The domains that tell others their reset is released: those another is released after, and the
    // report domain, for STATUS.RUNNING
    const telling = new Set([report.suffix, ...domains.flatMap(d => d.after ?? [])])
    for (const s of telling) this.signal(`released${s}`)
    for (const d of domains) this.addDomain(d, telling.has(d.suffix))
    this.addAssign({ in: new Expr(domains.map(d => `up${d.suffix}_mmio`).join(' && ')), out: 'ready' })

    // The harness
    this.signal('done')
    this.signal('fail', h.checks.length)
    const bindings: Record<string, string> = { done: 'done', fail: 'fail' }
    for (const d of domains) Object.assign(bindings, { [d.clk]: d.clk, [d.rst_b]: d.rst_b })
    const port = h.loadPort
    if (port !== undefined) {
      Object.assign(bindings, { load_en: 'load_en', load_sel: 'load_sel', load_addr: 'load_addr', load_data: 'load_data', records: 'records_q' })
      this.addLoader(h.memories, port, map, m => suffixOf(m.domain), domains)
    }
    this.addSubmodule('h', h, bindings, false)

    this.addResult(report, h.checks.length)
    this.addRecords(report, map)
    this.addRegisters(h, map)
  }

  private signal (name: string, width = 1): void {
    this.addSignal(name, { width })
  }

  /** `q` is `d`, a flop of another domain, in the domain of `clk`, and 0 while `rst_n` is low. */
  private synchronize (instance: string, clk: string, rst_n: string, d: string | bigint, q: string, isReset = false): void {
    this.addSignal(q, { width: 1, ...(isReset ? { isReset: 'lowasync' } : {}) })
    this.addSubmodule(instance, new CDCSynchronizer({ width: 1n }), { clk, rst_n, d, q }, false)
  }

  /** The register block, on `clk_mmio`, from the register map. */
  private addRegisters (h: Harness, map: FPGARegisterMap): void {
    const reloaded = map.mode === 'reloaded'
    const addrMap: Record<string, bigint> = {}
    const registers: Record<string, Register> = {}
    const bindings: Record<string, string> = { clk: 'clk_mmio', rst_b: 'rst_b_mmio', regs: 'regs' }
    const add = (name: string, offset: number, register: Register, bind: Record<string, string> = {}): void => {
      addrMap[name] = BigInt(offset)
      registers[name] = register
      for (const [port, net] of Object.entries(bind)) bindings[port] = net
    }
    const constant = (value: number): Register => ({ type: RegisterType.RO, constant: true, reset: BigInt(value) })

    add('ID', FPGA_REGISTERS.ID, constant(FPGA_ID))
    add('VERSION', FPGA_REGISTERS.VERSION, constant(FPGA_MAP_VERSION))
    const { CHECKS, MEMORIES, RELOADED } = CONFIG_FIELDS
    add('CONFIG', FPGA_REGISTERS.CONFIG, {
      type: RegisterType.RO,
      constant: true,
      fields: {
        CHECKS: { bitRange: [...CHECKS], reset: BigInt(h.checks.length) },
        MEMORIES: { bitRange: [...MEMORIES], reset: BigInt(h.memories.length) },
        RELOADED: { bitRange: [...RELOADED], reset: reloaded ? 1n : 0n }
      }
    })
    add('CTRL', FPGA_REGISTERS.CTRL, { type: RegisterType.RW, fields: { START: { bitRange: [0, 0], reset: reloaded ? 0n : 1n } } }, { CTRL_field0: 'start' })
    const status = { DONE: 'ended_mmio', PASS: 'pass', FAIL: 'failed', RUNNING: 'running', READY: 'ready' }
    add('STATUS', FPGA_REGISTERS.STATUS, {
      type: RegisterType.RO,
      fields: Object.fromEntries(Object.entries(STATUS_BITS).map(([f, bit]) => [f, { bitRange: [bit, bit] }]))
    }, Object.fromEntries(Object.keys(STATUS_BITS).map((f, i) => [`STATUS_field${i}`, status[f as keyof typeof status]])))
    add('CYCLES', FPGA_REGISTERS.CYCLES, { type: RegisterType.RO }, { CYCLES: 'cycles' })
    add('LOAD_STRIDE', FPGA_REGISTERS.LOAD_STRIDE, constant(map.loadStride))

    // The fail bits, 32 a word, and the mask of those only a simulation build checks
    const checks = h.checks.length
    for (let i = 0; i * BITS < checks; i++) {
      const width = Math.min(BITS, checks - i * BITS)
      this.signal(`fails_${i}`, width)
      this.addAssign({ in: new Expr(slice('fails', checks, i * BITS, width)), out: `fails_${i}` })
      add(`FAIL_${i}`, FPGA_BLOCKS.FAIL + i * WORD_BYTES, { type: RegisterType.RO, width: width as Register['width'] }, { [`FAIL_${i}`]: `fails_${i}` })
      const simOnly = h.checks.slice(i * BITS, (i + 1) * BITS).reduce((mask, c, b) => c.simOnly ? mask | 1n << BigInt(b) : mask, 0n)
      add(`SIM_ONLY_${i}`, FPGA_BLOCKS.SIM_ONLY + i * WORD_BYTES, { type: RegisterType.RO, constant: true, reset: simOnly })
    }

    for (const [k, m] of h.memories.entries()) {
      const at = map.memories[k]
      if (at === undefined) throw Error(`${this.name}: no memory ${k} in the register map`)
      const reg = (name: keyof typeof MEMORY_REGISTERS, register: Register, bind?: Record<string, string>): void => {
        add(`MEM_${k}_${name}`, at.registers + MEMORY_REGISTERS[name], register, bind)
      }
      reg('BASE', constant(at.window ?? 0))
      reg('DEPTH', constant(at.depth))
      reg('WORD_WIDTH', constant(at.wordWidth))
      if (!reloaded) {
        reg('LENGTH', constant(m.records ?? 0))
        continue
      }
      reg('LENGTH', { type: RegisterType.RW, width: m.recordsWidth as Register['width'] }, { [`MEM_${k}_LENGTH`]: `length_${k}` })
    }

    // The two windows: their slaves are addRecords() and addLoader()
    const words = recordWords(map)
    if (words > 0) add('RECORDS', FPGA_BLOCKS.RECORDS, { type: RegisterType.ROM, size: BigInt(words) }, { RECORDS: 'rec' })
    if (reloaded) add('LOAD', FPGA_BLOCKS.LOAD, { type: RegisterType.RAM, size: BigInt((map.size - FPGA_BLOCKS.LOAD) / WORD_BYTES) }, { LOAD: 'load' })
    const regDefs: RegisterBlockDef<Record<string, bigint>> = { wordSize: BITS, addrMap, registers }
    this.addSubmodule('registers', new RegisterBlock({ name: `RegisterBlock_${this.name}` }, regDefs, new Memory()), bindings, false)
    if (!reloaded) {
      this.addBody(`
      // START is the only bit that a host can write in a preloaded build
      /* verilator lint_off UNUSEDSIGNAL */
      logic unused_regs;
      /* verilator lint_on UNUSEDSIGNAL */
      assign unused_regs = ^{regs.DATA_WR, regs.WSTRB};
    `)
    }
  }

  /**
   * A domain's two resets, each asserted at once and released on the domain's clock: `board_rst_b`
   * follows the board's, for the flops that answer the host, and the harness's also waits for START.
   * With `tells`, also the flop that says the harness's reset is released here, `released`: a flop,
   * so that nothing reads a reset as data.
   */
  private addDomain (d: Domain, tells: boolean): void {
    const s = d.suffix
    this.synchronize(`sync_board_rst_b${s}`, d.clk, 'rst_b_mmio', 1n, `board_rst_b${s}`, true)
    // High once the domain's clock has run, for STATUS.READY
    this.signal(`up${s}`)
    this.addRegister({ d: new Expr("1'b1"), clk: d.clk, reset: `board_rst_b${s}`, q: `up${s}` })
    this.synchronize(`sync_up${s}`, 'clk_mmio', 'rst_b_mmio', `up${s}`, `up${s}_mmio`)

    this.synchronize(`sync_rst_b${s}`, d.clk, 'run_q', d.after === undefined ? 1n : `released${d.after}`, d.rst_b, true)
    if (tells) this.addRegister({ d: new Expr("1'b1"), clk: d.clk, reset: d.rst_b, q: `released${s}` })
  }

  /**
   * The load windows' slave. Each write of a whole word is kept, and the one that completes a record
   * sends it to its memory: the request toggles in the memory's domain, where its edge is one
   * cycle of that domain's `load_en` bit, and comes back. The bus waits for that, so the address and the word hold.
   */
  private addLoader (memories: readonly HarnessMemory[], port: LoadPort, map: FPGARegisterMap, suffixOf: (m: HarnessMemory) => string, domains: Domain[]): void {
    const beats = map.loadStride / WORD_BYTES
    const beatBits = Math.log2(beats)
    const addrLo = 2 + beatBits
    const selLo = addrLo + port.addrWidth
    this.signal('load_we')
    this.signal('load_commit')
    this.signal('load_sel', port.selWidth)
    this.signal('load_addr', port.addrWidth)
    this.signal('load_data', port.dataWidth)
    this.signal('load_en', port.enables.length)
    // Ignored while the harness may run, and for part of a word
    this.addAssign({ in: new Expr("load.WE && load.WSTRB == 4'hf && !start"), out: 'load_we' })
    this.addAssign({ in: new Expr(range('load.ADDR', selLo, port.selWidth)), out: 'load_sel' })
    this.addAssign({ in: new Expr(range('load.ADDR', addrLo, port.addrWidth)), out: 'load_addr' })

    // The record's words, and the one that completes it: the last that its own memory has
    const words = Math.ceil(port.dataWidth / BITS)
    if (beats > 1) {
      this.signal('load_beat', beatBits)
      this.signal('last_beat', beatBits)
      this.addAssign({ in: new Expr(range('load.ADDR', 2, beatBits)), out: 'load_beat' })
      const last = map.memories.map(m => new Expr(`${beatBits}'d${m.words - 1}`))
      if (new Set(last.map(String)).size === 1 || last.length === 1) this.addAssign({ in: last[0] ?? new Expr("'0"), out: 'last_beat' })
      else this.addMux({ in: last, sel: new Expr('load_sel'), out: 'last_beat', default: last[0] })
    }
    for (let b = 0; b < words; b++) {
      const width = Math.min(BITS, port.dataWidth - b * BITS)
      this.signal(`load_word_${b}`, width)
      this.addRegister({
        d: new Expr(slice('load.DATA_WR', BITS, 0, width)),
        clk: 'clk_mmio',
        reset: 'rst_b_mmio',
        en: new Expr(beats > 1 ? `load_we && load_beat == ${beatBits}'d${b}` : 'load_we'),
        q: `load_word_${b}`
      })
    }
    this.addAssign({ in: new Expr(`{${Array.from({ length: words }, (_, b) => `load_word_${words - 1 - b}`).join(', ')}}`), out: 'load_data' })
    this.addAssign({ in: new Expr(beats > 1 ? 'load_we && load_beat == last_beat' : 'load_we'), out: 'load_commit' })

    // A request per domain that has memories, in load_en's order, so that each memory is written on its
    // own clock, and no other domain's flops reach its write enable
    const enables: string[] = []
    const settled: string[] = []
    for (const d of domains) {
      const s = d.suffix
      const own = memories.filter(m => suffixOf(m) === s)
      if (own.length === 0) continue
      const mine = own.length === memories.length ? 'load_commit' : `load_commit && (${own.map(m => `load_sel == ${port.selWidth}'d${m.select}`).join(' || ')})`
      this.signal(`load_req${s}`)
      this.addRegister({ d: new Expr(`load_req${s} ^ (${mine})`), clk: 'clk_mmio', reset: 'rst_b_mmio', q: `load_req${s}` })
      this.handshake('load', s, d)
      enables.push(`load_req${s}_sync != load_seen${s}`)
      settled.push(`load_req${s} == load_ack${s}`)
    }
    this.addAssign({ in: new Expr(enables.length === 1 ? enables[0] ?? '' : `{${enables.reverse().join(', ')}}`), out: 'load_en' })
    this.addAssign({ in: new Expr(settled.map(e => `(${e})`).join(' && ')), out: 'load.READY' })
    this.addAssign({ in: new Expr("'0"), out: 'load.DATA_RD' })

    // The record counts a run uses, taken while the harness is in reset
    this.signal('records_q', port.recordsWidth)
    this.addRegister({
      d: new Expr(`{${memories.map(m => `length_${m.select}`).reverse().join(', ')}}`),
      clk: 'clk_mmio',
      reset: 'rst_b_mmio',
      en: new Expr('!start'),
      q: 'records_q'
    })
    this.addBody(`
      // The load windows are write-only, and an offset names a whole word
      /* verilator lint_off UNUSEDSIGNAL */
      logic unused_load;
      /* verilator lint_on UNUSEDSIGNAL */
      assign unused_load = ^{load.RE, load.ADDR, load.DATA_WR};
    `)
  }

  /**
   * A request's way to domain `d` and back: `<what>_req`, a toggle on `clk_mmio`, arrives as
   * `<what>_req_sync`; `<what>_seen` follows it a cycle later, so the two differ for one cycle per
   * request; and `<what>_seen` returns as `<what>_ack`.
   */
  private handshake (what: string, suffix: string, d: Domain): void {
    const board = `board_rst_b${d.suffix}`
    this.synchronize(`sync_${what}_req${suffix}`, d.clk, board, `${what}_req${suffix}`, `${what}_req${suffix}_sync`)
    this.signal(`${what}_seen${suffix}`)
    this.addRegister({ d: `${what}_req${suffix}_sync`, clk: d.clk, reset: board, q: `${what}_seen${suffix}` })
    this.synchronize(`sync_${what}_ack${suffix}`, 'clk_mmio', 'rst_b_mmio', `${what}_seen${suffix}`, `${what}_ack${suffix}`)
  }

  /**
   * The end of a run, in the report domain: the first cycle after reset with a fail bit or `done`
   * high, as SimTop takes it. The fail bits and the cycle count hold from there, so once the host's
   * side sees the end, both can be read.
   */
  private addResult (d: Domain, checks: number): void {
    const any = (net: string): string => checks === 1 ? net : `|${net}`
    const flop = (q: string, width: number, next: string, en?: string): void => {
      this.signal(q, width)
      this.addRegister({ d: new Expr(next), clk: d.clk, reset: d.rst_b, q, ...(en === undefined ? {} : { en: new Expr(en) }) })
    }
    this.signal('ending')
    this.addAssign({ in: new Expr(`done || (${any('fail')})`), out: 'ending' })
    flop('ended_q', 1, 'ended_q || ending')
    flop('fail_q', checks, 'fail', '!ended_q')
    flop('cycles_q', BITS, `cycles_q + ${BITS}'d1`, '!ended_q && !ending')

    this.synchronize('sync_ended', 'clk_mmio', 'run_q', 'ended_q', 'ended_mmio')
    this.synchronize('sync_running', 'clk_mmio', 'run_q', `released${d.suffix}`, 'released_mmio')
    this.addAssign({ in: new Expr('released_mmio && !ended_mmio'), out: 'running' })
    this.addAssign({ in: new Expr("ended_mmio ? fail_q : '0"), out: 'fails' })
    this.addAssign({ in: new Expr("ended_mmio ? cycles_q : '0"), out: 'cycles' })
    this.addAssign({ in: new Expr(any('fails')), out: 'failed' })
    this.addAssign({ in: new Expr('ended_mmio && !failed'), out: 'pass' })
  }

  /**
   * The records' slave: each read toggles a request in the report domain, which takes the word at the
   * held address into a flop there, and comes back. So the host reads a word of one cycle.
   */
  private addRecords (d: Domain, map: FPGARegisterMap): void {
    const words: Expr[] = []
    for (const c of map.checks) {
      for (const [i, v] of (c.record?.values ?? []).entries()) {
        const net = `rec_${c.name}_${i}`
        this.signal(net, v.width)
        this.addAssign({ in: new Expr(`h.${v.signal}`), out: net })
        for (let lo = 0; lo < v.width; lo += BITS) {
          const width = Math.min(BITS, v.width - lo)
          const bits = slice(net, v.width, lo, width)
          words.push(new Expr(width === BITS ? bits : `{${BITS - width}'b0, ${bits}}`))
        }
      }
    }
    const [first] = words
    if (first === undefined) return

    this.signal('rec_req')
    this.addRegister({ d: new Expr('rec_req ^ rec.RE'), clk: 'clk_mmio', reset: 'rst_b_mmio', q: 'rec_req' })
    this.handshake('rec', '', d)
    this.signal('rec_word', BITS)
    if (words.length === 1) this.addAssign({ in: first, out: 'rec_word' })
    else this.addMux({ in: words, sel: new Expr(range('rec.ADDR', 2, this.bitWidth(words.length - 1))), out: 'rec_word', default: new Expr("'0") })
    this.signal('rec_word_q', BITS)
    this.addRegister({ d: 'rec_word', clk: d.clk, reset: `board_rst_b${d.suffix}`, en: new Expr('rec_req_sync != rec_seen'), q: 'rec_word_q' })
    this.addAssign({ in: new Expr('rec_req == rec_ack'), out: 'rec.READY' })
    this.addAssign({ in: new Expr('rec_word_q'), out: 'rec.DATA_RD' })
    this.addBody(`
      // An offset names a whole word of the records, and the register block decodes their range
      /* verilator lint_off UNUSEDSIGNAL */
      logic unused_rec;
      /* verilator lint_on UNUSEDSIGNAL */
      assign unused_rec = ^rec.ADDR;
    `)
  }
}

/** The words that the first-error records take. */
export function recordWords (map: FPGARegisterMap): number {
  return map.checks.flatMap(c => c.record?.values ?? []).reduce((n, v) => n + Math.ceil(v.width / BITS), 0)
}

/** Bits `[lo + width - 1 : lo]` of `net`. */
function range (net: string, lo: number, width: number): string {
  return width === 1 ? `${net}[${lo}]` : `${net}[${lo + width - 1}:${lo}]`
}

/** The same, of a `total`-bit `net`: all of it is `net` itself, since a 1-bit signal takes no index. */
function slice (net: string, total: number, lo: number, width: number): string {
  return width === total ? net : range(net, lo, width)
}

export default FPGATop
