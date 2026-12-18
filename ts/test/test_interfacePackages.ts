/**
 * Self-checking test for the constants and types in an interface's package (#262,
 * types-and-blasted-ports spec §4.3, §4.4, §4.5 and §5.2). An interface's package holds its
 * parameters as constants, by the rules of a module's localparams, then its types: enums, packed
 * structs and packed unions, each after the types it uses. A type may use another interface's
 * type, named in full; that interface's file comes first and is included. A module's own text
 * names a package through usePackage(), whose ref() writes the full name.
 *
 * Test 1: the type descriptions: widths, the name rules, a union's padding and its report, each
 *         field's bit range, and pack and unpack
 * Test 2: the types example's package, PacketBus_d8, matches the spec's hand-written one, and a
 *         module reads its union through usePackage() text
 * Test 3: the nesting example's packages, Inner_d16 and Outer_d16, match the hand-written ones;
 *         Outer_d16.sv includes Inner_d16.sv, which comes first in the returned order, and a
 *         module reads five levels down
 * Test 4: the constants example: Consts_d8's numbers, boolean, 64-bit value and enum; a string and
 *         an array that `static localparams` adds; and a module's own localparams
 * Test 5: usePackage() and ref(): the full name of a constant, a type and an enum member, the
 *         include, the error for a name the package doesn't hold, and the error for an interface
 *         with no constants and no types, which writes no package (#290)
 * Test 6: the emission scan: a module that names a package it doesn't declare throws, and so does
 *         one that names the package of an interface that writes none (#290), even through an
 *         instance; a comment, a string, an interface instance's package and a package the run
 *         doesn't write pass
 * Test 7: a cycle between packages throws; a constant named as a type, an enum member or an SV
 *         keyword throws; addType()'s checks and order, and the read-only `types`
 * Test 8: createMissing's copy of an interface port keeps its types, and writes them
 * Test 9: a subclass adds a type that uses one its base class added: its package and ref() hold
 *         both (item 25 of #297)
 * Test 10: Verilator lints each example's top under -Wall, with USE_INCLUDES naming only its file
 *         and with every file named in the returned order
 */
import { Interface, Module, Expr, TSSV_ROOT, type IOSignals, type LocalparamRequest, type NamedParameters } from 'tssv/lib/core/TSSV'
import { Enum, PackedStruct, PackedUnion, type SVType } from 'tssv/lib/core/Types'
import { emittedFiles } from 'tssv/test/models/emitted'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { basename, join } from 'path'
import { spawnSync } from 'child_process'

const OUT = 'sv-examples/test_interfacePackages'
const EXAMPLES = `${TSSV_ROOT}/doc/ideas/types-and-blasted-ports/examples`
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

// Package `name` in `sv` as its statements, without comments, each with its spaces collapsed and
// none beside punctuation: the localparams, sorted, and the rest, in order
function packageStatements (sv: string, name: string): { constants: string[], rest: string[] } {
  const text = new RegExp(`package\\s+${name}\\s*;([\\s\\S]*?)endpackage`).exec(sv)?.[1] ?? ''
  const code = text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, '')
    .replace(/\s+/g, ' ').replace(/ (?=[^\w$])|(?<=[^\w$]) /g, '').trim()
  const statements = code.split(';').map(s => s.trim()).filter(s => s !== '')
  return {
    constants: statements.filter(s => s.startsWith('localparam')).sort(),
    rest: statements.filter(s => !s.startsWith('localparam'))
  }
}

// Whether package `name` in `ours` declares what the hand-written file `theirs` does
function samePackage (label: string, ours: string, theirs: string, name: string): void {
  const a = packageStatements(ours, name)
  const b = packageStatements(readFileSync(theirs, 'utf8'), name)
  const expected = [...b.constants].sort()
  check(`${label}: its constants match the hand-written file's`, JSON.stringify(a.constants) === JSON.stringify(expected),
    `TSSV: ${a.constants.join('; ')}\n  hand-written: ${expected.join('; ')}`)
  check(`${label}: its types match the hand-written file's, in order`, JSON.stringify(a.rest) === JSON.stringify(b.rest),
    `TSSV: ${a.rest.join('; ')}\n  hand-written: ${b.rest.join('; ')}`)
}

// ---- The designs --------------------------------------------------------------------------
// The types example's interface (spec §4.1 and §5.2). Its SV interface, whose `word` signal has
// the type word_t, needs typed signals (#263), so this one declares only the package's types
interface PacketBusParameters { dataWidth?: number }
class PacketBus extends Interface {
  static takesName = true
  constructor (params: PacketBusParameters = {}) {
    const dataWidth = params.dataWidth ?? 8
    super('PacketBus', { name: `PacketBus_d${dataWidth}`, dataWidth })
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
  }
}

// Reads a word_t from a plain port through usePackage() text: a signal of the type, a cast, the
// union's two views, and an enum member
class PacketUse extends Module {
  static takesName = true
  constructor () {
    const bus = new PacketBus({ dataWidth: 8 })
    super({ name: 'PacketUse' }, {
      word: { direction: 'input', width: bus.types.word_t.width },
      kind: { direction: 'output', width: bus.types.kind_e.width },
      dest: { direction: 'output', width: 4 },
      len: { direction: 'output', width: 6 },
      data: { direction: 'output', width: 8 },
      is_read: { direction: 'output' }
    })
    const p = this.usePackage(bus)
    this.addBody(`
  ${p.ref('word_t')} w;
  assign w       = ${p.ref('word_t')}'(word);
  assign kind    = w.head.kind;
  assign dest    = w.head.dest;
  assign len     = w.head.len;
  assign data    = w.beat.data;
  assign is_read = (w.head.kind == ${p.ref('READ')});`)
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

// Reads a tagged_t five levels down, and a word2_t, through usePackage() text
class NestUse extends Module {
  static takesName = true
  constructor (declareInner = true) {
    const inner = new Inner({ dataWidth: 16 })
    const outer = new Outer(inner)
    super({ name: declareInner ? 'NestUse' : 'NestOuterOnly' }, {
      tin: { direction: 'input', width: outer.types.tagged_t.width },
      w: { direction: 'input', width: outer.types.word2_t.width },
      valid: { direction: 'output' },
      kind: { direction: 'output', width: 2 },
      dx: { direction: 'output', width: 4 },
      dy: { direction: 'output', width: 4 },
      len: { direction: 'output', width: 6 },
      tag: { direction: 'output', width: 2 },
      d: { direction: 'output', width: 16 },
      ...(declareInner ? { is_write: { direction: 'output' } } : {})
    })
    const po = this.usePackage(outer)
    this.addBody(`
  ${po.ref('tagged_t')} t;
  ${po.ref('word2_t')} w2;
  assign t     = tin;
  assign w2    = w;
  assign valid = t.frame.valid;
  assign kind  = t.frame.word.head.kind;
  assign dx    = t.frame.word.head.dest.x;   // struct > struct > union > struct > struct
  assign dy    = t.frame.word.head.dest.y;
  assign len   = t.frame.word.head.len;
  assign tag   = t.tag;
  assign d     = w2.beat.data;`)
    if (declareInner) {
      const pi = this.usePackage(inner)
      this.addBody(`  assign is_write = (t.frame.word.head.kind == ${pi.ref('WR')});`)
    }
  }
}

// The constants example (spec §4.3): two numbers, a boolean and a 64-bit value, beside an enum
class Consts extends Interface {
  static takesName = true
  constructor () {
    super('Consts', { name: 'Consts_d8', dataWidth: 8, depth: 16, bypass: true, seed: 0x0123456789abcdefn })
    this.addType(new Enum('mode_e', 2, { IDLE: 0, READ: 1, WRITE: 2 }))
  }
}

// Names the constants and an enum member in its text, and has a port of the package's enum type
class ConstsUse extends Module {
  static takesName = true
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
    this.addSignal('masked', { width: 8 })
    this.addBody(`
  assign masked = ${p.ref('bypass')} ? d : '0;
  assign q      = masked;
  assign hit    = (mode == ${p.ref('WRITE')}) && (${p.ref('depth')} > 2);
  assign s      = ${p.ref('seed')};`)
  }
}

// A string constant, which only a class's request writes, used in a generate if
class ConstsStr extends Interface {
  static takesName = true
  static localparams: LocalparamRequest = { add: ['mode'] }
  constructor () { super('ConstsStr', { name: 'ConstsStr', mode: 'fast' }) }
}

class ConstsStrUse extends Module {
  static takesName = true
  constructor () {
    super({ name: 'ConstsStrUse' }, { a: { direction: 'input' }, y: { direction: 'output' } })
    const p = this.usePackage(new ConstsStr())
    this.addBody(`
  if (${p.ref('mode')} == "fast") begin : g_fast
    assign y = a;
  end else begin : g_other
    assign y = 1'b0;
  end`)
  }
}

// An array constant, which only a class's request writes, indexed
class ConstsArr extends Interface {
  static takesName = true
  static localparams: LocalparamRequest = { add: ['depths'] }
  constructor () { super('ConstsArr', { name: 'ConstsArr', depths: [4, 8, 16] }) }
}

class ConstsArrUse extends Module {
  static takesName = true
  constructor () {
    super({ name: 'ConstsArrUse' }, { y: { direction: 'output', width: 5 } })
    const p = this.usePackage(new ConstsArr())
    this.addBody(`  assign y = 5'(${p.ref('depths')}[1]);`)
  }
}

// A module's own localparams (#261), named in its own text
interface ModConstsParameters extends NamedParameters {
  dataWidth: number
  depth: number
  bypass: boolean
  macroConfig: string
}
class ModConsts extends Module<ModConstsParameters> {
  static takesName = true
  constructor (params: ModConstsParameters) {
    super(params, { ...clkRst(), push: { direction: 'input' }, full: { direction: 'output' } })
    this.addSignal('count', { width: 5 })
    this.addSignal('count_nxt', { width: 5 })
    this.addSignal('grow', {})
    this.addBody(`
  assign full = (count == 5'(depth));
  assign grow = push && !full;`)
    this.addAssign({ in: new Expr("count + 5'd1"), out: 'count_nxt' })
    this.addRegister({ d: 'count_nxt', q: 'count', clk: 'clk', reset: 'rst_n', en: 'grow' })
  }
}

// ---- Test 1: the type descriptions -------------------------------------------------------
{
  const bus = new PacketBus()
  const { kind_e: kind, head_t: head, beat_t: beat, word_t: word } = bus.types as Record<string, SVType>
  check('Test 1: kind_e is 2 bits, head_t 12, and word_t 12', kind.width === 2 && head.width === 12 && word.width === 12)
  check('Test 1: the union padded beat_t from 8 to 12 bits with a pad field at its top',
    beat.width === 12 && (beat as PackedStruct).fields[0].name === 'pad' && (beat as PackedStruct).padBits === 4)
  check('Test 1: the union reports the padding', (word as PackedUnion).padding.length === 1 &&
    (word as PackedUnion).padding[0].includes('beat_t padded from 8 to 12 bits'), JSON.stringify((word as PackedUnion).padding))
  check('Test 1: a type names its package', word.qualifiedName() === 'PacketBus_d8::word_t')
  const ranges = ['head', 'head.kind', 'head.dest', 'head.len', 'beat.pad', 'beat.data'].map(p => `${p}=[${word.range(p).msb}:${word.range(p).lsb}]`)
  check('Test 1: each field\'s bit range, the first field the most significant',
    ranges.join(' ') === 'head=[11:0] head.kind=[11:10] head.dest=[9:6] head.len=[5:0] beat.pad=[11:8] beat.data=[7:0]', ranges.join(' '))

  const bits = word.pack({ head: { kind: 'WRITE', dest: 5, len: 9 } })
  check('Test 1: pack() places each field, and takes an enum member by name', bits === (1n << 10n) + (5n << 6n) + 9n, String(bits))
  const back = word.unpack(bits) as Record<string, Record<string, unknown>>
  check('Test 1: unpack() gives each member\'s view of the bits, an enum by its member\'s name',
    back.head.kind === 'WRITE' && back.head.dest === 5n && back.head.len === 9n && back.beat.pad === 5n && back.beat.data === 0x49n,
    JSON.stringify(back, (_k, v: unknown) => typeof v === 'bigint' ? v.toString() : v))
  check('Test 1: an enum unpacks a value no member has as the value', kind.unpack(3n) === 3n)
  const signed = new PackedStruct('s_t', [{ name: 'a', width: 4, isSigned: true }, { name: 'b', width: 4 }])
  check('Test 1: a signed field packs and unpacks as two\'s complement',
    signed.pack({ a: -1, b: 2 }) === 0xf2n && (signed.unpack(0xf2n) as Record<string, bigint>).a === -1n)
  throws('Test 1: pack() refuses a field the struct doesn\'t have', () => head.pack({ size: 1 }), /head_t: it has no field size/)
  throws('Test 1: pack() refuses a value that doesn\'t fit', () => head.pack({ dest: 16 }), /head_t\.dest: 16 doesn't fit 4 bits/)
  throws('Test 1: pack() refuses a member name the enum doesn\'t have', () => kind.pack('WAIT'), /kind_e: it has no member WAIT/)
  throws('Test 1: pack() of a union names one member', () => word.pack({ head: 0, beat: 0 }), /names one member, not 2/)
  throws('Test 1: range() refuses a field that isn\'t there', () => word.range('head.dest.x'), /head_t: field dest is plain, so it has no field x/)

  throws('Test 1: a struct\'s name ends in _t', () => new PackedStruct('head', [{ name: 'a' }]), /struct head: a struct type's name ends in _t/)
  throws('Test 1: a union\'s name ends in _t', () => new PackedUnion('u_e', [{ name: 'a' }]), /union u_e: a union type's name ends in _t/)
  throws('Test 1: an enum\'s name ends in _e', () => new Enum('kind_t', 2, { A: 0 }), /enum kind_t: an enum type's name ends in _e/)
  throws('Test 1: a field may not be an SV keyword', () => new PackedStruct('k_t', [{ name: 'type', width: 2 }]), /field type is an SV keyword/)
  throws('Test 1: a field may not be declared twice', () => new PackedStruct('k_t', [{ name: 'a' }, { name: 'a' }]), /field a is declared twice/)
  throws('Test 1: a field has a type or a width, not both', () => new PackedStruct('k_t', [{ name: 'a', type: kind, width: 2 }]), /has a type, so it takes no width/)
  throws('Test 1: two enum members may not share a value', () => new Enum('k_e', 2, { A: 1, B: 1 }), /members A and B share the value 1/)
  throws('Test 1: an enum member\'s value must fit', () => new Enum('k_e', 2, { A: 4 }), /member A: 4 doesn't fit 2 bits/)
  throws('Test 1: a union can\'t pad a narrower enum', () => new PackedUnion('u_t', [{ name: 'k', type: kind }, { name: 'w', width: 4 }]),
    /member k of type kind_e is 2 bits, not 4, and only a struct can be padded/)
  throws('Test 1: a union can\'t pad a struct that belongs to another package', () => new PackedUnion('u_t', [{ name: 'h', type: head }, { name: 'w', width: 16 }]),
    /struct head_t: union u_t would pad it, but it already belongs to PacketBus_d8/)
  const plain = new PackedUnion('p_t', [{ name: 'a', width: 3 }, { name: 'b', width: 8 }])
  check('Test 1: a union widens a narrower plain member, and reports it',
    plain.width === 8 && plain.members[0].width === 8 && plain.padding[0] === 'a: widened from 3 to 8 bits', JSON.stringify(plain.padding))
}

// ---- Test 2-4 and 10: write each example, and lint it --------------------------------------
const verilator = spawnSync('verilator', ['--version'], { encoding: 'utf8' }).status === 0
const examples: Array<{ dir: string, top: Module }> = [
  { dir: 'types', top: new PacketUse() },
  { dir: 'nesting', top: new NestUse() },
  { dir: 'nesting_outer_only', top: new NestUse(false) },
  { dir: 'constants', top: new ConstsUse() },
  { dir: 'constants', top: new ConstsStrUse() },
  { dir: 'constants', top: new ConstsArrUse() },
  { dir: 'constants', top: new ModConsts({ name: 'ModConsts', dataWidth: 32, depth: 16, bypass: false, macroConfig: 'sram_1rw' }) }
]
const written: Record<string, string[]> = {}
for (const { dir, top } of examples) {
  const files = top.writeSystemVerilogFiles(`${OUT}/${dir}`)
  written[top.name] = files.map(f => basename(f))
  if (!verilator) continue
  const lint = (label: string, args: string[]): void => {
    const run = spawnSync('verilator', ['--lint-only', '-Wall', `${TSSV_ROOT}/doc/rtl-style/sv-style/common_waivers.vlt`,
      '--top-module', top.name, ...args], { encoding: 'utf8' })
    check(label, run.status === 0, `${run.stdout}${run.stderr}`)
  }
  lint(`Test 10: ${dir}: ${top.name} lints with USE_INCLUDES, naming only its file`, ['+define+USE_INCLUDES', `+incdir+${OUT}/${dir}`, `${OUT}/${dir}/${top.name}.sv`])
  lint(`Test 10: ${dir}: ${top.name} lints with every file named, in the returned order`, files)
}
if (!verilator) console.log('SKIP: Verilator lints (verilator not found)')

const text = (dir: string, name: string): string => readFileSync(`${OUT}/${dir}/${name}.sv`, 'utf8')

// ---- Test 2: the types example's package -----------------------------------------------------
{
  const sv = text('types', 'PacketBus_d8')
  samePackage('Test 2: PacketBus_d8', sv, `${EXAMPLES}/types/PacketBus_d8.sv`, 'PacketBus_d8')
  check('Test 2: the constants come first, in their waiver, then the types',
    /package PacketBus_d8;\s*\/\* verilator lint_off UNUSEDPARAM \*\/[^\n]*\(LINT-3\)\s*localparam longint dataWidth = 8;\s*\/\* verilator lint_on UNUSEDPARAM \*\/\s*typedef enum/.test(sv), sv)
  check('Test 2: the pad field says who padded it', /logic \[3:0\] pad;\s*\/\/ padding by TSSV, for word_t/.test(sv))
  check('Test 2: an interface with no signals writes no SV interface', !sv.includes('interface PacketBus_d8_intf'))
  check('Test 2: PacketUse\'s file includes PacketBus_d8.sv', text('types', 'PacketUse').includes('`include "PacketBus_d8.sv"'))
  check('Test 2: PacketUse\'s text names the type and the member in full',
    text('types', 'PacketUse').includes("PacketBus_d8::word_t'(word)") && text('types', 'PacketUse').includes('PacketBus_d8::READ'))
}

// ---- Test 3: the nesting example's packages, includes and order ----------------------------
{
  samePackage('Test 3: Inner_d16', text('nesting', 'Inner_d16'), `${EXAMPLES}/nesting/Inner_d16.sv`, 'Inner_d16')
  samePackage('Test 3: Outer_d16', text('nesting', 'Outer_d16'), `${EXAMPLES}/nesting/Outer_d16.sv`, 'Outer_d16')
  check('Test 3: Outer_d16.sv includes Inner_d16.sv', /`ifdef USE_INCLUDES\s*`include "Inner_d16.sv"\s*`endif/.test(text('nesting', 'Outer_d16')))
  check('Test 3: Inner_d16.sv includes nothing', !text('nesting', 'Inner_d16').includes('`include'))
  check('Test 3: the returned order is the compile order', written.NestUse.join(' ') === 'Inner_d16.sv Outer_d16.sv NestUse.sv', written.NestUse.join(' '))
  check('Test 3: a module that declares only Outer_d16 still gets Inner_d16.sv first',
    written.NestOuterOnly.join(' ') === 'Inner_d16.sv Outer_d16.sv NestOuterOnly.sv', written.NestOuterOnly.join(' '))
  check('Test 3: NestOuterOnly\'s file includes only Outer_d16.sv', !text('nesting_outer_only', 'NestOuterOnly').includes('Inner_d16.sv'))
  const inner = new Inner()
  const outer = new Outer(inner)
  const x = outer.types.tagged_t.range('frame.word.head.dest.x')
  check('Test 3: a bit range five levels down, through another package\'s types', x.msb === 15 && x.lsb === 12, JSON.stringify(x))
  check('Test 3: Outer\'s package depends on Inner\'s', outer.packageDependencies().map(i => i.interfaceName()).join() === 'Inner_d16')
}

// ---- Test 4: the constants example -----------------------------------------------------------
samePackage('Test 4: Consts_d8', text('constants', 'Consts_d8'), `${EXAMPLES}/constants/Consts_d8.sv`, 'Consts_d8')
samePackage('Test 4: ConstsStr', text('constants', 'ConstsStr'), `${EXAMPLES}/constants/ConstsStr.sv`, 'ConstsStr')
samePackage('Test 4: ConstsArr', text('constants', 'ConstsArr'), `${EXAMPLES}/constants/ConstsArr.sv`, 'ConstsArr')
check('Test 4: ConstsUse\'s mode port has the package\'s enum type, as the hand-written file\'s does',
  /input\s+Consts_d8::mode_e\s+mode\b/.test(text('constants', 'ConstsUse')))
check('Test 4: ModConsts writes its numbers and boolean, not its string',
  text('constants', 'ModConsts').includes("localparam bit bypass = 1'b0;") && !/localparam[^;]*macroConfig/.test(text('constants', 'ModConsts')))

// ---- Test 5: usePackage() and ref() ----------------------------------------------------------
{
  const consts = new Consts()
  const m = new Module({ name: 'RefUser' })
  const p = m.usePackage(consts)
  check('Test 5: ref() writes a constant, a type and an enum member in full',
    [p.ref('depth'), p.ref('mode_e'), p.ref('IDLE')].join() === 'Consts_d8::depth,Consts_d8::mode_e,Consts_d8::IDLE')
  throws('Test 5: ref() throws on a name the package doesn\'t hold, and lists what it holds', () => p.ref('nope'),
    /RefUser: package Consts_d8 holds no nope; it holds IDLE, READ, WRITE, bypass, dataWidth, depth, mode_e, seed/)
  check('Test 5: packageNames() lists the constants, types and enum members',
    [...consts.packageNames()].sort().join() === 'IDLE,READ,WRITE,bypass,dataWidth,depth,mode_e,seed')
  const files = emittedFiles(m)
  check('Test 5: a module that declares a package includes its file, which comes first',
    [...files.keys()].join(' ') === 'Consts_d8.sv RefUser.sv' && (files.get('RefUser.sv') ?? '').includes('`include "Consts_d8.sv"'), [...files.keys()].join(' '))
  throws('Test 5: usePackage() runs the name check on the package', () => {
    const u = new Module({ name: 'TwoConsts' })
    u.usePackage(consts)
    u.usePackage(new Interface('Consts', { name: 'Consts_d8', depth: 4 }))
  }, /two different interfaces are named Consts_d8/)
  throws('Test 5: usePackage() throws on an interface with no constants and no types, which writes no package',
    () => new Module({ name: 'NoPackageUser' }).usePackage(new Interface('Plain', { name: 'Plain', mode: 'fast' }, undefined, { a: { width: 1 } })),
    /^NoPackageUser: usePackage\(Plain\): interface Plain has no constants or types, so it writes no package$/)
}

// ---- Test 6: the emission scan ---------------------------------------------------------------
{
  const withChild = (child: Module): Module => {
    const top = new Module({ name: `Top_${child.name}` })
    top.addSubmodule('u_use', new ConstsUse(), {}, true, true)
    top.addSubmodule('u_child', child, {}, true, true)
    return top
  }
  const undeclared = new Module({ name: 'Undeclared' }, { y: { direction: 'output' } })
  undeclared.addBody('  assign y = Consts_d8::bypass;')
  throws('Test 6: a module that names a package the run writes, without declaring it, throws', () => emittedFiles(withChild(undeclared)),
    /module Undeclared names package Consts_d8, but neither has an instance of its interface, uses one of its types on a port or signal, nor declares it with usePackage\(\)/)
  const commented = new Module({ name: 'Commented' }, { y: { direction: 'output' } })
  commented.addBody('  // Consts_d8::bypass is not named here\n  /* nor Consts_d8::depth */\n  assign y = 1\'b0;')
  check('Test 6: a package named only in a comment passes', thrown(() => emittedFiles(withChild(commented))) === '')
  const withBundle = new Module({ name: 'WithBundle' }, { y: { direction: 'output' } })
  const bundled = new Interface('Bundle', { name: 'Bundle_w1', w: 1 }, undefined, { a: { width: 1 } })
  withBundle.addInterface('b', bundled)
  withBundle.addBody('  assign b.a = 1\'b1;\n  assign y = b.a && (Bundle_w1::w == 1);')
  check('Test 6: a module may name the package of an interface it has an instance of', thrown(() => emittedFiles(withBundle)) === '',
    thrown(() => emittedFiles(withBundle)))
  const plainUser = new Module({ name: 'PlainUser' }, { y: { direction: 'output' } })
  plainUser.addInterface('p', new Interface('Plain', { name: 'Plain' }, undefined, { a: { width: 1 } }))
  plainUser.addBody('  assign p.a = 1\'b1;\n  assign y = p.a && Plain::a;')
  throws('Test 6: a module that names the package of an interface that writes none throws, even with an instance of it',
    () => emittedFiles(plainUser),
    /module PlainUser names package Plain, but interface Plain has no constants or types, so it writes no package \(types-and-blasted-ports spec §4\.1\)/)
  const elsewhere = new Module({ name: 'Elsewhere' }, { y: { direction: 'output' } })
  elsewhere.addBody('  assign y = Other_d8::bypass;')
  check('Test 6: a package the run doesn\'t write isn\'t checked (spec §12): lint finds it',
    thrown(() => emittedFiles(withChild(elsewhere))) === '')
}

// ---- Test 7: the errors ----------------------------------------------------------------------
{
  class CycA extends Interface { static takesName = true; constructor () { super('CycA', { name: 'CycA' }) } }
  class CycB extends Interface { static takesName = true; constructor () { super('CycB', { name: 'CycB' }) } }
  throws('Test 7: a cycle between packages throws', () => {
    const a = new CycA()
    const b = new CycB()
    const at = new PackedStruct('a_t', [{ name: 'a', width: 4 }])
    const bt = new PackedStruct('b_t', [{ name: 'b', width: 4 }])
    b.addType(bt)
    a.addType(at)
    a.addType(new PackedStruct('ab_t', [{ name: 'b', type: bt }]))
    b.addType(new PackedStruct('ba_t', [{ name: 'a', type: at }]))
    const m = new Module({ name: 'CycTop' })
    m.usePackage(a)
    return emittedFiles(m)
  }, /packages CycA -> CycB -> CycA use each other's types in a cycle, which has no file order/)

  const clash = (params: Record<string, number>): Interface => {
    const i = new Interface('Clash', { name: 'Clash', ...params })
    i.addType(new Enum('mode_e', 1, { IDLE: 0, BUSY: 1 }))
    return i
  }
  const user = (i: Interface): Module => { const m = new Module({ name: 'ClashUser' }); m.usePackage(i); return m }
  throws('Test 7: a constant named as one of the package\'s types throws', () => emittedFiles(user(clash({ mode_e: 1 }))),
    /Clash: parameter mode_e is also the name of type mode_e, so it can't be written as a localparam.*spec §4\.3/)
  throws('Test 7: a constant named as an enum member throws', () => emittedFiles(user(clash({ IDLE: 1 }))),
    /Clash: parameter IDLE is also the name of a member of enum mode_e/)
  throws('Test 7: a constant named as an SV keyword throws', () => emittedFiles(user(clash({ int: 1 }))), /Clash: parameter int is an SV keyword/)
  throws('Test 7: ref() also refuses a package whose constants clash', () => new Module({ name: 'RefClash' }).usePackage(clash({ IDLE: 1 })).ref('mode_e'),
    /parameter IDLE is also the name of a member of enum mode_e/)
  class ClashOmitted extends Interface {
    static takesName = true
    static localparams: LocalparamRequest = { omit: ['IDLE'] }
    constructor () {
      super('ClashOmitted', { name: 'ClashOmitted', IDLE: 1, depth: 4 })
      this.addType(new Enum('mode_e', 1, { IDLE: 0, BUSY: 1 }))
    }
  }
  const omitted = emittedFiles(user(new ClashOmitted())).get('ClashOmitted.sv') ?? ''
  check('Test 7: `omit` on the interface class lifts the clash', omitted.includes('localparam longint depth = 4;') && !/localparam[^;]*IDLE/.test(omitted), omitted)

  // addType()'s checks, each on an interface of its own
  const types = (): Interface => new Interface('Types', { name: 'Types' })
  const kindE = (): Enum => new Enum('kind_e', 1, { A: 0, B: 1 })
  throws('Test 7: addType() takes only an Enum, a PackedStruct or a PackedUnion',
    () => types().addType({ name: 'kind_e' } as unknown as SVType), /Types: addType\(kind_e\): \[object Object\] is not an Enum, a PackedStruct or a PackedUnion/)
  throws('Test 7: a type is added once', () => { const i = types(); const e = kindE(); i.addType(e); i.addType(e) },
    /Types: addType\(kind_e\): type kind_e is already added/)
  throws('Test 7: two types of one name throw', () => { const i = types(); i.addType(kindE()); i.addType(kindE()) },
    /Types: addType\(kind_e\): type kind_e and type kind_e share the name kind_e, which the package declares once/)
  throws('Test 7: two enums of one package may not share a member', () => { const i = types(); i.addType(kindE()); i.addType(new Enum('other_e', 1, { A: 0 })) },
    /Types: addType\(other_e\): a member of enum other_e and a member of enum kind_e share the name A, which the package declares once/)
  throws('Test 7: a type is added after the types it uses', () => {
    const i = types()
    const loose = new Enum('loose_e', 1, { X: 0 })
    i.addType(new PackedStruct('w_t', [{ name: 'k', type: loose }]))
  }, /Types: addType\(w_t\): type w_t uses loose_e, which belongs to no interface or module yet: add loose_e first/)
  const late = types()
  const lateKind = kindE()
  const lateWord = new PackedStruct('w_t', [{ name: 'k', type: lateKind }])
  late.addType(lateKind)
  late.addType(lateWord)
  check('Test 7: added in order, the types are linked and kept in the order added',
    Object.keys(late.types).join() === 'kind_e,w_t' && lateWord.qualifiedName() === 'Types::w_t', Object.keys(late.types).join())
  check('Test 7: a failed addType() adds nothing', thrown(() => late.addType(new Enum('x_e', 1, { A: 0 }))) !== '' &&
    Object.keys(late.types).join() === 'kind_e,w_t', Object.keys(late.types).join())
  throws('Test 7: a type belongs to one interface', () => new Interface('Other', { name: 'Other' }).addType(new PacketBus().types.word_t),
    /Other: addType\(word_t\): type word_t already belongs to PacketBus_d8/)
  throws('Test 7: types is read-only', () => { (late as unknown as { types: object }).types = {} }, /only a getter/)
  throws('Test 7: a type that belongs to no interface or module has no package', () => new Enum('free_e', 1, { X: 0 }).qualifiedName(),
    /type free_e belongs to no interface or module: add it with an interface's or a module's addType\(\)/)
  throws('Test 7: an interface\'s type may not use a module\'s', () => {
    const owner = new Module({ name: 'Owner' })
    const state = owner.addType(new Enum('state_e', 1, { IDLE: 0, RUN: 1 }))
    types().addType(new PackedStruct('s_t', [{ name: 'st', type: state }]))
  }, /Types: addType\(s_t\): type s_t uses type state_e, which belongs to module Owner: only that module's own signals, constants and text can use it, not a port, an interface or another module \(MOD-7\)/)
}

// ---- Test 8: createMissing's copy keeps the types --------------------------------------------
{
  class Tagged extends Interface {
    static takesName = true
    constructor (role?: string) {
      super('Tagged', { name: 'Tagged_w4', w: 4 }, role, { v: { width: 4 } })
      this.addType(new PackedStruct('tag_t', [{ name: 'v', width: 4 }]))
      this.modports = { sink: { v: 'input' }, source: { v: 'output' } }
    }
  }
  const child = new Module({ name: 'TaggedSink' })
  child.addInterface('t', new Tagged('sink'))
  const parent = new Module({ name: 'TaggedParent' })
  parent.addSubmodule('u', child, {}, true, true)
  // a module's interfaces are protected; the test reads the copy as a parent class would
  const copy = (parent as unknown as { interfaces: Record<string, Interface> }).interfaces.t
  check('Test 8: the copy is a local bundle that keeps the types', copy.role === undefined && Object.keys(copy.types).join() === 'tag_t')
  // Without the child, which would be met first, the copy writes the package. The design is
  // incomplete, so it goes to a scratch folder, not sv-examples/, which lint:sv lints
  const scratch = mkdtempSync(join(tmpdir(), 'interfacePackages-'))
  try {
    const files = parent.writeSystemVerilogFiles(scratch, { omit: [child] })
    const tagged = readFileSync(join(scratch, 'Tagged_w4.sv'), 'utf8')
    check('Test 8: written from the copy, the package holds the types', files.some(f => basename(f) === 'Tagged_w4.sv') &&
      /typedef struct packed \{\s*logic \[3:0\] v;\s*\} tag_t;/.test(tagged), tagged)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

// ---- Test 9: a subclass adds types that use its base class's (item 25 of #297) ---------------
{
  // The base class's constructor adds kind_e; the subclass's adds a struct that uses it
  class KindBus extends Interface {
    static takesName = true
    constructor (params: NamedParameters = {}) {
      super('KindBus', { name: 'KindBus', ...params })
      this.addType(new Enum('kind_e', 2, { IDLE: 0, READ: 1, WRITE: 2 }))
    }
  }
  class TaggedKindBus extends KindBus {
    constructor (params: NamedParameters = {}) {
      super({ name: 'TaggedKindBus', ...params })
      this.addType(new PackedStruct('tagged_t', [{ name: 'kind', type: this.types.kind_e }, { name: 'tag', width: 4 }]))
    }
  }
  const sub = new TaggedKindBus()
  check('Test 9: the subclass holds both types, the inherited one first', Object.keys(sub.types).join() === 'kind_e,tagged_t', Object.keys(sub.types).join())
  const r = new Module({ name: 'KindUser' }).usePackage(sub)
  check('Test 9: ref() finds the inherited type and its members, and the subclass\'s',
    r.ref('kind_e') === 'TaggedKindBus::kind_e' && r.ref('READ') === 'TaggedKindBus::READ' && r.ref('tagged_t') === 'TaggedKindBus::tagged_t')
  const subSV = emittedFiles((() => { const m = new Module({ name: 'KindUser' }); m.usePackage(sub); return m })()).get('TaggedKindBus.sv') ?? ''
  check('Test 9: the package declares the inherited type, then the subclass\'s that uses it',
    /typedef enum[^;]*kind_e;\s*typedef struct packed \{\s*kind_e kind;/.test(subSV), subSV)
  throws('Test 9: a constant named as an inherited enum member throws',
    () => emittedFiles((() => { const m = new Module({ name: 'KindUser' }); m.usePackage(new TaggedKindBus({ READ: 1 })); return m })()),
    /TaggedKindBus: parameter READ is also the name of a member of enum kind_e/)
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
