/**
 * Self-checking test of scoped views: Module.inView(), Module.views(), Module.defineView(),
 * Module.defineBuild() and the null view (Module.setNullView()). doc/framework/concepts.md §9.
 *
 * ViewTop is shaped like #232's harness: a simulation-only check whose `fail` is tied to 0 in every
 * other build, a vendor view with a view nested in it, and RTL for either of two vendors.
 *
 * Test 1: ViewTop lints clean under -Wall with each set of views defined, and with none, and
 *         ViewTop.views.json lists the sets CI lints it with
 * Test 2: what the SV looks like: one `ifdef chain per group, the OR list repeated, a register in
 *         a view in an always_ff of its own, a file reached only through views included under them
 * Test 3: a build without TSSV_SIM never reads the simulation-only check's file
 * Test 4: activeViews, and the errors: a signal used outside its view, a port in a view, a
 *         name declared in two branches, the same operation in two scopes
 * Test 5: a view with lint off (#232): a module reached only through it is written unchecked,
 *         with the unchecked marker, and the same module reached from the top level throws
 * Test 6: the null view: Heavy's stub, and both ways a build picks it up in place of Heavy;
 *         MemoryServer's, whose interface port's outputs are tied through its modport
 * Test 7: the view examples under doc/examples/core/ (`npm run docs:examples`) lint clean with
 *         each set of their views defined, and with none
 * Test 8: named builds: a build's set is checked, and its error names the build, and
 *         views.json lists it; a set that compiles the same RTL as one already checked isn't
 *         checked again; a build with an unlinted view isn't checked; defineBuild()'s argument
 *         errors
 */
import { Module, Expr, TSSV_ROOT, type NamedParameters, type ViewCondition } from 'tssv/lib/core/TSSV'
import { Memory } from 'tssv/lib/interfaces/Memory'
import { writeLintFilelist } from 'tssv/test/models/lintFilelist'
import { existsSync, readdirSync, readFileSync, rmSync } from 'fs'
import { spawnSync } from 'child_process'

const OUT = 'sv-examples/Core/views'
// A stale file from an earlier run would otherwise be linted with the new ones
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

function errorOf (build: () => void): string {
  try {
    build()
  } catch (e) {
    return (e as Error).message
  }
  return ''
}

const CLK = { direction: 'input', isClock: 'posedge' } as const
const RST = { direction: 'input', isReset: 'lowasync' } as const
const BYTE_IN = { direction: 'input', width: 8 } as const
const BYTE_OUT = { direction: 'output', width: 8 } as const

// The simulation-only view, as #232 uses it: its RTL isn't linted
Module.defineView('TSSV_SIM', { lint: false })

/** Flags a value above a limit, a cycle later: the kind of check #232 keeps out of synthesis */
class RangeCheck extends Module {
  static takesName = true
  constructor (params: NamedParameters & { name: string }) {
    super(params)
    this.IOs = { clk: CLK, rst_b: RST, value: BYTE_IN, limit: BYTE_IN, fail: { direction: 'output' } }
    this.addSignal('over', {})
    this.addAssign({ in: new Expr('value > limit'), out: 'over' })
    this.addRegister({ d: 'over', clk: 'clk', reset: 'rst_b', q: 'fail' })
  }
}

const views: Record<string, readonly ViewCondition[]> = {}

class ViewTop extends Module {
  static takesName = true
  constructor () {
    super({ name: 'ViewTop' })
    this.IOs = { clk: CLK, rst_b: RST, d: BYTE_IN, q: BYTE_OUT, x_q: BYTE_OUT, fail: { direction: 'output' }, over: { direction: 'output' } }
    views.top = this.activeViews
    this.addRegister({ d: 'd', clk: 'clk', reset: 'rst_b', q: 'q' })
    // A simulation-only check; every other build ties its fail off
    this.views({
      TSSV_SIM: () => {
        this.addSignal('chk_fail', {})
        this.addSubmodule('u_chk', new RangeCheck({ name: 'SimRangeCheck' }),
          { clk: 'clk', rst_b: 'rst_b', value: 'q', limit: 200n, fail: 'chk_fail' }, false)
        this.addAssign({ in: new Expr('chk_fail'), out: 'fail' })
      },
      default: () => {
        this.addAssign({ in: new Expr("1'b0"), out: 'fail' })
      }
    })
    // The constant the check declared (200), used at the top level too: it moves out of the view
    this.addSubmodule('u_over', new RangeCheck({ name: 'RangeCheck' }),
      { clk: 'clk', rst_b: 'rst_b', value: 'd', limit: 200n, fail: 'over' }, false)
    // A vendor view with a view nested in it; its register shares the top level's clock and reset
    this.views({
      TSSV_XILINX: () => {
        this.addSignal('x_d', { width: 8 })
        this.addAssign({ in: new Expr('~d'), out: 'x_d' })
        this.addSignal('x_stage', { width: 8 })
        this.addRegister({ d: 'x_d', clk: 'clk', reset: 'rst_b', q: 'x_stage' })
        this.views({
          TSSV_ULTRASCALE: () => {
            views.nested = this.activeViews
            this.addRegister({ d: 'x_stage', clk: 'clk', reset: 'rst_b', q: 'x_q' })
          },
          default: () => {
            this.addAssign({ in: new Expr('x_stage'), out: 'x_q' })
          }
        })
      },
      default: () => {
        this.addAssign({ in: new Expr('d'), out: 'x_q' })
      }
    })
    // RTL for either vendor
    this.inView(['TSSV_XILINX', 'TSSV_ALTERA'], () => {
      this.addSignal('unused_fpga_fail', {})
      this.addSubmodule('u_fpga_chk', new RangeCheck({ name: 'FpgaRangeCheck' }),
        { clk: 'clk', rst_b: 'rst_b', value: 'd', limit: 100n, fail: 'unused_fpga_fail' }, false)
    })
  }
}

const files = new ViewTop().writeSystemVerilogFiles(OUT)
const top = readFileSync(`${OUT}/ViewTop.sv`, 'utf8')

// ---- Test 1: each view lints clean --------------------------------------------------------
const probe = spawnSync('verilator', ['--version'], { encoding: 'utf8' })
const haveVerilator = probe.status === 0
const verilator = (args: string[]): { ok: boolean, out: string } => {
  const run = spawnSync('verilator', args, { encoding: 'utf8', maxBuffer: 1 << 26 })
  return { ok: run.status === 0, out: `${run.stdout}${run.stderr}` }
}
const lintArgs = ['--lint-only', '-Wall', `${TSSV_ROOT}/doc/rtl-style/sv-style/common_waivers.vlt`]
const defineArgs = (defines: string[]): string[] => defines.map(d => `+define+${d}`)
if (haveVerilator) {
  for (const defines of [[], ['TSSV_SIM'], ['TSSV_XILINX'], ['TSSV_XILINX', 'TSSV_ULTRASCALE'], ['TSSV_ALTERA'], ['TSSV_SIM', 'TSSV_XILINX']]) {
    const run = verilator([...lintArgs, '--top-module', 'ViewTop', '+define+USE_INCLUDES', ...defineArgs(defines), `+incdir+${OUT}`, `${OUT}/ViewTop.sv`])
    check(`ViewTop lints clean with ${defines.length === 0 ? 'no view' : defines.join(' and ')} defined`, run.ok, run.out)
  }
} else {
  console.log('SKIP: Verilator lints (verilator not found)')
}
// The sets CI lints ViewTop with besides none: each linted branch's. TSSV_SIM is unlinted
const manifest = JSON.parse(readFileSync(`${OUT}/ViewTop.views.json`, 'utf8'))
const wantManifest = { module: 'ViewTop', lint: [{ defines: ['TSSV_XILINX'] }, { defines: ['TSSV_XILINX', 'TSSV_ULTRASCALE'] }, { defines: ['TSSV_ALTERA'] }] }
check('ViewTop.views.json lists each linted branch\'s set, and not TSSV_SIM\'s',
  JSON.stringify(manifest) === JSON.stringify(wantManifest), JSON.stringify(manifest))
check('a module without views gets no views.json', !existsSync(`${OUT}/RangeCheck.views.json`))
const marker = "// tssv: unchecked: only views that aren't linted reach this module"
check('the module only TSSV_SIM reaches is marked unchecked, and the others aren\'t',
  readFileSync(`${OUT}/SimRangeCheck.sv`, 'utf8').split('\n').includes(marker) &&
    !readFileSync(`${OUT}/RangeCheck.sv`, 'utf8').includes(marker) && !readFileSync(`${OUT}/FpgaRangeCheck.sv`, 'utf8').includes(marker))

// ---- Test 2: the emitted SV ---------------------------------------------------------------
// Lines of the file, each trimmed, to compare runs of them
const lines = top.split('\n').map(l => l.trim())
const run = (...want: string[]): boolean => lines.some((_, i) => want.every((w, k) => lines[i + k] === w))
check('the simulation-only group is one `ifdef / `else chain', run('`ifdef TSSV_SIM') && lines.includes('`else') && lines.includes('`endif'))
check('the OR list repeats its RTL under `ifdef TSSV_XILINX / `elsif TSSV_ALTERA',
  lines.filter(l => l.startsWith('FpgaRangeCheck u_fpga_chk')).length === 2 && lines.includes('`elsif TSSV_ALTERA'), top)
check('a register in a view gets an always_ff of its own: three blocks for three scopes',
  lines.filter(l => l.startsWith('always_ff')).length === 3, top)
check('a file reached only through a view is included under it',
  run('`ifdef TSSV_SIM', '`include "SimRangeCheck.sv"', '`endif') &&
    run('`ifdef TSSV_XILINX', '`include "FpgaRangeCheck.sv"', '`elsif TSSV_ALTERA', '`include "FpgaRangeCheck.sv"', '`endif'), top)
const at = lines.indexOf('`include "RangeCheck.sv"')
// The line before it isn't a view's directive: `ifdef, `elsif, `ifndef or `else, then a TSSV_ macro
check('a file reached from the top level is included unconditionally',
  at > 0 && !/^`(ifdef|elsif|ifndef|else) TSSV_/.test(lines[at - 1] ?? ''), top)
// The module's text, after the include block, so the first `ifdef TSSV_SIM there is the view's
const definition = top.slice(top.indexOf('module ViewTop'))
check('a constant first declared in a view moves out to the top level when the top level uses it too',
  definition.split("8'd200").length === 2 && definition.indexOf("8'd200") < definition.indexOf('`ifdef TSSV_SIM'), top)
check('every module is written', ['ViewTop', 'RangeCheck', 'SimRangeCheck', 'FpgaRangeCheck'].every(n => files.includes(`${OUT}/${n}.sv`)), files.join(', '))

// Two views beside each other that bind the same constant each get a copy of their own: one
// shared at the top level would be unused, and fail -Wall, in a build that defines neither
class Siblings extends Module {
  static takesName = true
  constructor () {
    super({ name: 'Siblings' })
    this.IOs = { clk: CLK, rst_b: RST, d: BYTE_IN, y: { direction: 'output' } }
    const bind = (limit: bigint | string): Record<string, string | bigint> => ({ clk: 'clk', rst_b: 'rst_b', value: 'd', limit, fail: 'y' })
    this.views({
      TSSV_XILINX: () => { this.addSubmodule('u_x', new RangeCheck({ name: 'RangeCheck' }), bind(50n), false) },
      TSSV_ALTERA: () => { this.addSubmodule('u_a', new RangeCheck({ name: 'RangeCheck' }), bind(50n), false) },
      default: () => { this.addSubmodule('u_d', new RangeCheck({ name: 'RangeCheck' }), bind('d'), false) }
    })
  }
}
new Siblings().writeSystemVerilogFiles(`${OUT}/siblings`)
const siblings = readFileSync(`${OUT}/siblings/Siblings.sv`, 'utf8')
check('views beside each other declare their own copies of a constant',
  siblings.includes("const_w8u50 = 8'd50") && siblings.includes("const_w8u50_v2 = 8'd50") &&
    siblings.indexOf('const_w8u50') > siblings.indexOf('`ifdef TSSV_XILINX', siblings.indexOf('module Siblings')), siblings)
if (haveVerilator) {
  for (const defines of [[], ['TSSV_XILINX'], ['TSSV_ALTERA']]) {
    const lint = verilator([...lintArgs, '--top-module', 'Siblings', '+define+USE_INCLUDES', ...defineArgs(defines), `+incdir+${OUT}/siblings`, `${OUT}/siblings/Siblings.sv`])
    check(`Siblings lints clean with ${defines.length === 0 ? 'no view' : defines.join(' and ')} defined`, lint.ok, lint.out)
  }
}

// ---- Test 3: a build without TSSV_SIM never reads the check -------------------------------
if (haveVerilator) {
  const pre = (defines: string[]): string => verilator(['-E', '+define+USE_INCLUDES', ...defineArgs(defines), `+incdir+${OUT}`, `${OUT}/ViewTop.sv`]).out
  check('a build without TSSV_SIM never reads SimRangeCheck.sv', !pre([]).includes('SimRangeCheck.sv'))
  check('a build with TSSV_SIM reads it', pre(['TSSV_SIM']).includes('SimRangeCheck.sv'))
}

// ---- Test 4: activeViews and the scope errors ---------------------------------------------
check('activeViews is empty at the top level', JSON.stringify(views.top) === '[]', JSON.stringify(views.top))
check('activeViews lists the nested views, outermost first',
  JSON.stringify(views.nested) === JSON.stringify([{ anyOf: ['TSSV_XILINX'] }, { anyOf: ['TSSV_ULTRASCALE'] }]), JSON.stringify(views.nested))

class Leaky extends Module {
  static takesName = true
  constructor (use: 'top' | 'sibling') {
    super({ name: 'Leaky' })
    this.IOs = { a: { direction: 'input' }, y: { direction: 'output' } }
    this.views({
      TSSV_SIM: () => { this.addSignal('sim_only', {}) },
      TSSV_XILINX: () => { if (use === 'sibling') this.addAssign({ in: new Expr('a'), out: 'sim_only' }) }
    })
    if (use === 'top') this.addAssign({ in: new Expr('a'), out: 'sim_only' })
  }
}
const leakTop = errorOf(() => new Leaky('top'))
check('a signal declared in a view and used outside it throws', leakTop.includes('signal sim_only is declared in view TSSV_SIM') && leakTop.includes('outside it'), leakTop)
const leakSibling = errorOf(() => new Leaky('sibling'))
check('a signal declared in a view and used in a sibling view throws', leakSibling.includes('in view TSSV_XILINX'), leakSibling)
const portError = errorOf(() => {
  const m = new Module({ name: 'PortInView' })
  m.inView(['TSSV_SIM'], () => { m.addInterface('mem', new Memory({ type: 'rd_only' }, 'inward')) })
})
check('an interface port declared in a view throws', portError.includes("interface port mem can't be declared in a view"), portError)
check('a bad view name throws', errorOf(() => { new Module({ name: 'BadView' }).inView(['NOT-A-MACRO'], () => {}) }).includes('not a legal macro name'))
// Names are unique across a module's views, sibling branches included
const UNIQUE = "a name is unique across a module's views, even in branches that are never compiled together (doc/framework/concepts.md §9)"
const siblingInstance = errorOf(() => {
  const ram = new Module({ name: 'Ram' }, { d: BYTE_IN, q: BYTE_OUT })
  ram.addAssign({ in: new Expr('d'), out: 'q' })
  const m = new Module({ name: 'SiblingInstance' }, { d: BYTE_IN, q: BYTE_OUT })
  m.views({
    TSSV_XILINX: () => { m.addSubmodule('u_ram', ram, { d: 'd', q: 'q' }) },
    default: () => { m.addSubmodule('u_ram', ram, { d: 'd', q: 'q' }) }
  })
})
check('an instance name in two sibling branches throws, saying names are unique across views',
  siblingInstance === `submodule with instance name u_ram already exists: ${UNIQUE}`, siblingInstance)
const siblingSignal = errorOf(() => {
  const m = new Module({ name: 'SiblingSignal' }, { d: BYTE_IN, q: BYTE_OUT })
  m.views({ TSSV_XILINX: () => { m.addSignal('t', {}) }, default: () => { m.addSignal('t', {}) } })
})
check('a signal name in two sibling branches throws, saying names are unique across views',
  siblingSignal === `t signal already exists: ${UNIQUE}`, siblingSignal)
const topSignal = errorOf(() => {
  const m = new Module({ name: 'TopSignal' }, { d: BYTE_IN, q: BYTE_OUT })
  m.addSignal('t', {})
  m.addSignal('t', {})
})
check('a name declared twice outside views keeps its message', topSignal === 't signal already exists', topSignal)
// An auto-named operation result, declared at the top level, then again in a view
const operationTwice = errorOf(() => {
  const m = new Module({ name: 'OperationTwice' }, { d: BYTE_IN, e: BYTE_IN })
  m.addAdder({ a: 'd', b: 'e' })
  m.inView(['TSSV_XILINX'], () => { m.addAdder({ a: 'd', b: 'e' }) })
})
check('the same operation at the top level and in a view throws, rather than moving its result into the view',
  operationTwice.endsWith(`signal already exists: ${UNIQUE}`), operationTwice)

// ---- Test 5: a view with lint off ---------------------------------------------------------
/** A check with a flop and no reset: it breaks RST-5, which a simulation-only view doesn't mind */
class SloppyCheck extends Module {
  static takesName = true
  constructor () {
    super({ name: 'SloppyCheck' })
    this.IOs = { clk: CLK, value: BYTE_IN, seen: { direction: 'output', width: 8 } }
    this.addRegister({ d: 'value', clk: 'clk', q: 'seen' })
  }
}
class SimOnlyTop extends Module {
  static takesName = true
  constructor (simOnly: boolean) {
    super({ name: 'SimOnlyTop' })
    this.IOs = { clk: CLK, rst_b: RST, d: BYTE_IN, q: BYTE_OUT }
    const instantiate = (): void => { this.addSubmodule('u_sloppy', new SloppyCheck(), { clk: 'clk', value: 'd', seen: 'q' }, false) }
    if (simOnly) {
      this.views({ TSSV_SIM: instantiate, default: () => { this.addRegister({ d: 'd', clk: 'clk', reset: 'rst_b', q: 'q' }) } })
    } else {
      instantiate()
    }
  }
}
const simOnlyError = errorOf(() => new SimOnlyTop(true).writeSystemVerilogFiles(`${OUT}/sim_only`))
check('a module reached only through a view with lint off is written without the SV-guide check', simOnlyError === '', simOnlyError)
check('it carries the unchecked marker', readFileSync(`${OUT}/sim_only/SloppyCheck.sv`, 'utf8').split('\n').includes(marker))
const checkedError = errorOf(() => new SimOnlyTop(false).writeSystemVerilogFiles(`${OUT}/errors/checked`))
check('the same module reached from the top level is checked, and fails RST-5', checkedError.includes('SloppyCheck') && checkedError.includes('RST-5'), checkedError)
// A linted view is checked with its macro defined, and the error names the macro
class XilinxNoReset extends Module {
  static takesName = true
  constructor () {
    super({ name: 'XilinxNoReset' })
    this.IOs = { clk: CLK, rst_b: RST, d: BYTE_IN, q: BYTE_OUT }
    this.views({
      TSSV_XILINX: () => { this.addRegister({ d: 'd', clk: 'clk', q: 'q' }) },
      default: () => { this.addRegister({ d: 'd', clk: 'clk', reset: 'rst_b', q: 'q' }) }
    })
  }
}
const viewError = errorOf(() => new XilinxNoReset().writeSystemVerilogFiles(`${OUT}/errors/view`))
check('a linted view that breaks the SV guide throws, naming its macro',
  viewError.includes('RST-5') && viewError.endsWith('(with TSSV_XILINX defined)'), viewError)
if (haveVerilator) {
  const run = verilator([...lintArgs, '--top-module', 'SimOnlyTop', '+define+USE_INCLUDES', `+incdir+${OUT}/sim_only`, `${OUT}/sim_only/SimOnlyTop.sv`])
  check('SimOnlyTop\'s synthesizable view lints clean without reading SloppyCheck.sv', run.ok, run.out)
}

// ---- Test 6: the null view ----------------------------------------------------------------
class HeavyLeaf extends Module {
  static takesName = true
  constructor () {
    super({ name: 'HeavyLeaf' })
    this.IOs = { clk: CLK, rst_b: RST, d: BYTE_IN, q: BYTE_OUT }
    this.addRegister({ d: 'd', clk: 'clk', reset: 'rst_b', q: 'q' })
  }
}
class Heavy extends Module {
  static takesName = true
  constructor () {
    super({ name: 'Heavy' })
    this.IOs = { clk: CLK, rst_b: RST, d: BYTE_IN, q: BYTE_OUT, ready: { direction: 'output' } }
    this.addSignal('mid', { width: 8 })
    this.addSubmodule('u_leaf', new HeavyLeaf(), { clk: 'clk', rst_b: 'rst_b', d: 'd', q: 'mid' }, false)
    this.addSubmodule('u_leaf2', new HeavyLeaf(), { clk: 'clk', rst_b: 'rst_b', d: 'mid', q: 'q' }, false)
    this.addConstSignal('one', 1n)
    this.addAssign({ in: new Expr('one'), out: 'ready' })
    this.setNullView({ ties: { ready: 1n } })
  }
}
class NullTop extends Module {
  static takesName = true
  constructor () {
    super({ name: 'NullTop' })
    this.IOs = { clk: CLK, rst_b: RST, d: BYTE_IN, q: BYTE_OUT, ready: { direction: 'output' } }
    this.addSubmodule('u_heavy', new Heavy(), {}, true)
  }
}
const GEN = `${OUT}/null_view/gen`
const NULL = `${OUT}/null_view/null`
const genFiles = new NullTop().writeSystemVerilogFiles(GEN, { nullViewDir: NULL })
const stub = existsSync(`${NULL}/Heavy.sv`) ? readFileSync(`${NULL}/Heavy.sv`, 'utf8') : ''
check('the null view is written for Heavy only', readdirSync(NULL).join(', ') === 'Heavy.sv', readdirSync(NULL).join(', '))
// The stub after its generated header: drops the comment lines at the start (each `//` to the
// end of its line)
const stubBody = stub.replace(/^(\/\/.*\n)+/, '')
check('the null view has the generated header and Heavy\'s guard, ties its outputs and includes nothing',
  stub.startsWith('// Generated by TSSV.') && stubBody.startsWith('`ifndef DEF__Heavy__\n`define DEF__Heavy__\n') &&
    stub.includes("assign ready = 1'd1;") && stub.includes("assign q = '0;") && !stub.includes('`include'), stub)
check('setNullView throws for a tie that names no output',
  errorOf(() => { new Heavy().setNullView({ ties: { d: 1n } }) }).includes('d is not an output port'))

if (haveVerilator) {
  const stubLint = verilator([...lintArgs, '--top-module', 'Heavy', `${NULL}/Heavy.sv`])
  check('the null view lints clean on its own', stubLint.ok, stubLint.out)
  // Which definitions a build compiles, from Verilator's preprocessed output: the stub's
  // unused_inputs sink, the real Heavy's u_leaf instance, and HeavyLeaf's module
  const reads = (args: string[]): { stub: boolean, real: boolean, leaf: boolean } => {
    const text = verilator(['-E', ...args]).out
    return { stub: text.includes('assign unused_inputs'), real: text.includes('u_leaf'), leaf: text.includes('module HeavyLeaf') }
  }
  // Each route compiles the stub in place of Heavy. With USE_INCLUDES nothing below Heavy is read;
  // without it every file is named, so HeavyLeaf is read but nothing instantiates it.
  const routes: Array<{ label: string, args: string[], leaf: boolean }> = [
    { label: '+incdir+ route: the null folder ahead of the generated one', leaf: false, args: ['+define+USE_INCLUDES', `+incdir+${NULL}`, `+incdir+${GEN}`, `${GEN}/NullTop.sv`] },
    { label: 'read-first route with USE_INCLUDES: the stub named before the top', leaf: false, args: ['+define+USE_INCLUDES', `+incdir+${GEN}`, `${NULL}/Heavy.sv`, `${GEN}/NullTop.sv`] },
    { label: 'read-first route without USE_INCLUDES: the stub named before every file', leaf: true, args: [`${NULL}/Heavy.sv`, ...genFiles] }
  ]
  for (const { label, args, leaf } of routes) {
    const r = reads(args)
    check(`${label}: compiles the stub, not the real Heavy${leaf ? '' : ', and reads nothing below it'}`,
      r.stub && !r.real && r.leaf === leaf, JSON.stringify(r))
    const lint = verilator([...lintArgs, '--top-module', 'NullTop', ...args])
    check(`${label}: lints clean`, lint.ok, lint.out)
  }
  // The reverse order on the include path picks the real Heavy: the order is what selects
  const reverse = reads(['+define+USE_INCLUDES', `+incdir+${GEN}`, `+incdir+${NULL}`, `${GEN}/NullTop.sv`])
  check('the generated folder ahead of the null one compiles the real Heavy', !reverse.stub && reverse.real && reverse.leaf, JSON.stringify(reverse))
}

// A null view with an interface port: MemoryServer serves a read-only memory bus. Its stub ties
// the modport's outputs, READY to 1 and DATA_RD to 0, and gathers its inputs
const ROM_BUS = { type: 'rd_only' } as const
class MemoryServer extends Module {
  static takesName = true
  constructor (ties: Record<string, bigint> = { 'mem.READY': 1n }) {
    super({ name: 'MemoryServer' })
    this.IOs = { clk: CLK, rst_b: RST }
    this.setNullView({ ties })
    this.addInterface('mem', new Memory(ROM_BUS, 'inward'))
    this.addRegister({ d: 'mem.ADDR', clk: 'clk', reset: 'rst_b', en: 'mem.RE', q: 'mem.DATA_RD' })
    this.addAssign({ in: new Expr("1'b1"), out: 'mem.READY' })
  }
}
/** Reads MemoryServer through a local bus */
class MemoryTop extends Module {
  static takesName = true
  constructor () {
    super({ name: 'MemoryTop' })
    this.IOs = {
      clk: CLK,
      rst_b: RST,
      re: { direction: 'input' },
      addr: { direction: 'input', width: 32 },
      data: { direction: 'output', width: 32 },
      ready: { direction: 'output' }
    }
    this.addInterface('bus', new Memory(ROM_BUS))
    this.addSubmodule('u_server', new MemoryServer(), { clk: 'clk', rst_b: 'rst_b', mem: 'bus' }, false)
    this.addAssign({ in: new Expr('addr'), out: 'bus.ADDR' })
    this.addAssign({ in: new Expr('re'), out: 'bus.RE' })
    this.addAssign({ in: new Expr('bus.DATA_RD'), out: 'data' })
    this.addAssign({ in: new Expr('bus.READY'), out: 'ready' })
  }
}
const MEM_GEN = `${OUT}/null_view_interface/gen`
const MEM_NULL = `${OUT}/null_view_interface/null`
const memFiles = new MemoryTop().writeSystemVerilogFiles(MEM_GEN, { nullViewDir: MEM_NULL })
// The stub has an interface port, so it can't be linted on its own, and it includes the
// interface's file from gen/. CI lints it through this filelist instead: the read-first route,
// with gen/ on the include path. The filelist names both files, so neither is a lint top of its
// own; the real build's lint is below
writeLintFilelist(`${OUT}/null_view_interface`, 'MemoryTop', ['null/MemoryServer.sv', 'gen/MemoryTop.sv'], 'ts/test/test_views.ts', ['gen'])
const memStub = readFileSync(`${MEM_NULL}/MemoryServer.sv`, 'utf8')
// The sink: the plain inputs, then the modport's
const memSink = "&{1'b0, clk, rst_b, mem.ADDR, mem.RE, 1'b0}"
// Each include line's file: `include "<file>", capturing <file>
const includeLine = /`include "([^"]+)"/g
check('a null view with an interface port declares it through its modport, ties its outputs and gathers its inputs',
  memStub.includes('memory_rd_only_32_32_intf.inward mem') && memStub.includes("assign mem.READY = 1'd1;") &&
    memStub.includes("assign mem.DATA_RD = '0;") && memStub.includes(memSink), memStub)
check('it includes its interface\'s file, and nothing else',
  [...memStub.matchAll(includeLine)].map(m => m[1]).join(', ') === 'memory_rd_only_32_32.sv', memStub)
check('a tie on an interface signal that isn\'t an output throws when the null view is written',
  errorOf(() => { new MemoryServer({ 'mem.ADDR': 1n }).writeSystemVerilogFiles(`${OUT}/errors/null_tie`, { nullViewDir: `${OUT}/errors/null_tie_null` }) })
    .includes('MemoryServer: null view: mem.ADDR is not an output signal of an interface port'))
if (haveVerilator) {
  const memReads = (args: string[]): { stub: boolean, real: boolean } => {
    const text = verilator(['-E', ...args]).out
    return { stub: text.includes('assign unused_inputs'), real: text.includes('mem.DATA_RD <=') }
  }
  const memRoutes: Array<{ label: string, args: string[] }> = [
    { label: '+incdir+ route', args: ['+define+USE_INCLUDES', `+incdir+${MEM_NULL}`, `+incdir+${MEM_GEN}`, `${MEM_GEN}/MemoryTop.sv`] },
    { label: 'read-first route with USE_INCLUDES', args: ['+define+USE_INCLUDES', `+incdir+${MEM_GEN}`, `${MEM_NULL}/MemoryServer.sv`, `${MEM_GEN}/MemoryTop.sv`] },
    { label: 'read-first route without USE_INCLUDES', args: [`${MEM_NULL}/MemoryServer.sv`, ...memFiles] }
  ]
  const realLint = verilator([...lintArgs, '--top-module', 'MemoryTop', '+define+USE_INCLUDES', `+incdir+${MEM_GEN}`, `${MEM_GEN}/MemoryTop.sv`])
  check('MemoryTop with the real MemoryServer lints clean', realLint.ok, realLint.out)
  const filelistLint = verilator([...lintArgs, '-F', `${OUT}/null_view_interface/MemoryTop.f`])
  check('the filelist CI lints MemoryTop\'s null view through lints clean', filelistLint.ok, filelistLint.out)
  for (const { label, args } of memRoutes) {
    const r = memReads(args)
    check(`interface null view, ${label}: compiles the stub, not the real MemoryServer`, r.stub && !r.real, JSON.stringify(r))
    const lint = verilator([...lintArgs, '--top-module', 'MemoryTop', ...args])
    check(`interface null view, ${label}: lints clean`, lint.ok, lint.out)
  }
}

// ---- Test 7: the view examples lint clean -------------------------------------------------
// Each example's top, under doc/examples/core/<example>/, and the sets of views it is linted
// with besides none
const EXAMPLES: Array<{ example: string, top: string, sets: string[][] }> = [
  { example: 'inView', top: 'InViewExample', sets: [['TSSV_SIM']] },
  { example: 'inView', top: 'ViewListExample', sets: [['TSSV_SIM'], ['TSSV_FPV'], ['TSSV_SIM', 'TSSV_FPV']] },
  { example: 'inView', top: 'ViewRegistersExample', sets: [['TSSV_SIM']] },
  { example: 'inView', top: 'ViewLayoutExample', sets: [['TSSV_SIM'], ['TSSV_SIM', 'TSSV_TRACE']] },
  { example: 'views', top: 'ViewsExample', sets: [['TSSV_SIM']] },
  { example: 'views', top: 'ViewsNoDefaultExample', sets: [['TSSV_SIM'], ['TSSV_FPV'], ['TSSV_SIM', 'TSSV_FPV']] },
  { example: 'views', top: 'NestedViewsExample', sets: [['TSSV_XILINX'], ['TSSV_XILINX', 'TSSV_ULTRASCALE']] },
  { example: 'views', top: 'SharedConstantExample', sets: [['TSSV_SIM']] },
  { example: 'views', top: 'SiblingConstantExample', sets: [['TSSV_XILINX'], ['TSSV_ALTERA']] },
  { example: 'views', top: 'ViewIncludesExample', sets: [['TSSV_SIM'], ['TSSV_FPV'], ['TSSV_SIM', 'TSSV_FPV']] },
  { example: 'activeViews', top: 'ActiveViewsExample', sets: [['TSSV_SIM']] },
  { example: 'activeViews', top: 'ActiveViewsNestedExample', sets: [['TSSV_XILINX'], ['TSSV_XILINX', 'TSSV_ULTRASCALE']] },
  { example: 'defineView', top: 'DefineViewExample', sets: [['TSSV_SIM']] },
  { example: 'defineBuild', top: 'DefineBuildExample', sets: [['TSSV_XILINX'], ['TSSV_LOW_LATENCY'], ['TSSV_XILINX', 'TSSV_LOW_LATENCY']] },
  { example: 'setNullView', top: 'NullViewExample', sets: [] }
]
if (haveVerilator) {
  for (const { example, top, sets } of EXAMPLES) {
    const dir = `${TSSV_ROOT}/doc/examples/core/${example}`
    for (const defines of [[], ...sets]) {
      const lint = verilator([...lintArgs, '--top-module', top, '+define+USE_INCLUDES', ...defineArgs(defines), `+incdir+${dir}`, `${dir}/${top}.sv`])
      check(`example ${top} lints clean with ${defines.length === 0 ? 'no view' : defines.join(' and ')} defined`, lint.ok, lint.out)
    }
  }
  const nullStub = `${TSSV_ROOT}/doc/examples/core/setNullView/null/NullViewExample.sv`
  const stubLint = verilator([...lintArgs, '--top-module', 'NullViewExample', nullStub])
  check('example NullViewExample\'s null view lints clean', stubLint.ok, stubLint.out)
}

// ---- Test 8: named builds ------------------------------------------------------------------
// Builds are declared for every module, so this test comes last: the modules above were written
// before any build existed.
/**
 * A register stage, d_q to q, that a low-latency build drops, and an x_q output that a Xilinx
 * build registers. When `rst5` is set, raw text in the Xilinx view has a flop with no reset
 * (RST-5) that only a build with both macros compiles. Each view alone lints clean
 */
class LowLatencyStage extends Module {
  static takesName = true
  constructor (rst5: boolean) {
    super({ name: rst5 ? 'LowLatencyNoReset' : 'LowLatencyStage' })
    this.IOs = { clk: CLK, rst_b: RST, d: BYTE_IN, q: BYTE_OUT, x_q: BYTE_OUT }
    this.addSignal('d_q', { width: 8 })
    this.addRegister({ d: 'd', clk: 'clk', reset: 'rst_b', q: 'd_q' })
    this.views({
      TSSV_LOW_LATENCY: () => { this.addAssign({ in: new Expr('d_q'), out: 'q' }) },
      default: () => { this.addRegister({ d: 'd_q', clk: 'clk', reset: 'rst_b', q: 'q' }) }
    })
    this.views({
      TSSV_XILINX: () => {
        if (rst5) this.addBody('`ifdef TSSV_LOW_LATENCY\nalways_ff @(posedge clk) x_q <= d;\n`else\nassign x_q = ~d;\n`endif')
        else this.addRegister({ d: 'd', clk: 'clk', reset: 'rst_b', q: 'x_q' })
      },
      default: () => { this.addAssign({ in: new Expr('d'), out: 'x_q' }) }
    })
  }
}
check('without a build, a module is checked with each branch\'s set only',
  errorOf(() => new LowLatencyStage(true).writeSystemVerilogFiles(`${OUT}/builds/none`)) === '')
// A build with the simulation-only view isn't checked: TSSV_SIM is unlinted (Test 1)
Module.defineBuild('sim_fpga', ['TSSV_SIM', 'TSSV_XILINX', 'TSSV_LOW_LATENCY'])
check('a build that defines an unlinted view isn\'t checked',
  errorOf(() => new LowLatencyStage(true).writeSystemVerilogFiles(`${OUT}/builds/unlinted`)) === '')
Module.defineBuild('fpga_low_latency', ['TSSV_XILINX', 'TSSV_LOW_LATENCY'])
const buildError = errorOf(() => new LowLatencyStage(true).writeSystemVerilogFiles(`${OUT}/builds/errors`))
check('a build\'s set is checked, and its error names the build',
  buildError.includes('RST-5') && buildError.endsWith('(in build fpga_low_latency: TSSV_XILINX, TSSV_LOW_LATENCY defined)'), buildError)
new LowLatencyStage(false).writeSystemVerilogFiles(`${OUT}/builds/fpga_low_latency`)
const buildManifest = JSON.parse(readFileSync(`${OUT}/builds/fpga_low_latency/LowLatencyStage.views.json`, 'utf8'))
check('views.json lists the build, and not the build with an unlinted view',
  JSON.stringify(buildManifest.lint) === JSON.stringify([{ defines: ['TSSV_LOW_LATENCY'] }, { defines: ['TSSV_XILINX'] }, { defines: ['TSSV_XILINX', 'TSSV_LOW_LATENCY'], build: 'fpga_low_latency' }]),
  JSON.stringify(buildManifest))
if (haveVerilator) {
  const dir = `${OUT}/builds/fpga_low_latency`
  for (const defines of [[], ['TSSV_XILINX'], ['TSSV_LOW_LATENCY'], ['TSSV_XILINX', 'TSSV_LOW_LATENCY']]) {
    const run = verilator([...lintArgs, '--top-module', 'LowLatencyStage', '+define+USE_INCLUDES', ...defineArgs(defines), `+incdir+${dir}`, `${dir}/LowLatencyStage.sv`])
    check(`LowLatencyStage lints clean with ${defines.length === 0 ? 'no view' : defines.join(' and ')} defined`, run.ok, run.out)
  }
}
// XilinxNoReset (Test 5) uses TSSV_XILINX only, so fpga_low_latency compiles the same RTL in
// it as TSSV_XILINX alone, and isn't run again: the error still names the branch's set
Module.defineBuild('xilinx', ['TSSV_XILINX'])
const sameError = errorOf(() => new XilinxNoReset().writeSystemVerilogFiles(`${OUT}/builds/same`))
check('a set that compiles the same RTL as one already checked isn\'t checked again',
  sameError.endsWith('(with TSSV_XILINX defined)'), sameError)
check('defineBuild throws for a name that isn\'t an identifier',
  errorOf(() => { Module.defineBuild('fpga-low-latency', ['TSSV_XILINX']) }).includes('"fpga-low-latency" is not a legal build name'))
check('defineBuild throws for a build with no views',
  errorOf(() => { Module.defineBuild('empty', []) }).includes('build empty has no views'))
check('defineBuild throws for a view named twice',
  errorOf(() => { Module.defineBuild('twice', ['TSSV_XILINX', 'TSSV_XILINX']) }).includes('build twice names TSSV_XILINX twice'))
check('defineBuild throws for a name already defined with other views',
  errorOf(() => { Module.defineBuild('fpga_low_latency', ['TSSV_XILINX']) }).includes('build fpga_low_latency is already defined, as TSSV_XILINX, TSSV_LOW_LATENCY'))
check('defineBuild takes the same build again',
  errorOf(() => { Module.defineBuild('fpga_low_latency', ['TSSV_XILINX', 'TSSV_LOW_LATENCY']) }) === '')

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
