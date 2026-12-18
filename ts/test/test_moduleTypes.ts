/**
 * Self-checking test for a module's own types (#313, item 40 of #297; TSSV guide MOD-7): a type
 * that only the module's own logic uses, such as a state machine's state enum, added with
 * Module.addType(). The module writes it as a typedef after its localparams and before its
 * signals, and names it and its enum members bare. A port, an interface's signal or another
 * module with such a type throws, and so does a name that the type shares with a port, a signal,
 * an instance or a localparam.
 *
 * Test 1: addType()'s checks: the order rule, a type added twice, a type of an interface or of
 *         another module, two names that clash, the order kept, and the read-only `types`
 * Test 2: the state machine Pacer: its typedef sits after the localparams and before the signals;
 *         its signals, its register's reset, its typed constants and its mux's default name the
 *         type and its members bare; pack() and unpack() work on the type
 * Test 3: a type of the module's own that uses an interface's type names it in full, and the
 *         module's file includes the interface's
 * Test 4: the reset checks follow the members of a struct of the module's own: a reset of every
 *         field passes RST-5, one that misses a field fails
 * Test 5: a port, an interface's signal, or another module's signal or type, of a module's type
 *         throws (MOD-7)
 * Test 6: a type or an enum member named as a port, a signal, an interface instance or a
 *         localparam throws
 * Test 7: Verilator lints Pacer under -Wall, and a simulation walks its states: IDLE, RUN, DRAIN,
 *         and IDLE again
 */
import { Interface, Module, Expr, TSSV_ROOT, type IOSignals, type TSSVParameters } from 'tssv/lib/core/TSSV'
import { Enum, PackedStruct, type SVType } from 'tssv/lib/core/Types'
import { emittedFiles, moduleSV } from 'tssv/test/models/emitted'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { spawnSync } from 'child_process'

const OUT = 'sv-examples/test_moduleTypes'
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

// `sv` with each run of spaces made one, for checks that don't depend on Verible's alignment
const squash = (sv: string): string => sv.replace(/[ \t]+/g, ' ')

// ---- The designs --------------------------------------------------------------------------

// An interface that only holds a type, for a module's type to use
class KindBus extends Interface {
  static takesName = true
  constructor () {
    super('KindBus', { name: 'KindBus' })
    this.addType(new Enum('kind_e', 1, { READ: 0, WRITE: 1 }))
  }
}

interface PacerParameters extends TSSVParameters {
  /** the cycles it stays in RUN */
  depth?: number
}

// A state machine whose state type is its own: IDLE until go, then RUN for depth cycles, then one
// cycle of DRAIN. state_bits shows the state, or with peek the next one, through a mux
class Pacer extends Module {
  constructor (params: PacerParameters = {}) {
    const depth = params.depth ?? 4
    super({ depth }, {
      ...clkRst(),
      go: { direction: 'input' },
      peek: { direction: 'input' },
      busy: { direction: 'output' },
      state_bits: { direction: 'output', width: 2 }
    })
    const state = this.addType(new Enum('state_e', 2, { IDLE: 0, RUN: 1, DRAIN: 2 }))
    this.addConstSignal('LAST', BigInt(depth) - 1n, false, 8) // const logic [7:0] LAST = 8'd3;
    const start = this.addConstSignal('START', 1n, false, state) // const state_e START = RUN;
    const drain = this.addConstSignal(undefined, 2n, false, state) // const state_e const_DRAIN = DRAIN;
    this.addSignal('state_q', { type: state })
    this.addSignal('state_nxt', { type: state })
    this.addSignal('shown', { type: state })
    this.addSignal('count_q', { width: 8 })
    this.addCombAlways({ outputs: ['state_nxt'] }, `
      begin : next_state
        state_nxt = state_q;
        case (state_q)
          IDLE: if (go) state_nxt = ${start.toString()};
          RUN: if (count_q == LAST) state_nxt = ${drain.toString()};
          default: state_nxt = IDLE;
        endcase
      end`)
    this.addRegister({ d: 'state_nxt', q: 'state_q', clk: 'clk', reset: 'rst_n' })
    this.addRegister({ d: new Expr("(state_q == RUN) ? count_q + 8'd1 : 8'd0"), q: 'count_q', clk: 'clk', reset: 'rst_n' })
    this.addMux({ in: ['state_q', 'state_nxt'], sel: 'peek', out: 'shown' })
    this.addAssign({ in: new Expr('state_q != IDLE'), out: 'busy' })
    this.addAssign({ in: new Expr('shown'), out: 'state_bits' })
  }
}

// A struct of the module's own that uses an interface's enum; its register is reset by the body
// given, field by field
class Pair extends Module {
  static takesName = true
  constructor (reset: string) {
    super({ name: 'Pair' }, { ...clkRst(), a: { direction: 'input', width: 4 }, k: { direction: 'input', type: new KindBus().types.kind_e }, y: { direction: 'output', width: 5 } })
    const kinds = new KindBus()
    const pair = this.addType(new PackedStruct('pair_t', [{ name: 'a', width: 4 }, { name: 'kind', type: kinds.types.kind_e }]))
    this.addSignal('pair_q', { type: pair })
    this.addSequentialAlways({ clk: 'clk', reset: 'rst_n', outputs: ['pair_q'] }, `
      begin : regs
        if (!rst_n) begin
          ${reset}
        end else begin
          pair_q.a <= a;
          pair_q.kind <= k;
        end
      end`)
    this.addAssign({ in: new Expr('pair_q'), out: 'y' })
  }
}

// ---- Test 1: addType()'s checks ----------------------------------------------------------------
{
  const m = new Module({ name: 'Adder' })
  const a = new Enum('a_e', 1, { X: 0, Y: 1 })
  throws('Test 1: a type is added after the types of its own that it uses',
    () => m.addType(new PackedStruct('s_t', [{ name: 'a', type: a }])),
    /^Adder: addType\(s_t\): type s_t uses a_e, which belongs to no interface or module yet: add a_e first$/)
  check('Test 1: addType() returns the type', m.addType(a) === a)
  throws('Test 1: a type is added once', () => m.addType(a), /^Adder: addType\(a_e\): type a_e is already added$/)
  m.addType(new PackedStruct('s_t', [{ name: 'a', type: a }]))
  check('Test 1: the types are kept in the order added, and named bare', Object.keys(m.types).join() === 'a_e,s_t' &&
    m.types.s_t.qualifiedName() === 's_t' && a.packageName() === undefined, Object.keys(m.types).join())
  throws('Test 1: two enums of one module may not share a member', () => m.addType(new Enum('b_e', 1, { X: 0 })),
    /^Adder: addType\(b_e\): a member of enum b_e and a member of enum a_e share the name X, which the module declares once$/)
  check('Test 1: a failed addType() adds nothing', Object.keys(m.types).join() === 'a_e,s_t', Object.keys(m.types).join())
  throws('Test 1: an interface\'s type belongs to it', () => m.addType(new KindBus().types.kind_e),
    /^Adder: addType\(kind_e\): type kind_e already belongs to KindBus$/)
  throws('Test 1: another module\'s type belongs to it', () => new Module({ name: 'Other' }).addType(a),
    /^Other: addType\(a_e\): type a_e already belongs to module Adder$/)
  throws('Test 1: types is read-only', () => { (m as unknown as { types: object }).types = {} }, /only a getter/)
}

// ---- Test 2: Pacer --------------------------------------------------------------------------
const pacer = new Pacer()
const pacerSV = squash(moduleSV(pacer))
{
  const at = (text: string): number => pacerSV.indexOf(text)
  check('Test 2: the typedef sits after the localparams and before the signals',
    at('localparam longint depth = 4;') >= 0 && at('localparam longint depth = 4;') < at('typedef enum logic [1:0]') &&
      at('} state_e;') < at('state_e state_q;'), pacerSV)
  check('Test 2: the enum is written whole, its members sized', /typedef enum logic \[1:0\] \{\s*IDLE = 2'd0,\s*RUN = 2'd1,\s*DRAIN = 2'd2\s*\} state_e;/.test(pacerSV), pacerSV)
  check('Test 2: signals of the type name it bare', pacerSV.includes('state_e state_q;') && pacerSV.includes('state_e state_nxt;'), pacerSV)
  check('Test 2: the register resets to a member by its bare name', pacerSV.includes('state_q <= IDLE;'), pacerSV)
  check('Test 2: typed constants name a member bare, and an unnamed one is const_<member>',
    pacerSV.includes('const state_e START = RUN;') && pacerSV.includes('const state_e const_DRAIN = DRAIN;'), pacerSV)
  check('Test 2: a plain named constant is a const logic', pacerSV.includes("const logic [7:0] LAST = 8'd3;"), pacerSV)
  check('Test 2: the mux casts its X default to the type', pacerSV.includes("default: shown = state_e'('x);"), pacerSV)
  check('Test 2: no package is named or included', !pacerSV.includes('::') && !pacerSV.includes('`include'), pacerSV)
  const state = pacer.types.state_e
  check('Test 2: pack() and unpack() work on a module\'s type', state.pack('DRAIN') === 2n && state.unpack(1n) === 'RUN')
  throws('Test 2: a reset value no member has throws, naming the type bare', () => {
    const m = new Module({ name: 'BadReset' }, clkRst())
    const t = m.addType(new Enum('mode_e', 2, { OFF: 0, ON: 1 }))
    m.addSignal('mode_q', { type: t })
    m.addSignal('mode_d', { type: t })
    m.addAssign({ in: new Expr('ON'), out: 'mode_d' })
    m.addRegister({ d: 'mode_d', q: 'mode_q', clk: 'clk', reset: 'rst_n', resetVal: 3n })
    return emittedFiles(m)
  }, /addRegister\(mode_q\): 3 is no member of mode_e; its members are OFF = 0, ON = 1/)
}

// ---- Test 3: a type of the module's own that uses an interface's -----------------------------
const pairResetAll = "pair_q.a <= '0; pair_q.kind <= KindBus::READ;"
{
  const files = emittedFiles(new Pair(pairResetAll))
  const sv = squash(files.get('Pair.sv') ?? '')
  check('Test 3: the struct names the interface\'s type in full', /typedef struct packed \{\s*logic \[3:0\] a;\s*KindBus::kind_e kind;\s*\} pair_t;/.test(sv), sv)
  check('Test 3: the module\'s file includes the interface\'s, which comes first', sv.includes('`include "KindBus.sv"') &&
    [...files.keys()].join(' ') === 'KindBus.sv Pair.sv', [...files.keys()].join(' '))
  // Only the type uses the interface's: no port or signal of its type, no usePackage()
  const holder = new Module({ name: 'Holder' }, { y: { direction: 'output', width: 5 } })
  const pair = holder.addType(new PackedStruct('pair_t', [{ name: 'a', width: 4 }, { name: 'kind', type: new KindBus().types.kind_e }]))
  holder.addSignal('p', { type: pair })
  holder.addAssign({ in: new Expr("'0"), out: 'p' })
  holder.addAssign({ in: new Expr('p'), out: 'y' })
  const holderFiles = emittedFiles(holder)
  check('Test 3: a type alone brings the interface\'s file in', (holderFiles.get('Holder.sv') ?? '').includes('`include "KindBus.sv"') &&
    holderFiles.has('KindBus.sv'), [...holderFiles.keys()].join(' '))
}

// ---- Test 4: the reset checks follow the members ---------------------------------------------
{
  const resetAll = thrown(() => emittedFiles(new Pair(pairResetAll)))
  check('Test 4: a struct of the module\'s own, reset field by field, passes RST-5', resetAll === '', resetAll)
  throws('Test 4: one whose reset misses a field fails RST-5', () => emittedFiles(new Pair("pair_q.a <= '0;")),
    /pair_q\.kind isn't assigned in the reset branch of rst_n \(RST-5/)
}

// ---- Test 5: only the module's own logic uses its type (MOD-7) --------------------------------
{
  const misuse = (owner: string): RegExp => new RegExp(`type state_e, which belongs to module ${owner}: only that module's own signals, ` +
    'constants and text can use it, not a port, an interface or another module \\(MOD-7\\)\\. Declare the type with an interface\'s addType\\(\\) instead')
  throws('Test 5: a port of the module\'s own type throws', () => {
    const m = new Module({ name: 'PortUser' })
    const t = m.addType(new Enum('state_e', 1, { IDLE: 0, RUN: 1 }))
    ;(m as unknown as { IOs: IOSignals }).IOs = { s: { direction: 'input', type: t } }
    return emittedFiles(m)
  }, new RegExp('^PortUser: port s has ' + misuse('PortUser').source))
  throws('Test 5: an interface\'s signal of a module\'s type throws', () => {
    const m = new Module({ name: 'SigOwner' })
    const t = m.addType(new Enum('state_e', 1, { IDLE: 0, RUN: 1 }))
    m.addInterface('w', new Interface('Wires', { name: 'Wires' }, undefined, { s: { type: t } }))
    return emittedFiles(m)
  }, new RegExp('^Wires: signal s has ' + misuse('SigOwner').source))
  const owner = new Module({ name: 'Owner' })
  const st = owner.addType(new Enum('state_e', 1, { IDLE: 0, RUN: 1 }))
  throws('Test 5: another module\'s signal of the type throws', () => {
    const other = new Module({ name: 'Other' })
    other.addSignal('s', { type: st })
    return emittedFiles(other)
  }, new RegExp('^Other: signal s has ' + misuse('Owner').source))
  throws('Test 5: another module\'s type that uses it throws', () => new Module({ name: 'Other' }).addType(new PackedStruct('x_t', [{ name: 's', type: st }])),
    new RegExp('^Other: addType\\(x_t\\): type x_t uses ' + misuse('Owner').source))
}

// ---- Test 6: names the module declares once --------------------------------------------------
{
  const clash = (m: Module, types: SVType[] = [new Enum('state_e', 1, { IDLE: 0, RUN: 1 })]): () => unknown => () => {
    for (const t of types) m.addType(t)
    return emittedFiles(m)
  }
  throws('Test 6: an enum member named as a port throws', clash(new Module({ name: 'C1' }, { IDLE: { direction: 'input' } })),
    /^C1: a member of enum state_e and a port share the name IDLE, which the module declares once\. Rename one of them$/)
  const c2 = new Module({ name: 'C2' })
  c2.addSignal('state_e', {})
  throws('Test 6: a type named as a signal throws', clash(c2), /^C2: type state_e and a signal share the name state_e, which the module declares once/)
  const c3 = new Module({ name: 'C3' })
  c3.addInterface('RUN', new Interface('Wires', { name: 'Wires' }, undefined, { s: { width: 1 } }))
  throws('Test 6: an enum member named as an interface instance throws', clash(c3), /^C3: a member of enum state_e and an interface instance share the name RUN/)
  throws('Test 6: a localparam named as an enum member throws', clash(new Module({ name: 'C4', RUN: 1 })),
    /^C4: parameter RUN is also the name of a member of enum state_e, so it can't be written as a localparam/)
}

// ---- Test 7: lint and simulate Pacer ---------------------------------------------------------
const verilator = spawnSync('verilator', ['--version'], { encoding: 'utf8' }).status === 0
if (verilator) {
  mkdirSync(OUT, { recursive: true })
  const dir = join(OUT, 'pacer')
  pacer.writeSystemVerilogFiles(dir)
  const lint = spawnSync('verilator', ['--lint-only', '-Wall', `${TSSV_ROOT}/doc/rtl-style/sv-style/common_waivers.vlt`,
    `+incdir+${dir}`, join(dir, `${pacer.name}.sv`)], { encoding: 'utf8' })
  check('Test 7: Verilator lints Pacer clean under -Wall', lint.status === 0, `${lint.stdout}${lint.stderr}`)

  // The states state_bits shows after reset, without repeats: IDLE, then go. The testbench and
  // its build go to a scratch folder: npm run check:generated-sv scans sv-examples/ for synthesizable SV
  const sim = mkdtempSync(join(tmpdir(), 'moduleTypes-'))
  writeFileSync(join(sim, 'tb.sv'), `module tb;
  logic clk = 1'b0;
  logic rst_n = 1'b0;
  logic go = 1'b0;
  logic busy;
  logic [1:0] state_bits;
  logic [1:0] last;
  ${pacer.name} dut (.clk(clk), .rst_n(rst_n), .go(go), .peek(1'b0), .busy(busy), .state_bits(state_bits));
  always #5 clk = ~clk;
  initial begin
    #12 rst_n = 1'b1;
    @(negedge clk);
    $display("state %0d", state_bits);
    last = state_bits;
    go = 1'b1;
    @(negedge clk) go = 1'b0;
    repeat (12) begin
      @(negedge clk);
      if (state_bits != last) $display("state %0d", state_bits);
      last = state_bits;
    end
    $finish;
  end
endmodule
`)
  const obj = join(sim, 'obj')
  try {
    const build = spawnSync('verilator', ['--binary', '-Wno-fatal', '--top-module', 'tb', '-Mdir', obj, `+incdir+${dir}`,
      join(dir, `${pacer.name}.sv`), join(sim, 'tb.sv')], { encoding: 'utf8' })
    if (build.status !== 0) {
      check('Test 7: the simulation builds', false, `${build.stdout}${build.stderr}`)
    } else {
      const run = spawnSync(join(obj, 'Vtb'), [], { encoding: 'utf8' })
      const states = run.stdout.split('\n').filter(l => l.startsWith('state ')).map(l => l.slice(6)).join(' ')
      check('Test 7: the simulation walks IDLE, RUN, DRAIN and IDLE again', states === '0 1 2 0', `states: ${states}\n${run.stdout}${run.stderr}`)
    }
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
} else {
  console.log('SKIP: Test 7, Verilator lint and simulation (verilator not found)')
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
