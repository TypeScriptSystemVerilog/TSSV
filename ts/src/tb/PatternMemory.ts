import TSSV, { Expr } from 'tssv/lib/core/TSSV'
import { type RecordLayout } from './patternRecord.js'

/**
 * How a pattern memory gets its content:
 *
 *   - `preloaded`: from its pattern file at configuration, with `initial $readmemh` (or
 *     `$readmemb`), as FPGA block RAM can be. New content means a rebuild.
 *   - `reloaded`: through a load port that a host writes between testcases or batches, so one
 *     build serves every testcase of a DUT configuration.
 */
export type PatternMemoryMode = 'preloaded' | 'reloaded'

/**
 * A pattern memory inside a component (a RecordInjector, a RecordChecker), as the component
 * describes it to a harness that registers it (Harness.registerMemories()), so that the testbench
 * generator can check a testcase's files against the memories and SimTop can load them.
 *
 * A reloaded component loads its memories through one load port: `load_en`, `load_addr` and
 * `load_data`, plus `load_src` when it has more than one memory, which selects memory k of
 * `memories` with `load_src` = k. Its memories have one depth. `load_data` is as wide as the
 * widest memory's word, and a narrower memory takes its low bits. Its `records` input holds one
 * count per memory, memory k's in bits [k*w +: w], w = bitWidth(depth).
 */
export interface ComponentMemory {
  /** Its instance path inside the component: `pattern`, or `pattern_<k>` for a checker's source k. */
  path: string
  /** Records it holds. */
  depth: number
  layout: RecordLayout
  mode: PatternMemoryMode
  /** Preloaded only: the file it loads, as the SV names it. */
  file?: string
  /** Preloaded only: the record count compiled into the component. */
  records?: number
  /**
   * A cycle table's memory, a record per row (VectorPlayer, VectorChecker, a cycleExact
   * RecordChecker). A harness's tables step through one set of rows, so the testbench generator
   * requires a testcase to give each of them the same record count.
   */
  table?: boolean
}

export interface PatternMemory_Parameters extends TSSV.TSSVParameters {
  /** The record each word holds (patternRecord.ts): one output per field. */
  layout: RecordLayout
  /** Records the memory holds. At least 2. */
  depth: number
  mode: PatternMemoryMode
  /**
   * Preloaded only: the pattern file `$readmem` loads, as written in the SV. A relative path is
   * relative to the directory the simulator or synthesis tool runs in.
   */
  file?: string
  /**
   * Gives each field a flop of its own, so that a field can drive a reset, which a block RAM's output
   * can't (SV guide RST-4). The memory is then LUT RAM or logic, so this is for short tables. Default
   * false.
   */
  fieldFlops?: boolean
}

/** The module's own signals besides its ports, which a field can't be named */
const INTERNAL = ['mem', 'word_q', 'unused_pad']

// An SV string's contents with no escapes needed: no double quote, backslash or line break
const PLAIN_PATH = /^[^"\\\n]+$/

/**
 * PatternMemory — holds a test's content, a record per word, so the content isn't compiled into
 * the RTL (doc/framework/pattern-files.md). One module serves every injector, checker and cycle
 * table.
 *
 * Ports: `clk` and `rd_addr` in; one output per field of the layout, out. In reloaded mode also
 * `load_en`, `load_addr` and `load_data` in. A preloaded build has no load port.
 *
 * The read is synchronous, the block-RAM form: the fields show the record at `rd_addr` from the
 * rising edge after it is presented. `load_data` is a whole word, as one line of a pattern file
 * holds it; the edge on which `load_en` is high writes it to `load_addr`.
 *
 * The memory has no reset. In preloaded mode its contents come from the file at configuration.
 * One register holds the whole word it read last, with no reset either, and each field output is its
 * bits of it; with `fieldFlops`, each field has its own. The module waives them all (SV guide RST-5).
 */
export class PatternMemory extends TSSV.Module {
  /**
   * Each field the user names becomes a port, so the memory writes none of its own parameters as
   * a localparam that a field could share a name with (#297 item 18)
   */
  static localparams = { omit: ['depth', 'fieldFlops'] }
  declare params: PatternMemory_Parameters
  /**
   * @param params the record layout, the depth and the mode
   * @param owner whose memory it is, for its error messages: the module name of the component that
   * builds it, then its instance name, such as `RecordInjector_tb_s_in.pattern`. It doesn't change
   * the module, so it isn't one of the parameters
   * @throws `PatternMemory: ...`, or `PatternMemory <owner>: ...`, for a depth below 2, a file that
   * is missing or that a reloaded memory has, a file path that an SV string can't hold, or a field
   * named like one of the memory's own signals
   */
  constructor (params: PatternMemory_Parameters, owner?: string) {
    super({ name: params.name, layout: params.layout, depth: params.depth, mode: params.mode, file: params.file, ...(params.fieldFlops === true ? { fieldFlops: true } : {}) })
    const { layout, depth, mode, file } = params
    const fieldFlops = params.fieldFlops === true
    const what = owner === undefined ? 'PatternMemory' : `PatternMemory ${owner}`
    if (!Number.isInteger(depth) || depth < 2) throw Error(`${what}: depth must be an integer of at least 2, got ${depth}`)
    if (mode === 'preloaded' && file === undefined) throw Error(`${what}: a preloaded memory needs a file`)
    if (mode === 'reloaded' && file !== undefined) throw Error(`${what}: a reloaded memory loads through its load port, not from ${file}`)
    if (file !== undefined && !PLAIN_PATH.test(file)) throw Error(`${what}: the file path ${JSON.stringify(file)} has a quote, a backslash or a line break`)
    const addrWidth = this.bitWidth(depth - 1)
    const w = layout.wordWidth

    this.IOs = {
      clk: { direction: 'input', isClock: 'posedge' },
      rd_addr: { direction: 'input', width: addrWidth }
    }
    if (mode === 'reloaded') {
      this.IOs.load_en = { direction: 'input' }
      this.IOs.load_addr = { direction: 'input', width: addrWidth }
      this.IOs.load_data = { direction: 'input', width: w }
    }
    for (const f of layout.fields) {
      if (f.name in this.IOs || INTERNAL.includes(f.name)) throw Error(`${what}: field ${f.name} has the name of one of the memory's own signals`)
      this.IOs[f.name] = { direction: 'output', width: f.width }
    }

    // Storage, filled from the pattern file or through the load port
    this.addSignal('mem', { width: w, isArray: BigInt(depth), ...(fieldFlops ? { attributes: { ram_style: 'distributed' } } : {}) })
    if (mode === 'preloaded') {
      this.addBody(`
        // Loaded from the pattern file at configuration: the SV guide's one exception to SYN-1,
        // which FPGA tools build as block RAM contents
        initial $readmem${layout.radix}("${file}", mem);
      `)
    } else {
      this.addSequentialAlways({ clk: 'clk', outputs: ['mem'] }, `
        begin : load
          if (load_en) begin
            mem[load_addr] <= load_data;
          end
        end
      `)
      this.addResetWaiver('mem', 'memory')
    }

    const slot = (word: string, lo: number, width: number): string => w === width ? word : width === 1 ? `${word}[${lo}]` : `${word}[${lo + width - 1}:${lo}]`
    if (fieldFlops) {
      // The read: each field in a flop of its own, straight from the word at rd_addr
      this.addSequentialAlways({ clk: 'clk', outputs: layout.fields.map(f => f.name) }, `
        begin : read
          ${layout.fields.map(f => `${f.name} <= ${slot('mem[rd_addr]', f.lo, f.width)};`).join('\n          ')}
        end
      `)
      for (const f of layout.fields) this.addResetWaiver(f.name, 'memory read data, which a read replaces on every clock edge')
      return
    }

    // The read: the whole word at rd_addr, in one register. With the address inline in a clocked block it
    // is the form that synthesis tools map to block RAM (as in SRAM; an always_comb read first would
    // make the array read combinational). It has to be one register for the whole word: with a register
    // per field, Vivado builds a preloaded memory's contents as logic
    this.addSignal('word_q', { width: w })
    this.addSequentialAlways({ clk: 'clk', outputs: ['word_q'] }, `
      begin : read
        word_q <= mem[rd_addr];
      end
    `)
    this.addResetWaiver('word_q', 'memory read data; block RAM\'s read register has no reset')
    const bits = (lo: number, width: number): string => slot('word_q', lo, width)
    for (const f of layout.fields) this.addAssign({ in: new Expr(bits(f.lo, f.width)), out: f.name })

    // The bits that pad a field to whole digits are stored, and never read
    const pads: string[] = []
    let next = w
    for (const f of [...layout.fields].sort((a, b) => b.lo - a.lo)) {
      const top = f.lo + f.width
      if (next > top) pads.push(bits(top, next - top))
      next = f.lo
    }
    if (next > 0) pads.push(bits(0, next))
    if (pads.length > 0) {
      this.addBody(`
        // The bits that pad a field to whole digits of its file hold nothing
        /* verilator lint_off UNUSEDSIGNAL */
        logic unused_pad;
        /* verilator lint_on UNUSEDSIGNAL */
        assign unused_pad = ^{${pads.join(', ')}};
      `)
    }
  }
}

export default PatternMemory
