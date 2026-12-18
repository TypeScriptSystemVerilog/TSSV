/**
 * Self-checking test for the values TSSV writes into typed signals, and the checks and contracts
 * that read them (#264, types-and-blasted-ports spec §4.4 and §8). A value written into an enum
 * signal is the name of the member that has it, such as `PacketBus_d8::READ`, and a value no
 * member has throws; a struct or union signal takes only 0, written `'0`. That holds for a
 * register's reset, a constant, a null view's tie and a mux's default.
 *
 * Test 1: an enum register resets to a member's name, from addRegister() with a typed q and from
 *         the automatic <d>_q of a typed d; a reset value no member has, or a d of another type,
 *         throws
 * Test 2: a struct or union register resets to '0; any other reset value throws
 * Test 3: constants: addConstSignal() with a type, and a bigint bound to a typed port, write a
 *         member's name or '0; a value the type doesn't take throws, and nothing can drive a
 *         typed constant or a field of one. A second constant of a name throws unless it is the
 *         same one, typed or plain (#310)
 * Test 4: a null view ties a typed output to a member's name or '0, and refuses a tie its type
 *         doesn't take
 * Test 5: addMux() takes a typed out: its default is cast to the type, and an input of another
 *         type throws
 * Test 6: the reset checks follow members of typed signals: a register whose reset writes every
 *         field of its struct, or one member of its union, is reset, through a module's signal or
 *         an interface's; one whose reset misses a field is not; waivers follow members too. A
 *         union reset through one member and written through another is reset, and a struct whose
 *         fields are each reset or waived passes (#310)
 * Test 7: contracts with typed ports: the wrappers declare each typed port with its type, cast the
 *         bits that close a loop into one, and scripts/check-port-contracts.mjs passes the kept
 *         contracts and finds the broken one
 * Test 8: Verilator lints each module written here under -Wall, in the tests' lint wrapper, which
 *         declares its typed ports with their types, and the null views with typed outputs
 * Test 9: addAdder(), addSubtractor(), addMultiplier(), addRound() and addSaturate() throw for an
 *         enum output or a constant, and write a struct output (#310)
 */
import { Interface, Module, Expr, TSSV_ROOT, type IOSignals } from 'tssv/lib/core/TSSV'
import { Enum, PackedStruct, PackedUnion } from 'tssv/lib/core/Types'
import { emittedFiles } from 'tssv/test/models/emitted'
import { writeLintWrapped } from 'tssv/test/models/lintWrapper'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { spawnSync } from 'child_process'

const OUT = 'sv-examples/test_typedValues'
const WAIVERS = `${TSSV_ROOT}/doc/rtl-style/sv-style/common_waivers.vlt`
rmSync(OUT, { recursive: true, force: true })
const verilator = spawnSync('verilator', ['--version'], { encoding: 'utf8' }).status === 0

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

// Module `m`'s own file, squashed
const own = (m: Module): string => squash(emittedFiles(m).get(`${m.name}.sv`) ?? '')

// The modules Test 8 lints: each is written to its own folder under OUT
const toLint: Module[] = []

// The types example's interface (spec §4.1): an enum, two structs and a union of them
class PacketBus extends Interface {
  static takesName = true
  constructor (role?: 'source' | 'sink') {
    super('PacketBus', { name: 'PacketBus_d8', dataWidth: 8 }, role)
    const kind = new Enum('kind_e', 2, { READ: 0, WRITE: 1, DATA: 2 })
    const head = new PackedStruct('head_t', [
      { name: 'kind', type: kind },
      { name: 'dest', width: 4 },
      { name: 'len', width: 6 }
    ])
    const beat = new PackedStruct('beat_t', [{ name: 'data', width: 8 }])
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
const bus = new PacketBus()
const { kind_e: kind, head_t: head, word_t: word } = bus.types

// ---- Test 1: enum registers ------------------------------------------------------------------
// One enum register with a reset value, and the automatic <d>_q of a typed d, which resets to 0
class EnumRegs extends Module {
  static takesName = true
  constructor (resetVal = 2n) {
    super({ name: 'EnumRegs' }, {
      ...clkRst(),
      take: { direction: 'input' },
      kind: { direction: 'input', type: kind },
      mode: { direction: 'input', type: kind },
      kind_q: { direction: 'output', type: kind },
      mode_held: { direction: 'output', type: kind }
    })
    this.addRegister({ d: 'kind', q: 'kind_q', clk: 'clk', reset: 'rst_n', en: 'take', resetVal })
    this.addRegister({ d: 'mode', clk: 'clk', reset: 'rst_n' })
    this.addAssign({ in: new Expr('mode_q'), out: 'mode_held' })
  }
}
{
  const m = new EnumRegs()
  const sv = own(m)
  check('Test 1: an enum register resets to the member with its reset value', sv.includes('kind_q<=PacketBus_d8::DATA;'), sv)
  check('Test 1: the automatic q of a typed d keeps its type, and resets to the member with value 0',
    sv.includes('PacketBus_d8::kind_e mode_q;') && sv.includes('mode_q<=PacketBus_d8::READ;'), sv)
  toLint.push(m)
  throws('Test 1: a reset value no member has throws, naming the members', () => new EnumRegs(3n),
    /^addRegister\(kind_q\): 3 is no member of PacketBus_d8::kind_e; its members are READ = 0, WRITE = 1, DATA = 2$/)
  const withD = (d: IOSignals[string]): Module => {
    const r = new Module({ name: 'EnumRegD' }, { ...clkRst(), d, q: { direction: 'output', type: kind } })
    r.addRegister({ d: 'd', q: 'q', clk: 'clk', reset: 'rst_n' })
    return r
  }
  throws('Test 1: a plain d into an enum q throws', () => withD({ direction: 'input', width: 2 }),
    /^addRegister\(q\): d is a plain 2-bit signal, not of q's type PacketBus_d8::kind_e$/)
  throws('Test 1: a d of another type throws', () => withD({ direction: 'input', type: head }),
    /^addRegister\(q\): d is of type PacketBus_d8::head_t, not of q's type PacketBus_d8::kind_e$/)
  check('Test 1: an Expr d is taken as written', thrown(() => {
    const r = new Module({ name: 'EnumRegExpr' }, { ...clkRst(), q: { direction: 'output', type: kind } })
    r.addRegister({ d: new Expr('PacketBus_d8::WRITE'), q: 'q', clk: 'clk', reset: 'rst_n', resetVal: 1n })
  }) === '')
}

// ---- Test 2: struct and union registers ------------------------------------------------------
class AggregateRegs extends Module {
  static takesName = true
  constructor (resets: { hdr?: bigint, w?: bigint } = {}) {
    super({ name: 'AggregateRegs' }, {
      ...clkRst(),
      hdr: { direction: 'input', type: head },
      w: { direction: 'input', type: word },
      hdr_q: { direction: 'output', type: head },
      w_q: { direction: 'output', type: word }
    })
    this.addRegister({ d: 'hdr', q: 'hdr_q', clk: 'clk', reset: 'rst_n', resetVal: resets.hdr })
    this.addRegister({ d: 'w', q: 'w_q', clk: 'clk', reset: 'rst_n', resetVal: resets.w })
  }
}
{
  const m = new AggregateRegs({ hdr: 0n })
  const sv = own(m)
  check('Test 2: a struct register and a union register reset to \'0', sv.includes("hdr_q<='0;") && sv.includes("w_q<='0;"), sv)
  toLint.push(m)
  throws('Test 2: a struct register with a reset value other than 0 throws', () => new AggregateRegs({ hdr: 1n }),
    /^addRegister\(hdr_q\): a signal of type PacketBus_d8::head_t takes only 0, not 1$/)
  throws('Test 2: a union register with a reset value other than 0 throws', () => new AggregateRegs({ w: 5n }),
    /^addRegister\(w_q\): a signal of type PacketBus_d8::word_t takes only 0, not 5$/)
}

// ---- Test 3: constants -----------------------------------------------------------------------
class ModeSink extends Module {
  static takesName = true
  constructor () {
    super({ name: 'ModeSink' }, { mode: { direction: 'input', type: kind }, hdr: { direction: 'input', type: head }, seen: { direction: 'output' } })
    this.addAssign({ in: new Expr("(mode == PacketBus_d8::DATA) && (hdr == '0)"), out: 'seen' })
  }
}
class TypedConsts extends Module {
  static takesName = true
  constructor (mode = 2n) {
    super({ name: 'TypedConsts' }, { seen: { direction: 'output' }, kind_o: { direction: 'output', type: kind } })
    const write = this.addConstSignal(undefined, 1n, false, kind)
    this.addConstSignal('idle', 0n, false, head)
    this.addAssign({ in: new Expr(write.toString()), out: 'kind_o' })
    this.addSubmodule('u_sink', new ModeSink(), { mode, hdr: 'idle', seen: 'seen' })
  }
}
{
  const m = new TypedConsts()
  const sv = own(m)
  check('Test 3: an enum constant is declared with its type and written as a member\'s name',
    sv.includes('const PacketBus_d8::kind_e const_PacketBus_d8_WRITE=PacketBus_d8::WRITE;'), sv)
  check('Test 3: a struct constant is written \'0', sv.includes("const PacketBus_d8::head_t idle='0;"), sv)
  check('Test 3: a bigint bound to an enum port becomes a constant of its type',
    sv.includes('const PacketBus_d8::kind_e const_PacketBus_d8_DATA=PacketBus_d8::DATA;') && sv.includes('.mode(const_PacketBus_d8_DATA)'), sv)
  toLint.push(m)
  throws('Test 3: a bigint bound to an enum port that no member has throws', () => new TypedConsts(7n),
    /^mode on ModeSink: 7 is no member of PacketBus_d8::kind_e; its members are READ = 0, WRITE = 1, DATA = 2$/)
  const c = (): Module => new Module({ name: 'BadConst' }, { ...clkRst() })
  throws('Test 3: an enum constant that no member has throws', () => c().addConstSignal('k', 3n, false, kind),
    /^addConstSignal\(k\): 3 is no member of PacketBus_d8::kind_e/)
  throws('Test 3: a union constant other than 0 throws', () => c().addConstSignal('w', 1n, false, word),
    /^addConstSignal\(w\): a signal of type PacketBus_d8::word_t takes only 0, not 1$/)
  throws('Test 3: a signed typed constant throws', () => c().addConstSignal('k', 1n, true, kind),
    /^addConstSignal\(k\): a constant of type PacketBus_d8::kind_e takes no isSigned$/)
  const driven = (drive: (m: Module) => void): string => thrown(() => {
    const m = c()
    m.addConstSignal('k', 1n, false, kind)
    drive(m)
  })
  check('Test 3: a typed constant can\'t be assigned', /^k signal must be either wire or logic in assign statement$/.test(driven(m => { m.addAssign({ in: new Expr('PacketBus_d8::READ'), out: 'k' }) })))
  check('Test 3: a typed constant can\'t be an always block\'s output',
    /^k is unsupported signal type const PacketBus_d8::kind_e$/.test(driven(m => { m.addCombAlways({ outputs: ['k'] }, 'k = PacketBus_d8::READ;') })))
  check('Test 3: a typed constant can\'t be a register',
    /^k is unsupported signal type const PacketBus_d8::kind_e$/.test(driven(m => m.addRegister({ d: new Expr('PacketBus_d8::READ'), q: 'k', clk: 'clk', reset: 'rst_n' }))))
}

{
  // `drive` on a module with a struct constant `idle`, an input and a child with a plain output
  const driven = (drive: (m: Module) => void): string => thrown(() => {
    const m = new Module({ name: 'ConstField' }, { ...clkRst(), a: { direction: 'input', width: 4 }, sel: { direction: 'input' } })
    m.addConstSignal('idle', 0n, false, head)
    drive(m)
  })
  const child = (): Module => new Module({ name: 'Drives' }, { o: { direction: 'output', width: 4 } })
  const refused: Array<[string, (m: Module) => void, RegExp]> = [
    ['addAssign()', m => { m.addAssign({ in: new Expr('a'), out: 'idle.dest' }) }, /^idle\.dest signal must be either wire or logic in assign statement$/],
    ['addAssign(), an enum field', m => { m.addAssign({ in: new Expr('PacketBus_d8::READ'), out: 'idle.kind' }) }, /^idle\.kind signal must be either wire or logic in assign statement$/],
    ['addRegister()', m => { m.addRegister({ d: 'a', q: 'idle.dest', clk: 'clk', reset: 'rst_n' }) }, /^idle\.dest is unsupported signal type const logic$/],
    ['addCombAlways()', m => { m.addCombAlways({ outputs: ['idle.dest'] }, 'idle.dest = a;') }, /^idle\.dest is unsupported signal type const logic$/],
    ['addMux()', m => { m.addMux({ in: ['a', 'a'], sel: 'sel', out: 'idle.dest' }) }, /^idle\.dest is unsupported signal type const logic$/],
    ['addAdder()', m => { m.addAdder({ a: 'a', b: 1n, result: 'idle.len' }) }, /^addAdder\(idle\.len\): idle\.len is a constant, so nothing can drive it$/],
    ['a submodule\'s output', m => { m.addSubmodule('u', child(), { o: 'idle.dest' }) }, /^illegal binding o\(idle\.dest\)$/]
  ]
  for (const [what, drive, match] of refused) check(`Test 3: a field of a typed constant can't be driven by ${what}`, match.test(driven(drive)), driven(drive))
  check('Test 3: a field of a typed constant can be read', driven(m => {
    m.addRegister({ d: 'idle.dest', clk: 'clk', reset: 'rst_n' })
    m.addRegister({ d: 'idle.kind', clk: 'clk', reset: 'rst_n' })
    emittedFiles(m)
  }) === '', driven(m => { m.addRegister({ d: 'idle.kind', clk: 'clk', reset: 'rst_n' }) }))

  const second = (first: (m: Module) => void, again: (m: Module) => void): string => thrown(() => {
    const m = new Module({ name: 'TwoConsts' }, { p: { direction: 'input', width: 4 } })
    first(m)
    again(m)
  })
  const plain = (value: bigint, width?: number) => (m: Module): void => { m.addConstSignal('k', value, false, width) }
  const typed = (value: bigint) => (m: Module): void => { m.addConstSignal('k', value, false, kind) }
  check('Test 3: a plain constant declared twice with one value is one constant', second(plain(5n, 4), plain(5n, 4)) === '')
  check('Test 3: a typed constant declared twice with one value is one constant', second(typed(1n), typed(1n)) === '')
  const clashes: Array<[string, (m: Module) => void, (m: Module) => void, RegExp]> = [
    ['a plain constant with another value', plain(5n, 4), plain(6n, 4), /^addConstSignal\(k\): the module already has const logic \[3:0\] k = 5, so k can't also be const logic \[3:0\] k = 6$/],
    ['a plain constant with another width', plain(5n, 4), plain(5n, 8), /already has const logic \[3:0\] k = 5, .* const logic \[7:0\] k = 5$/],
    ['a typed constant with another value', typed(1n), typed(2n), /^addConstSignal\(k\): the module already has const PacketBus_d8::kind_e k = 1, so k can't also be const PacketBus_d8::kind_e k = 2$/],
    ['a plain constant with a typed one\'s name', typed(1n), plain(1n, 2), /already has const PacketBus_d8::kind_e k = 1, .* const logic \[1:0\] k = 1$/],
    ['a constant with a signal\'s name', m => { m.addSignal('k', { width: 4 }) }, plain(5n, 4), /already has logic \[3:0\] k, so k can't also be const logic \[3:0\] k = 5$/],
    ['a constant with a port\'s name', () => {}, m => { m.addConstSignal('p', 5n, false, 4) }, /^addConstSignal\(p\): the module already has logic \[3:0\] p/]
  ]
  for (const [what, first, again, match] of clashes) check(`Test 3: ${what} throws`, match.test(second(first, again)), second(first, again))
}

// ---- Test 4: null views ----------------------------------------------------------------------
class TypedStub extends Module {
  static takesName = true
  constructor (ties: Record<string, bigint>) {
    super({ name: 'TypedStub' }, { ...clkRst(), kind_q: { direction: 'output', type: kind }, hdr_q: { direction: 'output', type: head } })
    this.addRegister({ d: new Expr('PacketBus_d8::WRITE'), q: 'kind_q', clk: 'clk', reset: 'rst_n' })
    this.addRegister({ d: new Expr("'1"), q: 'hdr_q', clk: 'clk', reset: 'rst_n' })
    this.setNullView({ ties })
  }
}
class TypedIntfStub extends Module {
  static takesName = true
  constructor (ties: Record<string, bigint>) {
    super({ name: 'TypedIntfStub' })
    this.addInterface('out', new PacketBus('source'))
    this.addAssign({ in: new Expr("'0"), out: 'out.word' })
    this.addAssign({ in: new Expr("1'b0"), out: 'out.is_head' })
    this.addAssign({ in: new Expr("1'b0"), out: 'out.valid' })
    this.setNullView({ ties })
  }
}
// Each stub's module goes to <OUT>/null_views/gen and its null view to null/, with a filelist that
// lints the null view, as test_views.ts lays them out; the stub includes the package from gen/
const NULL_DIR = `${OUT}/null_views/null`
const GEN_DIR = `${OUT}/null_views/gen`
function writeStub (m: Module): void {
  m.writeSystemVerilogFiles(GEN_DIR, { nullViewDir: NULL_DIR })
  writeFileSync(`${OUT}/null_views/${m.name}.f`, `// Generated by ts/test/test_typedValues.ts. Lints ${m.name}'s null view:
//   verilator --lint-only -F ${OUT}/null_views/${m.name}.f
--top-module ${m.name}
+define+USE_INCLUDES
+incdir+gen
null/${m.name}.sv
`)
}
{
  const m = new TypedStub({ kind_q: 2n })
  writeStub(m)
  const stub = squash(readFileSync(`${NULL_DIR}/TypedStub.sv`, 'utf8'))
  check('Test 4: a null view ties an enum output to a member\'s name, and a struct output to \'0',
    stub.includes('assign kind_q=PacketBus_d8::DATA;') && stub.includes("assign hdr_q='0;") && stub.includes('output PacketBus_d8::kind_e kind_q'), stub)
  throws('Test 4: a tie no member has throws when the null view is set', () => new TypedStub({ kind_q: 3n }),
    /^TypedStub: null view: kind_q: 3 is no member of PacketBus_d8::kind_e/)
  throws('Test 4: a struct tie other than 0 throws', () => new TypedStub({ hdr_q: 1n }),
    /^TypedStub: null view: hdr_q: a signal of type PacketBus_d8::head_t takes only 0, not 1$/)
  // Written to a temporary folder: a stub whose interface port no module reads isn't a lint top
  const tmp = mkdtempSync(join(tmpdir(), 'typedValues-'))
  try {
    new TypedIntfStub({}).writeSystemVerilogFiles(join(tmp, 'gen'), { nullViewDir: join(tmp, 'null') })
    check('Test 4: a typed signal of an interface port is tied to \'0', squash(readFileSync(join(tmp, 'null', 'TypedIntfStub.sv'), 'utf8')).includes("assign out.word='0;"))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  throws('Test 4: a tie on a typed interface signal that its type doesn\'t take throws when the view is written',
    () => new TypedIntfStub({ 'out.word': 1n }).writeSystemVerilogFiles(`${OUT}/bad`, { nullViewDir: `${OUT}/bad_null` }),
    /TypedIntfStub: null view: out\.word: a signal of type PacketBus_d8::word_t takes only 0, not 1/)
  rmSync(`${OUT}/bad`, { recursive: true, force: true })
  rmSync(`${OUT}/bad_null`, { recursive: true, force: true })
}

// ---- Test 5: a mux with a typed out ----------------------------------------------------------
class EnumMux extends Module {
  static takesName = true
  constructor () {
    super({ name: 'EnumMux' }, {
      a: { direction: 'input', type: kind },
      hdr: { direction: 'input', type: head },
      sel: { direction: 'input' },
      k: { direction: 'output', type: kind }
    })
    this.addSignal('unused_hdr', {})
    this.addAssign({ in: new Expr('^{hdr.dest, hdr.len}'), out: 'unused_hdr' })
    this.addMux({ in: ['a', 'hdr.kind'], sel: 'sel', out: 'k' })
  }
}
{
  const m = new EnumMux()
  const sv = own(m)
  check('Test 5: a typed mux takes inputs of its type, a member select among them, and casts its X default',
    sv.includes("1'd1:k=hdr.kind;") && sv.includes("default:k=PacketBus_d8::kind_e'('x);"), sv)
  toLint.push(m)
  const mux = (input: IOSignals[string]): void => {
    const x = new Module({ name: 'BadMux' }, { a: { direction: 'input', type: kind }, b: input, sel: { direction: 'input' }, k: { direction: 'output', type: kind } })
    x.addMux({ in: ['a', 'b'], sel: 'sel', out: 'k' })
  }
  throws('Test 5: an input of another type throws', () => { mux({ direction: 'input', type: head }) },
    /^addMux\(k\): input b is of type PacketBus_d8::head_t, not of k's type PacketBus_d8::kind_e$/)
  throws('Test 5: a plain input throws', () => { mux({ direction: 'input', width: 2 }) },
    /^addMux\(k\): input b is a plain 2-bit signal, not of k's type PacketBus_d8::kind_e$/)
}

// ---- Test 6: the reset checks follow members ---------------------------------------------------
// A struct register reset field by field, and written whole; a union register reset through one
// member; an interface's typed signal reset through one member of its union
class MemberResets extends Module {
  static takesName = true
  constructor (hdrReset: string, wReset = "w.head <= '0;") {
    super({ name: 'MemberResets' }, {
      ...clkRst(),
      hdr_in: { direction: 'input', type: head },
      w_in: { direction: 'input', type: word },
      hdr_q: { direction: 'output', type: head },
      w_q: { direction: 'output', type: word }
    })
    this.addInterface('out', new PacketBus('source'))
    this.addSignal('hdr', { type: head })
    this.addSignal('w', { type: word })
    this.addSequentialAlways({ clk: 'clk', reset: 'rst_n', outputs: ['hdr', 'w', 'out.word'] }, `
      begin : regs
        if (!rst_n) begin
          ${hdrReset}
          ${wReset}
          out.word.beat <= '0;
        end else begin
          hdr <= hdr_in;
          w <= w_in;
          out.word <= w_in;
        end
      end`)
    this.addAssign({ in: new Expr('hdr'), out: 'hdr_q' })
    this.addAssign({ in: new Expr('w'), out: 'w_q' })
    this.addAssign({ in: new Expr("1'b0"), out: 'out.is_head' })
    this.addAssign({ in: new Expr("1'b0"), out: 'out.valid' })
  }
}
// Registers with no reset, which waivers name field by field
class MemberWaivers extends Module {
  static takesName = true
  constructor (fields: string[]) {
    super({ name: 'MemberWaivers' }, { clk: { direction: 'input', isClock: 'posedge' }, hdr_in: { direction: 'input', type: head }, hdr_q: { direction: 'output', type: head } })
    this.addSequentialAlways({ clk: 'clk', outputs: ['hdr_q'] }, `
      begin : hdr_reg
        hdr_q <= hdr_in;
      end`)
    for (const f of fields) this.addResetWaiver(`hdr_q.${f}`, 'a datapath register, written before it is read (RST-3)')
  }
}
{
  const allFields = "hdr.kind <= PacketBus_d8::WRITE; hdr.dest <= '0; hdr.len <= '0;"
  const m = new MemberResets(allFields)
  check('Test 6: a struct reset field by field, a union through one member, and an interface\'s typed signal pass RST-5', thrown(() => emittedFiles(m)) === '', thrown(() => emittedFiles(m)))
  check('Test 6: the reset writes each field of the struct', own(m).includes("hdr.kind<=PacketBus_d8::WRITE;hdr.dest<='0;hdr.len<='0;"))
  toLint.push(m)
  throws('Test 6: a struct reset that misses a field fails RST-5', () => emittedFiles(new MemberResets("hdr.kind <= PacketBus_d8::WRITE; hdr.dest <= '0;")),
    /hdr isn't assigned in the reset branch of rst_n \(RST-5/)
  throws('Test 6: a union reset through a member narrower than the union fails RST-5', () => emittedFiles(new MemberResets(allFields, "w.beat.data <= '0;")),
    /w isn't assigned in the reset branch of rst_n \(RST-5/)
  throws('Test 6: a reset to a member of a typed signal fails SEQ-6', () => emittedFiles(new MemberResets(`${allFields} hdr.kind <= hdr_in.kind;`)),
    /hdr\.kind resets to hdr_in, a signal \(SEQ-6/)
  check('Test 6: waivers that name every field of a register cover it', thrown(() => emittedFiles(new MemberWaivers(['kind', 'dest', 'len']))) === '',
    thrown(() => emittedFiles(new MemberWaivers(['kind', 'dest', 'len']))))
  throws('Test 6: waivers that miss a field don\'t', () => emittedFiles(new MemberWaivers(['kind', 'dest'])),
    /hdr_q has no reset \(RST-5/)
  const consts = new Module({ name: 'ConstReset' }, { ...clkRst(), kind_q: { direction: 'output', type: kind } })
  consts.addConstSignal(undefined, 1n, false, kind)
  consts.addSequentialAlways({ clk: 'clk', reset: 'rst_n', outputs: ['kind_q'] }, `
    begin : kind_reg
      if (!rst_n) kind_q <= const_PacketBus_d8_WRITE;
      else        kind_q <= PacketBus_d8::DATA;
    end`)
  check('Test 6: a reset to a typed constant passes SEQ-6', thrown(() => emittedFiles(consts)) === '', thrown(() => emittedFiles(consts)))
}

// A union reset through `resetBy` and written through its other member
class UnionMembers extends Module {
  static takesName = true
  constructor (resetBy: string) {
    super({ name: 'UnionMembers' }, { ...clkRst(), w_in: { direction: 'input', type: word }, w_q: { direction: 'output', type: word } })
    this.addSequentialAlways({ clk: 'clk', reset: 'rst_n', outputs: ['w_q'] }, `
      begin : word_reg
        if (!rst_n) ${resetBy} <= '0;
        else        w_q.beat <= w_in.beat;
      end`)
  }
}
// A struct register written whole, with some fields reset and waivers for others
class PartResets extends Module {
  static takesName = true
  constructor (resets: string, waivers: string[]) {
    super({ name: 'PartResets' }, { ...clkRst(), hdr_in: { direction: 'input', type: head }, hdr_q: { direction: 'output', type: head } })
    this.addSequentialAlways({ clk: 'clk', reset: 'rst_n', outputs: ['hdr_q'] }, `
      begin : hdr_reg
        if (!rst_n) begin
          ${resets}
        end else begin
          hdr_q <= hdr_in;
        end
      end`)
    for (const w of waivers) this.addResetWaiver(w, 'a datapath field, read only for a valid header (RST-3)')
  }
}
{
  const kindOnly = 'hdr_q.kind <= PacketBus_d8::READ;'
  const union = new UnionMembers('w_q.head')
  check('Test 6: a union reset through one member and written through another passes RST-5', thrown(() => emittedFiles(union)) === '', thrown(() => emittedFiles(union)))
  toLint.push(union)
  throws('Test 6: a union reset through a field that misses some of its bits fails RST-5', () => emittedFiles(new UnionMembers('w_q.head.dest')),
    /w_q\.beat isn't assigned in the reset branch of rst_n \(RST-5/)
  const part = new PartResets(kindOnly, ['hdr_q.dest', 'hdr_q.len'])
  check('Test 6: a struct written whole, with each field reset or waived, passes RST-5', thrown(() => emittedFiles(part)) === '', thrown(() => emittedFiles(part)))
  toLint.push(part)
  const missed = thrown(() => emittedFiles(new PartResets(kindOnly, ['hdr_q.dest'])))
  check('Test 6: one with a field that is neither fails RST-5, and the waiver it has still counts as used',
    missed.includes("hdr_q isn't assigned in the reset branch of rst_n (RST-5") && !missed.includes('reset waiver for'), missed)
  throws('Test 6: a waiver for a field that the reset covers is refused', () => emittedFiles(new PartResets(`${kindOnly} hdr_q.dest <= '0; hdr_q.len <= '0;`, ['hdr_q.dest'])),
    /reset waiver for hdr_q\.dest names no flop without an async reset \(RST-5/)
}

// ---- Test 7: contracts with typed ports ------------------------------------------------------
// kind_q is registered from typed inputs, and the contracts on bits of the typed ports hold;
// hdr_o is hdr, wired through, so the contract on it is broken
class TypedPaths extends Module {
  static takesName = true
  constructor (broken: boolean) {
    super({ name: broken ? 'TypedLoop' : 'TypedPaths' }, {
      ...clkRst(),
      kind: { direction: 'input', type: kind },
      hdr: { direction: 'input', type: head },
      kind_q: { direction: 'output', type: kind },
      hdr_o: { direction: 'output', type: head }
    })
    this.addInterface('in', new PacketBus('sink'))
    this.addSignal('kind_d', { type: kind })
    this.addCombAlways({ outputs: ['kind_d'] }, `
      if (in.valid && in.is_head) kind_d = in.word.head.kind;
      else                        kind_d = kind;`)
    this.addRegister({ d: 'kind_d', q: 'kind_q', clk: 'clk', reset: 'rst_n' })
    this.addAssign({ in: new Expr('hdr'), out: 'hdr_o' })
    this.addSignal('unused_word', {})
    this.addAssign({ in: new Expr('^{in.word.head.dest, in.word.head.len}'), out: 'unused_word' })
    if (broken) {
      this.addNoCombinationalPathContract('hdr[0]', 'hdr_o[0]')
    } else {
      this.addNoCombinationalPathContract('kind[1]', 'kind_q[0]')
      this.addNoCombinationalPathContract('in.word[3]', 'kind_q[1]')
      this.addNoCombinationalPathContract('hdr[2]', 'kind_q[0]')
    }
  }
}
{
  const dir = `${OUT}/contracts`
  writeLintWrapped(new TypedPaths(false), dir, 'test_typedValues') // its interface port is driven in the wrapper
  new TypedPaths(true).writeSystemVerilogFiles(`${dir}_broken`)
  const manifest = JSON.parse(readFileSync(`${dir}/TypedPaths.contracts.json`, 'utf8')) as { open: { sv: string }, contracts: Array<{ sv: string }> }
  const open = squash(manifest.open.sv)
  check('Test 7: the wrapper declares each typed port with its type',
    open.includes('input PacketBus_d8::kind_e kind') && open.includes('input PacketBus_d8::head_t hdr') && open.includes('output PacketBus_d8::kind_e kind_q') &&
    open.includes('input PacketBus_d8::word_t in_word'), open)
  const closed = squash(manifest.contracts[0].sv)
  check('Test 7: a loop closed into an enum input is cast to its type',
    closed.includes('PacketBus_d8::kind_e contract_from;') && closed.includes("assign contract_from=PacketBus_d8::kind_e'({kind_q[0],kind[0]});"), closed)
  check('Test 7: a loop closed into a typed interface signal is cast to its type',
    squash(manifest.contracts[1].sv).includes("assign in_bus.word=PacketBus_d8::word_t'({"), squash(manifest.contracts[1].sv))
  if (verilator) {
    const run = spawnSync('node', [`${TSSV_ROOT}/scripts/check-port-contracts.mjs`, dir], { encoding: 'utf8' })
    check('Test 7: check-port-contracts passes the three contracts on typed ports', run.status === 0 && run.stdout.includes('3 passed, 0 failed'), `${run.stdout}${run.stderr}`)
    const bad = spawnSync('node', [`${TSSV_ROOT}/scripts/check-port-contracts.mjs`, `${dir}_broken`], { encoding: 'utf8' })
    check('Test 7: check-port-contracts finds the loop through a typed port', bad.status === 1 && bad.stderr.includes('FAIL: TypedLoop: no combinational path from hdr[0] to hdr_o[0]: broken'), `${bad.stdout}${bad.stderr}`)
  } else {
    console.log('SKIP: Test 7: check-port-contracts (verilator not found)')
  }
  rmSync(`${dir}_broken`, { recursive: true, force: true })
}

// ---- Test 9: arithmetic outputs --------------------------------------------------------------
// Arithmetic results into a union and a struct, which take them as bits
class StructSum extends Module {
  static takesName = true
  constructor () {
    super({ name: 'StructSum' }, {
      a: { direction: 'input', width: 16 },
      sum_o: { direction: 'output', type: word },
      hdr_o: { direction: 'output', type: head }
    })
    this.addAdder({ a: 'a', b: 1n, result: 'sum_o' })
    this.addSaturate({ in: 'a', out: 'hdr_o' })
  }
}
{
  const into = (build: (m: Module) => void): string => thrown(() => {
    const m = new Module({ name: 'BadArith' }, { a: { direction: 'input', width: 2 }, s: { direction: 'input', width: 4, isSigned: true }, k: { direction: 'output', type: kind }, hdr: { direction: 'output', type: head } })
    m.addConstSignal('c', 1n, false, 4)
    build(m)
  })
  const builders: Array<[string, (m: Module, out: string) => void]> = [
    ['addAdder', (m, out) => { m.addAdder({ a: 'a', b: 1n, result: out }) }],
    ['addSubtractor', (m, out) => { m.addSubtractor({ a: 'a', b: 1n, result: out }) }],
    ['addMultiplier', (m, out) => { m.addMultiplier({ a: 'a', b: 1n, result: out }) }],
    ['addRound', (m, out) => { m.addRound({ in: 'a', out, rShift: 1 }) }],
    ['addSaturate', (m, out) => { m.addSaturate({ in: 'a', out }) }]
  ]
  for (const [name, build] of builders) {
    for (const enumOut of ['k', 'hdr.kind']) {
      const msg = into(m => { build(m, enumOut) })
      check(`Test 9: ${name}() into enum ${enumOut} throws`, msg === `${name}(${enumOut}): ${enumOut} is an enum, of type PacketBus_d8::kind_e, which takes no arithmetic result: use a plain signal, and cast it to the type with addAssign()`, msg)
    }
    const msg = into(m => { build(m, 'c') })
    check(`Test 9: ${name}() into a constant throws`, msg === `${name}(c): c is a constant, so nothing can drive it`, msg)
  }
  const signed = into(m => { m.addAdder({ a: 's', b: 1n, result: 'hdr' }) })
  check('Test 9: a signed sum into a struct throws at the call, with advice that a typed signal can follow',
    signed === "hdr is of type PacketBus_d8::head_t, which can't hold a signed result: use a plain signed signal, and cast it to the type with addAssign()", signed)
  toLint.push(new StructSum())
}

// ---- Test 8: lint ----------------------------------------------------------------------------
if (verilator) {
  const lint = (label: string, top: string, args: string[]): void => {
    const run = spawnSync('verilator', ['--lint-only', '-Wall', WAIVERS, '--top-module', top, ...args], { encoding: 'utf8' })
    check(label, run.status === 0, `${run.stdout}${run.stderr}`)
  }
  // Each module lints inside the tests' lint wrapper, which brings out its typed ports with their
  // types, and drives an interface port's typed signals
  for (const m of toLint) {
    const dir = `${OUT}/${m.name}`
    mkdirSync(dir, { recursive: true })
    writeLintWrapped(m, dir, 'test_typedValues')
    lint(`Test 8: ${m.name} lints under -Wall in its lint wrapper`, `${m.name}_lint_top`, ['+define+USE_INCLUDES', `+incdir+${dir}`, `${dir}/${m.name}_lint_top.sv`])
  }
  lint('Test 8: TypedStub\'s null view lints under -Wall', 'TypedStub', ['+define+USE_INCLUDES', `+incdir+${GEN_DIR}`, `${NULL_DIR}/TypedStub.sv`])
} else {
  console.log('SKIP: Test 8: lint (verilator not found)')
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
