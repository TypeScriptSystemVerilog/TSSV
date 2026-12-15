/**
 * Spike #255: the examples of doc/ideas/types-and-blasted-ports/types-and-blasted-ports-spec.md
 * §9, built in TSSV on the prototype, and the checks the spec asks for.
 *
 * Test 1: types. PacketBus declares an enum, two structs and their union, and opts in to `name`;
 *         PacketGen drives its typed signal through a port, PacketParse takes the union on a plain
 *         port and keeps an enum register reset to a member's name, PacketTop wires them with a
 *         local bundle and binds the typed signal to the typed port
 * Test 2: nesting. Inner nests an enum and structs in a union in a struct; Outer's struct and union
 *         have Inner's types as fields; NestTop reads five levels down and keeps an enum register
 * Test 3: constants. Consts writes its numbers, boolean and 64-bit value as localparams; ConstsUse
 *         names them, and an enum member, through usePackage(); ModConsts writes its own
 *         parameters as localparams and names one in its text
 * Test 4: blasting. RegFile turns on noInterfacePorts; MemTop binds it and a plain MemMaster to
 *         one bundle
 * Test 5: each example's files lint with Verilator -Wall, with USE_INCLUDES naming only the top
 *         and with every file named in the returned order
 * Test 6: the errors: a `name` on a class that doesn't opt in, a ref() to a name the package
 *         doesn't hold, a package named in text but not declared, a cycle between packages, two
 *         interfaces with one name, a type mismatch on a binding, setNoInterfacePorts() too late,
 *         and one module name blasted in one place and not another
 */
import { Module, Interface, Expr, type TSSVParameters, type IOSignals, TSSV_ROOT } from 'tssv/lib/core/TSSV'
import { Enum, PackedStruct, PackedUnion } from 'tssv/lib/core/Types'
import { Memory } from 'tssv/lib/interfaces/Memory'
import { readFileSync, rmSync } from 'fs'
import { basename } from 'path'
import { spawnSync } from 'child_process'

const OUT = 'sv-examples/test_spike255'
rmSync(OUT, { recursive: true, force: true })

let passed = 0
let failed = 0
function check (label: string, ok: boolean, detail?: string): void {
  if (ok) {
    console.log(`PASS: ${label}`)
    passed++
  } else {
    console.error(`FAIL: ${label}${detail !== undefined ? `\n  ${detail}` : ''}`)
    failed++
  }
}
function throws (label: string, f: () => unknown, match: RegExp): void {
  try {
    f()
    check(label, false, 'did not throw')
  } catch (e) {
    const msg = (e as Error).message
    check(label, match.test(msg), msg)
  }
}

const clkRst = (): IOSignals => ({
  clk: { direction: 'input', isClock: 'posedge' },
  rst_n: { direction: 'input', isReset: 'lowasync' }
})

// ---- Test 1: types ----------------------------------------------------------------------------
class PacketBus extends Interface {
  static takesName = true
  constructor (params: { dataWidth?: number } = {}, role?: 'source' | 'sink') {
    const dataWidth = params.dataWidth ?? 8
    super('PacketBus', { name: `PacketBus_d${dataWidth}`, dataWidth }, role)
    const kind = new Enum('kind_e', 2, { READ: 0, WRITE: 1, DATA: 2 })
    const head = new PackedStruct('head_t', [
      { name: 'kind', type: kind },
      { name: 'dest', width: 4 },
      { name: 'len', width: 6 }
    ])
    const beat = new PackedStruct('beat_t', [{ name: 'data', width: dataWidth }])
    const word = new PackedUnion('word_t', [{ name: 'head', type: head }, { name: 'beat', type: beat }])
    this.types = { kind_e: kind, head_t: head, beat_t: beat, word_t: word }
    this.signals = { word: { type: word }, is_head: { width: 1 }, valid: { width: 1 } }
    this.modports = {
      source: { word: 'output', is_head: 'output', valid: 'output' },
      sink: { word: 'input', is_head: 'input', valid: 'input' }
    }
  }
}

class PacketGen extends Module {
  constructor () {
    super({ name: 'PacketGen' }, clkRst())
    const bus = this.addInterface('out', new PacketBus({ dataWidth: 8 }, 'source'))
    this.addSignal('count_nxt', { width: 2 })
    this.addSignal('count', { width: 2 })
    this.addAssign({ in: new Expr("count + 2'd1"), out: 'count_nxt' })
    this.addRegister({ d: 'count_nxt', q: 'count', clk: 'clk', reset: 'rst_n' })
    this.addSignal('w', { type: bus.types.word_t })
    this.addBody(`
  always_comb begin : build_word
    w = '0;
    if (count == 2'd0) begin
      w.head.kind = PacketBus_d8::WRITE;
      w.head.dest = 4'd1;
      w.head.len  = 6'd1;
    end else begin
      w.beat.data = 8'd7;
    end
  end
  assign out.word    = w;
  assign out.is_head = (count == 2'd0);
  assign out.valid   = 1'b1;`)
  }
}

class PacketParse extends Module {
  constructor () {
    const bus = new PacketBus({ dataWidth: 8 })           // only for its types: no instance
    super({ name: 'PacketParse' }, {
      ...clkRst(),
      word: { direction: 'input', type: bus.types.word_t },
      is_head: { direction: 'input' },
      valid: { direction: 'input' },
      kind_q: { direction: 'output', type: bus.types.kind_e },
      data_q: { direction: 'output', width: 8 }
    })
    this.addSignal('kind_d', { type: bus.types.kind_e })
    this.addSignal('take_head', {})
    this.addSignal('take_beat', {})
    this.addSignal('data_d', { width: 8 })
    this.addBody(`
  assign kind_d    = word.head.kind;
  assign data_d    = word.beat.data;
  assign take_head = valid && is_head;
  assign take_beat = valid && !is_head;`)
    this.addRegister({ d: 'kind_d', q: 'kind_q', clk: 'clk', reset: 'rst_n', en: 'take_head', resetVal: 0n })
    this.addRegister({ d: 'data_d', q: 'data_q', clk: 'clk', reset: 'rst_n', en: 'take_beat' })
  }
}

class PacketTop extends Module {
  constructor () {
    const bus = new PacketBus({ dataWidth: 8 })
    super({ name: 'PacketTop' }, {
      ...clkRst(),
      kind_q: { direction: 'output', type: bus.types.kind_e },
      data_q: { direction: 'output', width: 8 }
    })
    this.addInterface('bus', bus)                       // no role: a local bundle
    this.addSubmodule('u_gen', new PacketGen(), { out: 'bus' })
    this.addSubmodule('u_parse', new PacketParse(), { word: 'bus.word', valid: 'bus.valid', is_head: 'bus.is_head' })
  }
}

// ---- Test 2: nesting --------------------------------------------------------------------------
class Inner extends Interface {
  static takesName = true
  constructor (params: { dataWidth?: number } = {}) {
    const dataWidth = params.dataWidth ?? 16
    super('Inner', { name: `Inner_d${dataWidth}`, dataWidth })
    const kind = new Enum('kind_e', 2, { RD: 0, WR: 1 })
    const coord = new PackedStruct('coord_t', [{ name: 'x', width: 4 }, { name: 'y', width: 4 }])
    const head = new PackedStruct('head_t', [{ name: 'kind', type: kind }, { name: 'dest', type: coord }, { name: 'len', width: 6 }])
    const beat = new PackedStruct('beat_t', [{ name: 'data', width: dataWidth }])
    const word = new PackedUnion('word_t', [{ name: 'head', type: head }, { name: 'beat', type: beat }])
    const frame = new PackedStruct('frame_t', [{ name: 'valid', width: 1 }, { name: 'word', type: word }])
    this.types = { kind_e: kind, coord_t: coord, head_t: head, beat_t: beat, word_t: word, frame_t: frame }
  }
}

class Outer extends Interface {
  static takesName = true
  constructor (inner: Inner) {
    super('Outer', { name: `Outer_d${String(inner.params.dataWidth)}`, dataWidth: inner.params.dataWidth })
    const tagged = new PackedStruct('tagged_t', [{ name: 'frame', type: inner.types.frame_t }, { name: 'tag', width: 2 }])
    const word2 = new PackedUnion('word2_t', [{ name: 'head', type: inner.types.head_t }, { name: 'beat', type: inner.types.beat_t }])
    this.types = { tagged_t: tagged, word2_t: word2 }
  }
}

class NestTop extends Module {
  constructor () {
    const inner = new Inner({ dataWidth: 16 })
    const outer = new Outer(inner)
    super({ name: 'NestTop' }, {
      ...clkRst(),
      in: { direction: 'input', type: outer.types.tagged_t },
      w: { direction: 'input', type: outer.types.word2_t },
      kind_q: { direction: 'output', type: inner.types.kind_e },
      dx: { direction: 'output', width: 4 },
      d: { direction: 'output', width: 16 },
      tag: { direction: 'output', width: 2 }
    })
    this.addSignal('kind_d', { type: inner.types.kind_e })
    this.addSignal('take', {})
    this.addBody(`
  assign kind_d = in.frame.word.head.kind;
  assign take   = in.frame.valid;
  assign dx     = in.frame.word.head.dest.x;   // struct > struct > union > struct > struct
  assign d      = w.beat.data;
  assign tag    = in.tag;`)
    this.addRegister({ d: 'kind_d', q: 'kind_q', clk: 'clk', reset: 'rst_n', en: 'take', resetVal: 0n })
  }
}

// ---- Test 3: constants ------------------------------------------------------------------------
class Consts extends Interface {
  static takesName = true
  constructor () {
    super('Consts', { name: 'Consts_d8', dataWidth: 8, depth: 16, bypass: true, seed: 0x0123456789abcdefn })
    this.types = { mode_e: new Enum('mode_e', 2, { IDLE: 0, READ: 1, WRITE: 2 }) }
  }
}

class ConstsUse extends Module {
  constructor () {
    const consts = new Consts()
    super({ name: 'ConstsUse' }, {
      d: { direction: 'input', width: 8 },
      mode: { direction: 'input', type: consts.types.mode_e },
      q: { direction: 'output', width: 8 },
      hit: { direction: 'output' },
      s: { direction: 'output', width: 64 }
    })
    const p = this.usePackage(consts)
    this.addBody(`
  assign q   = ${p.ref('bypass')} ? d : '0;
  assign hit = (mode == ${p.ref('WRITE')}) && (${p.ref('depth')} > 2);
  assign s   = ${p.ref('seed')};`)
  }
}

interface ModConstsParameters extends TSSVParameters {
  dataWidth: number
  depth: number
  bypass: boolean
  macroConfig: string
}
class ModConsts extends Module<ModConstsParameters> {
  constructor (params: ModConstsParameters) {
    super(params, { ...clkRst(), push: { direction: 'input' }, full: { direction: 'output' } })
    this.addSignal('count', { width: 5 })
    this.addSignal('count_nxt', { width: 5 })
    this.addSignal('grow', {})
    this.addBody(`
  assign full = (count == 5'(depth));       // the module's own text names its localparam
  assign grow = push && !full;`)
    this.addAssign({ in: new Expr("count + 5'd1"), out: 'count_nxt' })
    this.addRegister({ d: 'count_nxt', q: 'count', clk: 'clk', reset: 'rst_n', en: 'grow' })
  }
}

// ---- Test 4: blasting -------------------------------------------------------------------------
const memParams = { DATA_WIDTH: 32, ADDR_WIDTH: 16 } as const

class RegFile extends Module {
  constructor (blast = true) {
    super({ name: 'RegFile' }, { ...clkRst() })
    this.addInterface('regs', new Memory(memParams, 'inward'))
    this.addSignal('word0', { width: 32 })
    this.addSignal('word0_nxt', { width: 32 })
    this.addSignal('take', {})
    this.addSignal('unused_addr', {})
    this.addBody(`
  assign take        = regs.WE && (regs.ADDR[3:2] == 2'd0);
  assign word0_nxt   = {regs.WSTRB[3] ? regs.DATA_WR[31:24] : word0[31:24],
                        regs.WSTRB[2] ? regs.DATA_WR[23:16] : word0[23:16],
                        regs.WSTRB[1] ? regs.DATA_WR[15:8]  : word0[15:8],
                        regs.WSTRB[0] ? regs.DATA_WR[7:0]   : word0[7:0]};
  assign regs.DATA_RD = word0;
  assign regs.READY   = regs.RE || regs.WE;
  assign unused_addr  = ^{regs.ADDR[15:4], regs.ADDR[1:0]};`)
    this.addRegister({ d: 'word0_nxt', q: 'word0', clk: 'clk', reset: 'rst_n', en: 'take' })
    if (blast) this.setNoInterfacePorts()
  }
}

class MemMaster extends Module {
  constructor () {
    super({ name: 'MemMaster' }, { ...clkRst(), rdata: { direction: 'output', width: 32 } })
    this.addInterface('mem', new Memory(memParams, 'outward'))
    this.addSignal('step', { width: 2 })
    this.addSignal('step_nxt', { width: 2 })
    this.addSignal('advance', {})
    this.addSignal('take', {})
    this.addBody(`
  assign advance     = (step != 2'd2);
  assign step_nxt    = step + 2'd1;
  assign mem.ADDR    = 16'h0000;
  assign mem.DATA_WR = 32'hA5A5_0001;
  assign mem.WSTRB   = 4'hF;
  assign mem.WE      = (step == 2'd0);
  assign mem.RE      = (step == 2'd1);
  assign take        = mem.RE && mem.READY;`)
    this.addRegister({ d: 'step_nxt', q: 'step', clk: 'clk', reset: 'rst_n', en: 'advance' })
    this.addRegister({ d: 'mem.DATA_RD', q: 'rdata', clk: 'clk', reset: 'rst_n', en: 'take' })
  }
}

class MemTop extends Module {
  constructor () {
    super({ name: 'MemTop' }, { ...clkRst(), rdata: { direction: 'output', width: 32 } })
    this.addInterface('bus', new Memory(memParams))
    this.addSubmodule('u_master', new MemMaster(), { mem: 'bus' })
    this.addSubmodule('u_regs', new RegFile(), { regs: 'bus' })
  }
}

// A blasted module whose interface member has a struct type: its port is one vector of that type
class ParseTile extends Module {
  constructor () {
    super({ name: 'ParseTile' }, { ...clkRst(), kind_q: { direction: 'output', width: 2 } })
    this.addInterface('in', new PacketBus({ dataWidth: 8 }, 'sink'))
    this.addSignal('take', {})
    this.addSignal('kind_d', { width: 2 })
    this.addBody(`
  assign take   = in.valid && in.is_head;
  assign kind_d = in.word.head.kind;          // reads 2 of the word's 12 bits`)
    this.addRegister({ d: 'kind_d', q: 'kind_q', clk: 'clk', reset: 'rst_n', en: 'take' })
    this.setNoInterfacePorts()
  }
}

// ---- Write each example, and Test 5: lint ------------------------------------------------------
const verilator = spawnSync('verilator', ['--version'], { encoding: 'utf8' }).status === 0
const examples: Array<{ dir: string, top: Module, extraTops?: string[] }> = [
  { dir: 'types', top: new PacketTop(), extraTops: ['PacketParse'] },
  { dir: 'nesting', top: new NestTop() },
  { dir: 'constants', top: new ConstsUse() },
  { dir: 'constants_module', top: new ModConsts({ dataWidth: 32, depth: 16, bypass: false, macroConfig: 'sram_1rw' }) },
  { dir: 'blasting', top: new MemTop(), extraTops: ['RegFile'] },
  { dir: 'blasting_typed', top: new ParseTile() }
]
const written: Record<string, string[]> = {}
for (const ex of examples) {
  const dir = `${OUT}/${ex.dir}`
  const files = ex.top.writeSystemVerilogFiles(dir)
  written[ex.dir] = files
  check(`${ex.dir}: writes ${files.map(f => basename(f)).join(', ')}`, files.length > 0)
  if (!verilator) continue
  for (const top of [ex.top.name, ...(ex.extraTops ?? [])]) {
    const lint = (label: string, args: string[]): void => {
      const run = spawnSync('verilator', ['--lint-only', '-Wall', `${TSSV_ROOT}/doc/rtl-style/sv-style/common_waivers.vlt`,
        '--top-module', top, ...args], { encoding: 'utf8' })
      check(label, run.status === 0, `${run.stdout}${run.stderr}`)
    }
    lint(`${ex.dir}: ${top} lints with USE_INCLUDES, naming only its file`, ['+define+USE_INCLUDES', `+incdir+${dir}`, `${dir}/${top}.sv`])
    lint(`${ex.dir}: ${top} lints with every file named, in the returned order`, files)
  }
}
if (!verilator) console.log('SKIP: Verilator lints (verilator not found)')

const text = (dir: string, name: string): string => readFileSync(`${OUT}/${dir}/${name}.sv`, 'utf8')
check('types: PacketBus_d8.sv holds the package and PacketBus_d8_intf',
  /package PacketBus_d8;/.test(text('types', 'PacketBus_d8')) && /interface PacketBus_d8_intf;/.test(text('types', 'PacketBus_d8')))
check('types: beat_t is padded to word_t\'s 12 bits', /logic \[3:0\] pad;/.test(text('types', 'PacketBus_d8')))
check('types: the enum register resets to a member name', /kind_q <= PacketBus_d8::READ;/.test(text('types', 'PacketParse')))
check('nesting: Outer_d16.sv includes Inner_d16.sv', /`include "Inner_d16.sv"/.test(text('nesting', 'Outer_d16')))
check('nesting: Inner_d16.sv comes before Outer_d16.sv in the returned order',
  written.nesting.findIndex(f => f.endsWith('Inner_d16.sv')) < written.nesting.findIndex(f => f.endsWith('Outer_d16.sv')))
check('constants: Consts_d8 writes the 64-bit seed as a longint', /localparam longint unsigned seed = 64'h123456789abcdef;/.test(text('constants', 'Consts_d8')))
check('constants: ModConsts writes its numbers and boolean, not its string',
  /localparam int unsigned depth = 16;/.test(text('constants_module', 'ModConsts_false_32_16_sram_1rw')) &&
  !/macroConfig =/.test(text('constants_module', 'ModConsts_false_32_16_sram_1rw').replace(/\/\/.*$/gm, '')))
check('blasting: RegFile has regs_ADDR and a local memory_bidi_32_16_intf regs',
  /input\s+logic\s+\[15:0\]\s+regs_ADDR/.test(text('blasting', 'RegFile')) && /memory_bidi_32_16_intf regs \(\)/.test(text('blasting', 'RegFile')))
check('blasting: MemTop binds u_regs member by member', /\.regs_ADDR\(bus\.ADDR\)/.test(text('blasting', 'MemTop')))

// ---- Test 6: the errors -----------------------------------------------------------------------
class NoName extends Interface {
  constructor () { super('NoName', { name: 'x', w: 1 }) }
}
throws('a name on an interface class that does not opt in throws', () => new NoName(), /takes no name parameter/)
throws('ref() to a name the package does not hold throws', () => new (class extends Module {
  constructor () { super({ name: 'BadRef' }); this.usePackage(new Consts()).ref('nope') }
})(), /holds no nope/)
throws('a package written in the run, named in a module\'s text but not declared there, throws', () => {
  const undeclared = new Module({ name: 'Undeclared' }, { y: { direction: 'output' } })
  undeclared.addBody('  assign y = Consts_d8::bypass;')
  const top = new Module({ name: 'TwoUsers' }, { d: { direction: 'input', width: 8 }, mode: { direction: 'input', type: new Consts().types.mode_e } })
  top.addSubmodule('u_use', new ConstsUse(), {})
  top.addSubmodule('u_undeclared', undeclared, {}, true, true)
  return top.writeSystemVerilogFiles(`${OUT}/err_undeclared`)
}, /module Undeclared names package Consts_d8 but doesn't use it/)
throws('a cycle between packages throws', () => {
  class CycA extends Interface { static takesName = true; constructor () { super('CycA', { name: 'CycA' }) } }
  class CycB extends Interface { static takesName = true; constructor () { super('CycB', { name: 'CycB' }) } }
  const a = new CycA(); const b = new CycB()
  const at = new PackedStruct('a_t', [{ name: 'a', width: 4 }])
  const bt = new PackedStruct('b_t', [{ name: 'b', width: 4 }])
  a.types = { a_t: at, ab_t: new PackedStruct('ab_t', [{ name: 'b', type: bt }]) }
  b.types = { b_t: bt, ba_t: new PackedStruct('ba_t', [{ name: 'a', type: at }]) }
  return new Module({ name: 'CycTop' }, { i: { direction: 'input', type: a.types.ab_t } }).writeSystemVerilogFiles(`${OUT}/err_cycle`)
}, /cycle has no file order/)
throws('two interfaces with one name and different parameters throw', () => {
  class Same extends Interface { static takesName = true; constructor (w: number) { super('Same', { name: 'Same', w }, 'sink', { a: { width: w } }); this.modports = { sink: { a: 'input' } } } }
  const m = new Module({ name: 'TwoSame' })
  m.addInterface('p', new Same(1)); m.addInterface('q', new Same(2))
  return m.writeSystemVerilogFiles(`${OUT}/err_same`)
}, /two interfaces are named Same/)
throws('a type mismatch on a binding throws', () => {
  const inner = new Inner()
  const child = new Module({ name: 'TakesFrame' }, { f: { direction: 'input', type: inner.types.frame_t } })
  const parent = new Module({ name: 'GivesWord' }, { g: { direction: 'input', type: inner.types.word_t } })
  return parent.addSubmodule('u', child, { f: 'g' })
}, /type mismatch binding TakesFrame\.f/)
throws('setNoInterfacePorts() after addSubmodule() throws', () => {
  const r = new RegFile(false)
  const top = new Module({ name: 'Late' }, clkRst())
  top.addInterface('bus', new Memory(memParams))
  top.addSubmodule('u', r, { regs: 'bus' })
  r.setNoInterfacePorts()
}, /after the module was added/)
throws('one module name blasted in one place and not in another throws', () => {
  const top = new Module({ name: 'Mixed' }, clkRst())
  top.addInterface('bus', new Memory(memParams))
  top.addInterface('bus2', new Memory(memParams))
  top.addSubmodule('u1', new RegFile(true), { regs: 'bus' })
  top.addSubmodule('u2', new RegFile(false), { regs: 'bus2' })
  return top.writeSystemVerilogFiles(`${OUT}/err_mixed`)
}, /differ in noInterfacePorts/)

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
