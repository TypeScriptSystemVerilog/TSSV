/**
 * Self-checking test for typed signals and ports, and the type check on bindings (#263,
 * types-and-blasted-ports spec §5.1 and §5.2). A signal or port of a module or an interface takes a
 * type of an interface's package, `{ type: bus.types.word_t }`: TSSV declares it by the type's full
 * name, its width comes from the type, and the module's file includes the type's package, found
 * through the type's link. A member select through a typed signal, such as `word.head.dest`, has
 * the field's width in a builder. Binding a typed signal to a port checks that the two have the
 * same type, by package and type name.
 *
 * Test 1: the types example in full: PacketBus_d8's SV interface types its `word`, and
 *         PacketParse's and PacketTop's ports match the spec's hand-written files
 * Test 2: the nesting example in full: NestTop's and InnerUse's ports match the hand-written files,
 *         each includes the packages of its ports' types with no usePackage(), and NestTop's text
 *         names Inner_d16, whose type its port has
 * Test 3: an interface whose signal has another interface's type includes that package's file,
 *         and a module drives the member from a port of the type; with no constants or types of
 *         its own, it writes no package (#290)
 * Test 4: widths: ports() gives a typed port's width, as does signalWidth() to a typed signal or
 *         port, here or in a submodule, and a builder takes a member select's width, through a
 *         port, a signal or an interface member; a name that isn't a field throws, in addMux()'s
 *         inputs too
 * Test 5: bindings: the same type from two objects binds, as does a member select of the port's
 *         type, and createMissing copies the type; two different types throw, as does a plain
 *         signal on a typed port. A plain, unsigned port takes a typed signal of its width, except
 *         a plain output that would drive an enum (#310)
 * Test 6: the declaration errors: a typed signal with a width, and a type of no interface
 * Test 7: Verilator lints each example's top under -Wall, with USE_INCLUDES naming only its file
 *         and with every file named in the returned order
 * Test 8: Verilator simulates the types example with the spec's hand-written testbench, tb_types.sv
 * Test 9: a name that a builder makes from a member select or an interface member, as
 *         addRegister(), addAdder() and autoWidthExtension do, has '_' for each '.'; two signals
 *         whose names would become one throw (#310)
 */
import { Interface, Module, Expr, TSSV_ROOT, type IOSignals, type LocalparamRequest } from 'tssv/lib/core/TSSV'
import { Enum, PackedStruct, PackedUnion } from 'tssv/lib/core/Types'
import { SFIFO } from 'tssv/lib/modules/SFIFO'
import { emittedFiles } from 'tssv/test/models/emitted'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { basename, join } from 'path'
import { spawnSync } from 'child_process'

const OUT = 'sv-examples/test_typedSignals'
const EXAMPLES = `${TSSV_ROOT}/doc/ideas/types-and-blasted-ports/examples`
const WAIVERS = `${TSSV_ROOT}/doc/rtl-style/sv-style/common_waivers.vlt`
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

// The error a function throws, or '' if it throws none
function thrown (f: () => unknown): string {
  try {
    f()
  } catch (e) {
    return (e as Error).message
  }
  return ''
}

function throws (label: string, f: () => unknown, match: RegExp): void {
  const msg = thrown(f)
  check(label, match.test(msg), msg === '' ? 'did not throw' : msg)
}

const clkRst = (): IOSignals => ({
  clk: { direction: 'input', isClock: 'posedge' },
  rst_n: { direction: 'input', isReset: 'lowasync' }
})

// SV text without comments, with its spaces collapsed and none beside punctuation
function squash (sv: string): string {
  return sv.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, '')
    .replace(/\s+/g, ' ').replace(/ (?=[^\w$])|(?<=[^\w$]) /g, '').trim()
}

// The port declarations of module `name` in `sv`, squashed, in order
function ports (sv: string, name: string): string[] {
  const header = new RegExp(`module\\s+${name}\\s*\\(([\\s\\S]*?)\\);`).exec(sv.replace(/\/\/.*$/gm, ''))?.[1] ?? ''
  return squash(header).split(',')
}

// Whether module `name`'s ports in `ours` are the hand-written file's, in order
function samePorts (label: string, ours: string, theirs: string, name: string): void {
  const a = ports(ours, name)
  const b = ports(readFileSync(theirs, 'utf8'), name)
  check(`${label}: its ports match the hand-written file's`, a.join() === b.join(), `TSSV: ${a.join(', ')}\n  hand-written: ${b.join(', ')}`)
}

// ---- The designs --------------------------------------------------------------------------
// The types example's interface (spec §4.1 and §5.2), whose `word` signal has its own type word_t
interface PacketBusParameters { dataWidth?: number }
class PacketBus extends Interface {
  static takesName = true
  constructor (params: PacketBusParameters = {}, role?: 'source' | 'sink') {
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
    this.addType(kind)
    this.addType(head)
    this.addType(beat)
    this.addType(word)
    this.signals = { word: { type: word }, is_head: { width: 1 }, valid: { width: 1 } }
    this.modports = {
      source: { word: 'output', is_head: 'output', valid: 'output' },
      sink: { word: 'input', is_head: 'input', valid: 'input' }
    }
  }
}

// Drives its interface port's typed signal from a local signal of the type, which an
// always_comb builds (spec §9: Yosys's own reader infers a latch if the block writes the member)
class PacketGen extends Module {
  static takesName = true
  constructor () {
    super({ name: 'PacketGen' }, clkRst())
    const bus = new PacketBus({ dataWidth: 8 }, 'source')
    this.addInterface('out', bus)
    const p = this.usePackage(bus)
    this.addSignal('n', { width: 8 })
    this.addRegister({ d: new Expr("n + 8'd1"), q: 'n', clk: 'clk', reset: 'rst_n' })
    this.addSignal('word', { type: bus.types.word_t })
    this.addCombAlways({ outputs: ['word'] }, `
      begin : pick
        word = '0;
        if (n[1:0] == 2'd0) begin
          word.head.kind = ${p.ref('WRITE')};
          word.head.dest = n[5:2];
          word.head.len  = 6'd3;
        end else begin
          word.beat.data = n;
        end
      end`)
    this.addAssign({ in: new Expr('word'), out: 'out.word' })
    this.addAssign({ in: new Expr("(n[1:0] == 2'd0)"), out: 'out.is_head' })
    this.addAssign({ in: new Expr("1'b1"), out: 'out.valid' })
  }
}

// Takes a word_t on a plain port, with no instance of the interface, and reads its fields through
// the union. Its kind_e register resets to a member's name (#264)
class PacketParse extends Module {
  static takesName = true
  constructor () {
    const bus = new PacketBus({ dataWidth: 8 }) // only for its types: no instance
    super({ name: 'PacketParse' }, {
      ...clkRst(),
      valid: { direction: 'input' },
      is_head: { direction: 'input' },
      word: { direction: 'input', type: bus.types.word_t },
      kind_q: { direction: 'output', type: bus.types.kind_e },
      dest_q: { direction: 'output', width: 4 },
      data_q: { direction: 'output', width: 8 }
    })
    this.addSignal('unused_len_pad', {})
    this.addAssign({ in: new Expr('^{word.head.len, word.beat.pad}'), out: 'unused_len_pad' })
    this.addRegister({ d: 'word.head.kind', q: 'kind_q', clk: 'clk', reset: 'rst_n', en: new Expr('valid && is_head') })
    this.addRegister({ d: 'word.head.dest', q: 'dest_q', clk: 'clk', reset: 'rst_n', en: new Expr('valid && is_head') })
    this.addRegister({ d: 'word.beat.data', q: 'data_q', clk: 'clk', reset: 'rst_n', en: new Expr('valid && !is_head') })
  }
}

// A local bundle of the interface, connected as today, and its typed signal bound to a plain port
// of the same type. Its own port takes a type from the same interface object (spec §5.2)
class PacketTop extends Module {
  static takesName = true
  constructor () {
    super({ name: 'PacketTop' })
    const bus = new PacketBus({ dataWidth: 8 }) // no role: a local bundle
    this.addInterface('bus', bus)
    this.IOs = {
      ...clkRst(),
      kind_q: { direction: 'output', type: bus.types.kind_e },
      dest_q: { direction: 'output', width: 4 },
      data_q: { direction: 'output', width: 8 }
    }
    this.addSubmodule('u_gen', new PacketGen(), { out: 'bus' })
    this.addSubmodule('u_parse', new PacketParse(), { word: 'bus.word', valid: 'bus.valid', is_head: 'bus.is_head' })
  }
}

// The nesting example's interfaces (spec §5.1). The hand-written files write no constants, so these
// leave dataWidth out
class Inner extends Interface {
  static takesName = true
  static localparams: LocalparamRequest = { omit: ['dataWidth'] }
  constructor (params: { dataWidth?: number } = {}) {
    const dataWidth = params.dataWidth ?? 16
    super('Inner', { name: `Inner_d${dataWidth}`, dataWidth })
    const kind = new Enum('kind_e', 2, { RD: 0, WR: 1 })
    const coord = new PackedStruct('coord_t', [{ name: 'x', width: 4 }, { name: 'y', width: 4 }])
    const head = new PackedStruct('head_t', [{ name: 'kind', type: kind }, { name: 'dest', type: coord }, { name: 'len', width: 6 }])
    const beat = new PackedStruct('beat_t', [{ name: 'data', width: dataWidth }])
    const word = new PackedUnion('word_t', [{ name: 'head', type: head }, { name: 'beat', type: beat }])
    const frame = new PackedStruct('frame_t', [{ name: 'valid', width: 1 }, { name: 'word', type: word }])
    this.addType(kind)
    this.addType(coord)
    this.addType(head)
    this.addType(beat)
    this.addType(word)
    this.addType(frame)
  }
}

class Outer extends Interface {
  static takesName = true
  static localparams: LocalparamRequest = { omit: ['dataWidth'] }
  constructor (inner: Inner) {
    const dataWidth = Number(inner.params.dataWidth)
    super('Outer', { name: `Outer_d${dataWidth}`, dataWidth })
    const tagged = new PackedStruct('tagged_t', [{ name: 'frame', type: inner.types.frame_t }, { name: 'tag', width: 2 }])
    const word2 = new PackedUnion('word2_t', [{ name: 'head', type: inner.types.head_t }, { name: 'beat', type: inner.types.beat_t }])
    this.addType(tagged)
    this.addType(word2)
  }
}

// Ports of Outer's types, whose fields have Inner's, and of Inner's enum; reads five levels down.
// Its kind_q register resets to Inner_d16::RD with no usePackage(): its kind_q has Inner's type.
// The fields it doesn't read go to an unused net, for Verilator's -Wall
class NestTop extends Module {
  static takesName = true
  constructor () {
    const inner = new Inner({ dataWidth: 16 })
    const outer = new Outer(inner)
    super({ name: 'NestTop' }, {
      ...clkRst(),
      in: { direction: 'input', type: outer.types.tagged_t },
      w: { direction: 'input', type: outer.types.word2_t },
      kind_q: { direction: 'output', type: inner.types.kind_e },
      dx: { direction: 'output', width: 4 },
      d: { direction: 'output', width: 16 }
    })
    this.addRegister({ d: 'in.frame.word.head.kind', q: 'kind_q', clk: 'clk', reset: 'rst_n', en: new Expr('in.frame.valid') })
    this.addAssign({ in: new Expr('in.frame.word.head.dest.x'), out: 'dx' }) // struct > struct > union > struct > struct
    this.addAssign({ in: new Expr('w.beat.data'), out: 'd' })
    this.addSignal('unused_fields', {})
    this.addAssign({ in: new Expr('^{in.frame.word.head.dest.y, in.frame.word.head.len, in.tag}'), out: 'unused_fields' })
  }
}

// Only Inner's types, reading four levels down
class InnerUse extends Module {
  static takesName = true
  constructor () {
    const inner = new Inner({ dataWidth: 16 })
    super({ name: 'InnerUse' }, {
      f: { direction: 'input', type: inner.types.frame_t },
      dx: { direction: 'output', width: 4 },
      k: { direction: 'output', type: inner.types.kind_e }
    })
    this.addAssign({ in: new Expr('f.word.head.dest.x'), out: 'dx' })
    this.addAssign({ in: new Expr('f.word.head.kind'), out: 'k' })
    this.addSignal('unused_fields', {})
    this.addAssign({ in: new Expr('^{f.valid, f.word.head.dest.y, f.word.head.len}'), out: 'unused_fields' })
  }
}

// An interface whose signal has another interface's type (spec §5.1)
class FrameBus extends Interface {
  static takesName = true
  constructor (inner: Inner, role?: 'source' | 'sink') {
    super('FrameBus', { name: `FrameBus_d${String(inner.params.dataWidth)}` }, role)
    this.signals = { frame: { type: inner.types.frame_t }, ready: {} }
    this.modports = { source: { frame: 'output', ready: 'input' }, sink: { frame: 'input', ready: 'output' } }
  }
}

// Reads a field of its interface port's typed signal, and gives the field's width to a builder
class FrameSink extends Module {
  static takesName = true
  constructor () {
    super({ name: 'FrameSink' }, { kind: { direction: 'output', width: 2 }, dx: { direction: 'output', width: 8 } })
    this.addInterface('in', new FrameBus(new Inner({ dataWidth: 16 }), 'sink'))
    this.addAssign({ in: new Expr("1'b1"), out: 'in.ready' })
    this.addAssign({ in: new Expr('in.frame.word.head.kind'), out: 'kind' })
    this.addMux({ in: ['in.frame.word.head.dest.x', 'in.frame.word.head.dest.y'], sel: 'in.frame.valid', out: 'dx' })
    this.addSignal('unused_fields', {})
    this.addAssign({ in: new Expr('^{in.frame.word.head.len}'), out: 'unused_fields' })
  }
}

// FrameSink inside a bundle of FrameBus, driven from a plain port of Inner's frame_t
class FrameTop extends Module {
  static takesName = true
  constructor () {
    const inner = new Inner({ dataWidth: 16 })
    super({ name: 'FrameTop' }, {
      f: { direction: 'input', type: inner.types.frame_t },
      kind: { direction: 'output', width: 2 },
      dx: { direction: 'output', width: 8 },
      ready: { direction: 'output' }
    })
    this.addInterface('bus', new FrameBus(inner))
    this.addAssign({ in: new Expr('f'), out: 'bus.frame' })
    this.addAssign({ in: new Expr('bus.ready'), out: 'ready' })
    this.addSubmodule('u_sink', new FrameSink(), { in: 'bus' })
  }
}

// Takes an enum on a plain port
class KindIsWrite extends Module {
  static takesName = true
  constructor () {
    super({ name: 'KindIsWrite' }, { kind: { direction: 'input', width: 2 }, is_write: { direction: 'output' } })
    this.addAssign({ in: new Expr("(kind == 2'd1)"), out: 'is_write' })
  }
}

// A typed word through an SFIFO, whose ports are plain, and its enum field into a plain input (#310)
class WordFifo extends Module {
  static takesName = true
  constructor () {
    const bus = new PacketBus({ dataWidth: 8 }) // only for its types: no instance
    super({ name: 'WordFifo' }, {
      ...clkRst(),
      push_en: { direction: 'input' },
      pop_en: { direction: 'input' },
      in_word: { direction: 'input', type: bus.types.word_t },
      out_word: { direction: 'output', type: bus.types.word_t },
      out_is_write: { direction: 'output' },
      empty: { direction: 'output' },
      full: { direction: 'output' }
    })
    this.addSubmodule('u_fifo', new SFIFO({ dataWidth: 12n, depth: 4n }), { push_data: 'in_word', pop_data: 'out_word' }, true, true)
    this.addSubmodule('u_kind', new KindIsWrite(), { kind: 'out_word.head.kind', is_write: 'out_is_write' })
    this.addSignal('unused_depth', {})
    this.addAssign({ in: new Expr('^curr_depth'), out: 'unused_depth' })
  }
}

// Every builder that names its own result, given a member select or an interface member (Test 9)
class MadeNames extends Module {
  static takesName = true
  constructor () {
    const bus = new PacketBus({ dataWidth: 8 })
    super({ name: 'MadeNames' }, { ...clkRst(), word: { direction: 'input', type: bus.types.word_t }, o: { direction: 'output', width: 8 } })
    this.addInterface('bus', bus)
    this.addAssign({ in: new Expr('word'), out: 'bus.word' })
    this.addAssign({ in: new Expr("1'b1"), out: 'bus.valid' })
    this.addAssign({ in: new Expr("1'b0"), out: 'bus.is_head' })
    const dest = this.addRegister({ d: 'word.head.dest', clk: 'clk', reset: 'rst_n' })
    const valid = this.addRegister({ d: 'bus.valid', clk: 'clk', reset: 'rst_n' })
    const sum = this.addAdder({ a: 'word.head.dest', b: 'bus.word.head.len' })
    this.addSubmodule('u_mask', new ByteMask(), { a: 'word.head.len', b: sum, o: 'o' }, true, false, true)
    this.addSignal('unused_regs', {})
    this.addAssign({ in: new Expr(`^{${dest.toString()}, ${valid.toString()}, bus.valid, bus.is_head, bus.word.head.kind, bus.word.head.dest, word.head.kind}`), out: 'unused_regs' })
  }
}
class ByteMask extends Module {
  static takesName = true
  constructor () {
    super({ name: 'ByteMask' }, { a: { direction: 'input', width: 8 }, b: { direction: 'input', width: 8 }, o: { direction: 'output', width: 8 } })
    this.addAssign({ in: new Expr('a & b'), out: 'o' })
  }
}

// ---- Write each example, and lint it (Test 7) ----------------------------------------------
const verilator = spawnSync('verilator', ['--version'], { encoding: 'utf8' }).status === 0
const examples: Array<{ dir: string, top: Module }> = [
  { dir: 'types', top: new PacketTop() },
  { dir: 'types', top: new PacketParse() },
  { dir: 'nesting', top: new NestTop() },
  { dir: 'nesting', top: new InnerUse() },
  { dir: 'interface_types', top: new FrameTop() },
  { dir: 'plain_ports', top: new WordFifo() },
  { dir: 'made_names', top: new MadeNames() }
]
const written: Record<string, string[]> = {}
for (const { dir, top } of examples) {
  const files = top.writeSystemVerilogFiles(`${OUT}/${dir}`)
  written[top.name] = files.map(f => basename(f))
  if (!verilator) continue
  const lint = (label: string, args: string[]): void => {
    const run = spawnSync('verilator', ['--lint-only', '-Wall', WAIVERS, '--top-module', top.name, ...args], { encoding: 'utf8' })
    check(label, run.status === 0, `${run.stdout}${run.stderr}`)
  }
  lint(`Test 7: ${dir}: ${top.name} lints with USE_INCLUDES, naming only its file`, ['+define+USE_INCLUDES', `+incdir+${OUT}/${dir}`, `${OUT}/${dir}/${top.name}.sv`])
  lint(`Test 7: ${dir}: ${top.name} lints with every file named, in the returned order`, files)
}
if (!verilator) console.log('SKIP: Verilator lints (verilator not found)')

const text = (dir: string, name: string): string => readFileSync(`${OUT}/${dir}/${name}.sv`, 'utf8')

// ---- Test 1: the types example ---------------------------------------------------------------
{
  const bus = squash(/interface PacketBus_d8_intf;([\s\S]*?)endinterface/.exec(text('types', 'PacketBus_d8'))?.[1] ?? '')
  check('Test 1: PacketBus_d8_intf declares word by its type\'s full name, with no range',
    bus.startsWith('PacketBus_d8::word_t word;logic is_head;logic valid;'), bus)
  samePorts('Test 1: PacketParse', text('types', 'PacketParse'), `${EXAMPLES}/types/PacketParse.sv`, 'PacketParse')
  samePorts('Test 1: PacketTop', text('types', 'PacketTop'), `${EXAMPLES}/types/PacketTop.sv`, 'PacketTop')
  const parse = squash(text('types', 'PacketParse'))
  check('Test 1: PacketParse\'s enum register resets to a member\'s name, beside dest_q, as the hand-written file does',
    parse.includes("kind_q<=PacketBus_d8::READ;dest_q<='0;") && parse.includes('kind_q<=word.head.kind;dest_q<=word.head.dest;'), parse)
  check('Test 1: PacketGen has the interface port and a local signal of the type',
    squash(text('types', 'PacketGen')).includes('PacketBus_d8_intf.source out') && squash(text('types', 'PacketGen')).includes('PacketBus_d8::word_t word;'))
  const top = squash(text('types', 'PacketTop'))
  check('Test 1: PacketTop holds a bundle and binds its typed signal to PacketParse\'s plain port',
    top.includes('PacketBus_d8_intf bus();') && top.includes('.word(bus.word)') && top.includes('.out(bus)'), top)
  check('Test 1: the returned order puts the package first', written.PacketTop.join(' ') === 'PacketBus_d8.sv PacketGen.sv PacketParse.sv PacketTop.sv', written.PacketTop.join(' '))
}

// ---- Test 2: the nesting example -------------------------------------------------------------
{
  const nest = text('nesting', 'NestTop')
  samePorts('Test 2: NestTop', nest, `${EXAMPLES}/nesting/NestTop.sv`, 'NestTop')
  samePorts('Test 2: InnerUse', text('nesting', 'InnerUse'), `${EXAMPLES}/nesting/InnerUse.sv`, 'InnerUse')
  check('Test 2: NestTop includes the packages of its ports\' types, as the hand-written file does',
    /`ifdef USE_INCLUDES\s*`include "Outer_d16.sv"\s*`include "Inner_d16.sv"\s*`endif/.test(nest), nest)
  check('Test 2: InnerUse includes Inner_d16.sv, with no usePackage()', /`ifdef USE_INCLUDES\s*`include "Inner_d16.sv"\s*`endif/.test(text('nesting', 'InnerUse')))
  check('Test 2: the returned order is the compile order', written.NestTop.join(' ') === 'Inner_d16.sv Outer_d16.sv NestTop.sv', written.NestTop.join(' '))
  check('Test 2: NestTop names Inner_d16::RD, whose type its port has, and the scan passes it', nest.includes('Inner_d16::RD'))
}

// ---- Test 3: an interface typed with another interface's types -------------------------------
{
  const sv = text('interface_types', 'FrameBus_d16')
  check('Test 3: FrameBus_d16_intf declares frame with Inner_d16\'s type', squash(sv).includes('interface FrameBus_d16_intf;Inner_d16::frame_t frame;'), sv)
  check('Test 3: FrameBus_d16.sv includes Inner_d16.sv', /`ifdef USE_INCLUDES\s*`include "Inner_d16.sv"\s*`endif/.test(sv))
  check('Test 3: FrameBus_d16, with no constants or types of its own, writes no package', !/\bpackage\b/.test(sv), sv)
  check('Test 3: the returned order puts Inner_d16.sv first', written.FrameTop.join(' ') === 'Inner_d16.sv FrameBus_d16.sv FrameSink.sv FrameTop.sv', written.FrameTop.join(' '))
  check('Test 3: FrameTop assigns a plain port of the type to the typed member', squash(text('interface_types', 'FrameTop')).includes('assign bus.frame=f;'))
  const frameBus = new FrameBus(new Inner({ dataWidth: 16 }))
  check('Test 3: packageDependencies() names the package of a signal\'s type', frameBus.packageDependencies().map(i => i.interfaceName()).join() === 'Inner_d16')
}

// ---- Test 4: widths --------------------------------------------------------------------------
{
  const parse = new PacketParse().ports().plain
  const width = (name: string): number | undefined => parse.find(p => p.name === name)?.width
  check('Test 4: ports() gives a typed port its type\'s width', width('word') === 12 && width('kind_q') === 2, JSON.stringify(parse))
  const gen = new PacketGen().ports().interfaces[0].signals
  check('Test 4: ports() gives a typed interface signal its type\'s width', gen.find(s => s.name === 'word')?.width === 12, JSON.stringify(gen))

  // signalWidth() takes a path of instance names, then a signal or port: no member select
  const widths = (m: Module, paths: string[]): string => paths.map(p => `${p}:${m.signalWidth(p)}`).join(' ')
  const own = widths(new PacketGen(), ['word', 'n'])
  check('Test 4: signalWidth() gives a typed signal its type\'s width', own === 'word:12 n:8', own)
  const portWidths = widths(new PacketParse(), ['word', 'kind_q', 'dest_q'])
  check('Test 4: signalWidth() gives a typed port its type\'s width', portWidths === 'word:12 kind_q:2 dest_q:4', portWidths)
  const sub = widths(new PacketTop(), ['u_gen.word', 'u_parse.kind_q', 'u_parse.dest_q'])
  check('Test 4: signalWidth() gives a typed signal in a submodule its type\'s width', sub === 'u_gen.word:12 u_parse.kind_q:2 u_parse.dest_q:4', sub)

  const probe = (): Module => {
    const m = new Module({ name: 'WidthProbe' }, {
      word: { direction: 'input', type: new PacketBus().types.word_t },
      sel: { direction: 'input' },
      o8: { direction: 'output', width: 8 },
      o2: { direction: 'output', width: 2 }
    })
    m.addInterface('bus', new PacketBus())
    return m
  }
  const m = probe()
  m.addMux({ in: ['word.head.dest', 'word.beat.data'], sel: 'sel', out: 'o8' })
  const sv = squash(emittedFiles(m).get('WidthProbe.sv') ?? '')
  check('Test 4: a builder takes a member select\'s width: word.head.dest, 4 bits, is widened to 8, and word.beat.data, 8 bits, isn\'t',
    sv.includes("o8=8'(word.head.dest);") && sv.includes('o8=word.beat.data;'), sv)
  throws('Test 4: a member select through a port wider than the output throws, with its width', () => probe().addMux({ in: ['word.head.dest', 'word.head.len'], sel: 'sel', out: 'o2' }),
    /addMux: input word\.head\.dest is 4 bits, wider than o2 \(2 bits\)/)
  throws('Test 4: a member select through an interface member, to an enum field, has the enum\'s width', () => probe().addMux({ in: ['bus.word.head.kind', 'bus.word.beat'], sel: 'sel', out: 'o2' }),
    /addMux: input bus\.word\.beat is 12 bits, wider than o2 \(2 bits\)/)
  const local = probe()
  local.addSignal('w', { type: new PacketBus().types.word_t })
  throws('Test 4: a member select through a module signal has the field\'s width', () => local.addMux({ in: ['w.head.kind', 'w.head.len'], sel: 'sel', out: 'o2' }),
    /addMux: input w\.head\.len is 6 bits, wider than o2 \(2 bits\)/)
  check('Test 4: five levels down, through another package\'s types, FrameSink\'s mux takes 4 bits and widens them',
    squash(text('interface_types', 'FrameSink')).includes("dx=8'(in.frame.word.head.dest.x);"))
  throws('Test 4: a name that isn\'t a field throws, with the type\'s reason', () => probe().addRegister({ d: 'word.head.size', q: 'o2', clk: 'sel' }),
    /word\.head\.size signal not found in addRegister\(\): head_t: it has no field size/)
  throws('Test 4: a field of a plain field throws', () => probe().addRegister({ d: 'word.head.dest.x', q: 'o2', clk: 'sel' }),
    /head_t: field dest is plain, so it has no field x/)
  throws('Test 4: an addMux() input that names no field throws, with the type\'s reason', () => probe().addMux({ in: ['word.head.dst', 'word.head.dest'], sel: 'sel', out: 'o8' }),
    /^word\.head\.dst signal not found in addMux\(\): head_t: it has no field dst$/)
  throws('Test 4: so does one through an interface member', () => probe().addMux({ in: ['word.head.dest', 'bus.word.head.dst'], sel: 'sel', out: 'o8' }),
    /^bus\.word\.head\.dst signal not found in addMux\(\): head_t: it has no field dst$/)
  check('Test 4: a string input that is an expression over fields is still written as given', thrown(() => {
    const x = probe()
    x.addMux({ in: ['word.head.dest & bus.word.head.dest', 'word.head.dest'], sel: 'sel', out: 'o8' })
  }) === '')
  throws('Test 4: a typed select that is too narrow throws, with its width', () => {
    const x = probe()
    x.addSignal('k', { type: new PacketBus().types.kind_e })
    x.addMux({ in: ['sel', 'sel', 'sel', 'sel', 'sel'], sel: 'k', out: 'o8' })
  }, /^k signal does not have enough bits as Mux select, select signal width: 2 is less than select width 3$/)
  throws('Test 4: a select through a plain signal is not found, as today', () => probe().addRegister({ d: 'sel.x', q: 'o2', clk: 'sel' }),
    /^sel\.x signal not found in addRegister\(\)$/)
}

// ---- Test 5: bindings ------------------------------------------------------------------------
{
  // A child with a port of `type`, and a parent that binds `binding`, declared by `declare`
  const bind = (port: IOSignals[string], declare: (parent: Module) => void, binding: string): string => thrown(() => {
    const child = new Module({ name: 'TypedChild' }, { p: port })
    const parent = new Module({ name: 'TypedParent' })
    declare(parent)
    parent.addSubmodule('u', child, { p: binding })
  })
  const bus = new PacketBus()
  const word = { direction: 'input' as const, type: bus.types.word_t }
  check('Test 5: a word_t of another PacketBus object of the same parameters binds: types compare by name',
    bind(word, p => p.addSignal('s', { type: new PacketBus().types.word_t }), 's') === '')
  check('Test 5: a member select of the port\'s type binds', bind({ direction: 'input', type: bus.types.head_t }, p => p.addSignal('s', { type: bus.types.word_t }), 's.head') === '')
  check('Test 5: a plain field binds a plain port of its width', bind({ direction: 'input', width: 4 }, p => p.addSignal('s', { type: bus.types.word_t }), 's.head.dest') === '')
  throws('Test 5: two different types throw', () => { const m = bind(word, p => p.addSignal('s', { type: bus.types.head_t }), 's'); if (m !== '') throw Error(m) },
    /p type mismatch on TypedChild: the port is of type PacketBus_d8::word_t, and s, bound to it, is of type PacketBus_d8::head_t/)
  throws('Test 5: one type name in two packages throws', () => { const m = bind(word, p => p.addSignal('s', { type: new PacketBus({ dataWidth: 16 }).types.word_t }), 's'); if (m !== '') throw Error(m) },
    /the port is of type PacketBus_d8::word_t, and s, bound to it, is of type PacketBus_d16::word_t/)
  throws('Test 5: a plain signal of the width doesn\'t bind a typed port', () => { const m = bind(word, p => p.addSignal('s', { width: 12 }), 's'); if (m !== '') throw Error(m) },
    /the port is of type PacketBus_d8::word_t, and s, bound to it, is a plain 12-bit signal/)
  // A plain port, and a parent signal `s` of one of the bus's types
  const plain = (port: IOSignals[string], type: 'word_t' | 'kind_e'): string => bind(port, p => p.addSignal('s', { type: bus.types[type] }), 's')
  check('Test 5: a typed signal binds a plain input of its width', plain({ direction: 'input', width: 12 }, 'word_t') === '', plain({ direction: 'input', width: 12 }, 'word_t'))
  check('Test 5: a plain output of its width drives a union signal', plain({ direction: 'output', width: 12 }, 'word_t') === '', plain({ direction: 'output', width: 12 }, 'word_t'))
  check('Test 5: an enum signal binds a plain input of its width', plain({ direction: 'input', width: 2 }, 'kind_e') === '', plain({ direction: 'input', width: 2 }, 'kind_e'))
  check('Test 5: a plain output doesn\'t drive an enum signal', /^p type mismatch on TypedChild: the port is a plain 2-bit signal, and s, bound to it, is of type PacketBus_d8::kind_e, an enum, which a plain port can't drive: bind a plain signal, and cast it to the type with addAssign\(\)$/
    .test(plain({ direction: 'output', width: 2 }, 'kind_e')), plain({ direction: 'output', width: 2 }, 'kind_e'))
  check('Test 5: a typed signal doesn\'t bind a plain port of another width', /^p type mismatch on TypedChild: the port is a plain 16-bit signal, and s, bound to it, is of type PacketBus_d8::word_t, 12 bits wide: a plain port takes a typed signal only of its own width$/
    .test(plain({ direction: 'input', width: 16 }, 'word_t')), plain({ direction: 'input', width: 16 }, 'word_t'))
  check('Test 5: a typed signal doesn\'t bind a signed plain port', /the port is a plain signed 12-bit signal, .* only if the port is unsigned$/
    .test(plain({ direction: 'input', width: 12, isSigned: true }, 'word_t')), plain({ direction: 'input', width: 12, isSigned: true }, 'word_t'))
  const constant = (direction: 'input' | 'output'): string => bind({ direction, width: 12 }, p => p.addConstSignal('s', 0n, false, bus.types.word_t), 's')
  check('Test 5: a typed constant binds a plain input', constant('input') === '', constant('input'))
  check('Test 5: a plain output doesn\'t drive a typed constant', constant('output') === 'illegal binding p(s)', constant('output'))
  throws('Test 5: autoWidthExtension doesn\'t extend a typed signal', () => {
    const parent = new Module({ name: 'ExtendParent' })
    parent.addSignal('s', { type: bus.types.word_t })
    parent.addSubmodule('u', new Module({ name: 'WideChild' }, { p: { direction: 'input', width: 16 } }), { p: 's' }, true, false, true)
  }, /12 bits wide: a plain port takes a typed signal only of its own width$/)
  const fifo = squash(text('plain_ports', 'WordFifo'))
  check('Test 5: WordFifo binds a union straight to an SFIFO\'s plain ports, and its enum field to a plain input',
    fifo.includes('.push_data(in_word)') && fifo.includes('.pop_data(out_word)') && fifo.includes('.kind(out_word.head.kind)'), fifo)
  throws('Test 5: a typed interface member doesn\'t bind a port of another type', () => {
    const m = bind({ direction: 'input', type: bus.types.head_t }, p => p.addInterface('bus', new PacketBus()), 'bus.word')
    if (m !== '') throw Error(m)
  }, /the port is of type PacketBus_d8::head_t, and bus\.word, bound to it, is of type PacketBus_d8::word_t/)

  const parent = new Module({ name: 'MissingParent' })
  parent.addSubmodule('u_parse', new PacketParse(), {}, true, true)
  const sv = squash(emittedFiles(parent).get('MissingParent.sv') ?? '')
  check('Test 5: createMissing declares a typed port\'s signal with its type', sv.includes('PacketBus_d8::word_t word;') && sv.includes('PacketBus_d8::kind_e kind_q;'), sv)
}

// ---- Test 6: the declaration errors ----------------------------------------------------------
{
  const bus = new PacketBus()
  const withPort = (port: IOSignals[string]): Module => new Module({ name: 'BadPort' }, { p: port })
  throws('Test 6: a typed port with a width throws', () => emittedFiles(withPort({ direction: 'input', type: bus.types.word_t, width: 12 })),
    /BadPort\.p: it has type PacketBus_d8::word_t, which sets its width and sign, so it takes no width or isSigned/)
  throws('Test 6: a typed signal that is signed throws', () => {
    const m = new Module({ name: 'BadSignal' })
    m.addSignal('s', { type: bus.types.word_t, isSigned: true })
    return emittedFiles(m)
  }, /BadSignal\.s: it has type PacketBus_d8::word_t, which sets its width and sign/)
  throws('Test 6: a type of no interface or module throws', () => emittedFiles(withPort({ direction: 'input', type: new Enum('free_e', 1, { A: 0, B: 1 }) })),
    /BadPort: port p has type free_e, which belongs to no interface or module: add it with an interface's addType\(\)/)
}

// ---- Test 9: the names builders make -----------------------------------------------------------
{
  const sv = squash(text('made_names', 'MadeNames'))
  check('Test 9: addRegister() without a q names the register of a member select word_head_dest_q, and of an interface member bus_valid_q',
    sv.includes('logic[3:0]word_head_dest_q;') && sv.includes('word_head_dest_q<=word.head.dest;') && sv.includes('bus_valid_q<=bus.valid;'), sv)
  check('Test 9: addAdder() without a result names its sum of two member selects', sv.includes('assign sum_word_head_destxbus_word_head_len=word.head.dest+bus.word.head.len;'), sv)
  check('Test 9: autoWidthExtension names the extension of a member select', sv.includes("assign ext_w2u_word_head_len={2'd0,word.head.len};") && sv.includes('.a(ext_w2u_word_head_len)'), sv)

  // `bus.valid` and a signal `bus_valid` give one name, which the two must not share
  const both = (): Module => {
    const m = new Module({ name: 'BothNames' }, { ...clkRst(), bus_valid: { direction: 'input' } })
    m.addInterface('bus', new PacketBus())
    return m
  }
  throws('Test 9: addRegister() throws for a name it made for another signal', () => {
    const m = both()
    for (const d of ['bus.valid', 'bus_valid']) m.addRegister({ d, clk: 'clk', reset: 'rst_n' })
  }, /^bus_valid_q signal already exists$/)
  throws('Test 9: addAdder() throws for a name it made for other signals', () => {
    const m = both()
    for (const a of ['bus.valid', 'bus_valid']) m.addAdder({ a, b: 1n })
  }, /^addAdder\(\): the sum of bus_valid and 1 would be named sum_bus_validx2d1, the name of the sum of bus\.valid and 1\. Give one of the two a result$/)
  throws('Test 9: autoWidthExtension throws for a name it made for another signal', () => {
    const m = both()
    for (const p of ['bus.valid', 'bus_valid']) m.addSubmodule(`u_${p.replace('.', '')}`, new Module({ name: 'Wide' }, { p: { direction: 'input', width: 4 } }), { p }, true, false, true)
  }, /^addSubmodule\(\): the extension of bus_valid to 4 bits would be named ext_w3u_bus_valid, the name of the extension of bus\.valid to 4 bits\. Rename one of the two signals$/)
  const twice = both()
  check('Test 9: two bindings of one interface member share its extension', thrown(() => {
    for (const u of ['u0', 'u1']) twice.addSubmodule(u, new Module({ name: 'Wide' }, { p: { direction: 'input', width: 4 } }), { p: 'bus.valid' }, true, false, true)
  }) === '' && twice.signalWidth('ext_w3u_bus_valid') === 4)
}

// ---- Test 8: the types example's simulation --------------------------------------------------
if (verilator) {
  const obj = mkdtempSync(join(tmpdir(), 'typedSignals-'))
  try {
    const files = written.PacketTop.map(f => `${OUT}/types/${f}`)
    const build = spawnSync('verilator', ['--binary', '--timing', '-Wall', WAIVERS, '-Mdir', obj, '--top-module', 'tb_types',
      ...files, `${EXAMPLES}/types/tb_types.sv`], { encoding: 'utf8' })
    check('Test 8: tb_types builds with TSSV\'s PacketTop', build.status === 0, `${build.stdout}${build.stderr}`.slice(-2000))
    if (build.status === 0) {
      const run = spawnSync(join(obj, 'Vtb_types'), [], { encoding: 'utf8' })
      check('Test 8: tb_types passes: kind=WRITE dest=1 data=7', run.status === 0 && /^PASS$/m.test(run.stdout) && !run.stdout.includes('FAIL'), `${run.stdout}${run.stderr}`)
    }
  } finally {
    rmSync(obj, { recursive: true, force: true })
  }
} else {
  console.log('SKIP: Test 8: the simulation (verilator not found)')
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
