/**
 * Self-checking test for a module's parameters as localparams (#261, types-and-blasted-ports spec
 * §6, with the constant rules of §4.3). A module writes each parameter whose value is a whole
 * number, a bigint or a boolean as a localparam, at the top of its body, below the parameter
 * comment, inside an UNUSEDPARAM waiver with its reason. `static localparams` adds a string, an
 * array or a number that isn't whole, and leaves a parameter out. A parameter written may not take
 * the name of a port, a signal, an interface or submodule instance, or an SV keyword.
 *
 * Test 1: the localparams follow the parameter comment, sorted, in the waiver; `name` and a string
 *         aren't written; each value takes int unsigned, int, longint unsigned, longint,
 *         logic [N-1:0] or bit by the bits it needs, 32, 64 or a multiple of 64
 * Test 2: the type changes exactly at 32 and 64 bits, unsigned and signed
 * Test 3: a module whose only parameter is `name` writes no localparams and no waiver
 * Test 4: `add` writes a string, an array of numbers and a number that isn't whole; a subclass
 *         inherits the request
 * Test 5: `omit` leaves a number out, and wins over `add`
 * Test 6: `add` refuses an object, a string with a quote, and an empty array
 * Test 7: a parameter named as a port, a signal, an interface instance, a submodule instance or
 *         an SV keyword throws, naming the parameter and the clash; `omit` lifts it, and a string
 *         named `type`, not written, passes
 * Test 8: a module imported with addSystemVerilogSubmodule() is copied unchanged, and its
 *         instance still sets its SV parameters
 * Test 9: Verilator lints the module clean under -Wall, with the 32-, 64- and 128-bit constants
 *         used on ports of their width; without the waiver, it flags UNUSEDPARAM
 */
import { Interface, Module, Expr, TSSV_ROOT, type LocalparamRequest, type NamedParameters, type TSSVParameters } from 'tssv/lib/core/TSSV'
import { emittedFiles, moduleSV } from 'tssv/test/models/emitted'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { spawnSync } from 'child_process'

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

// The lines of `sv` from the waiver's lint_off to its lint_on, each trimmed
function waiverLines (sv: string): string[] {
  const lines = sv.split('\n').map(l => l.trim())
  const start = lines.findIndex(l => l.startsWith('/* verilator lint_off UNUSEDPARAM */'))
  const end = lines.indexOf('/* verilator lint_on UNUSEDPARAM */')
  return start < 0 || end < 0 ? [] : lines.slice(start, end + 1)
}

// ---- The designs --------------------------------------------------------------------------
// Wide brings a 32-, a 64- and a 128-bit constant out on ports of their widths, through body text
// that names the localparams, so that Verilator checks their widths.
class Wide extends Module {
  constructor (params: TSSVParameters) {
    super(params, {
      o32: { direction: 'output', width: 32 },
      o64: { direction: 'output', width: 64 },
      o128: { direction: 'output', width: 128 }
    })
    this.addBody('assign o32 = depth;\nassign o64 = seed;\nassign o128 = big;')
  }
}

const WIDE = {
  big: (1n << 100n) + 5n,
  bypass: true,
  depth: 16,
  macroConfig: 'sram_1rw',
  offset: -3,
  seed: 0x0123456789abcdefn,
  skew: -(1n << 40n),
  wideNeg: -(1n << 70n)
}

// Holder writes what its class asks for; each subclass sets `static localparams`
class Holder extends Module {
  static takesName = true
  constructor (params: NamedParameters) {
    super(params, { o: { direction: 'output' } })
    this.addAssign({ in: new Expr("1'b0"), out: 'o' })
  }
}

function holder (request: LocalparamRequest, params: NamedParameters): Module {
  return new (class extends Holder { static localparams = request })(params)
}

class Bus extends Interface {
  constructor (role?: 'source' | 'sink') {
    super('Bus', {}, role, { valid: { width: 1 } })
    this.modports = { source: { valid: 'output' }, sink: { valid: 'input' } }
  }
}

// ---- Tests --------------------------------------------------------------------------------
const scratch = mkdtempSync(join(tmpdir(), 'tssv-moduleLocalparams-'))
try {
  // Test 1
  const wide = new Wide(WIDE)
  const wideSV = moduleSV(wide)
  const lines = wideSV.split('\n').map(l => l.trim())
  const commentEnd = lines.findIndex((l, i) => i > lines.indexOf('// Parameters') + 1 && l.startsWith('// ----'))
  check('Test 1: the waiver follows the parameter comment, with its reason',
    lines[commentEnd + 1] === '/* verilator lint_off UNUSEDPARAM */  // the parameters, for text that may name only some (LINT-3)',
    lines.slice(commentEnd - 1, commentEnd + 3).join('\n'))
  const expected = [
    "localparam logic [127:0] big = 128'h10000000000000000000000005;",
    "localparam bit bypass = 1'b1;",
    'localparam int unsigned depth = 16;',
    'localparam int offset = -3;',
    "localparam longint unsigned seed = 64'h123456789abcdef;",
    "localparam longint skew = -64'sd1099511627776;",
    "localparam logic signed [127:0] wideNeg = -128'sd1180591620717411303424;"
  ]
  const block = waiverLines(wideSV)
  check('Test 1: each whole number, bigint and boolean is a localparam, sorted, with its type; the string and name are not',
    JSON.stringify(block.slice(1, -1)) === JSON.stringify(expected), block.join('\n'))

  // Test 2
  const boundaries = new Wide({
    a32: 4294967295,
    a33: 4294967296,
    a64: (1n << 64n) - 1n,
    a65: 1n << 64n,
    n32: -2147483648,
    n33: -2147483649,
    n64: -(1n << 63n),
    n65: -(1n << 63n) - 1n,
    big: 0n,
    depth: 0,
    seed: 0n
  })
  const types = waiverLines(moduleSV(boundaries)).slice(1, -1).map(l => l.replace(/ = .*/, ''))
  check('Test 2: 32, 64 and multiples of 64 bits, unsigned and signed, change type at their bounds',
    JSON.stringify(types) === JSON.stringify([
      'localparam int unsigned a32', 'localparam longint unsigned a33', 'localparam longint unsigned a64',
      'localparam logic [127:0] a65', 'localparam int unsigned big', 'localparam int unsigned depth',
      'localparam int n32', 'localparam longint n33', 'localparam longint n64',
      'localparam logic signed [127:0] n65', 'localparam int unsigned seed'
    ]), types.join('\n'))

  // Test 3
  const plain = new Module({ name: 'Plain' }, { o: { direction: 'output' } })
  plain.addAssign({ in: new Expr("1'b0"), out: 'o' })
  const plainSV = moduleSV(plain)
  check('Test 3: a module with no parameter but name writes no localparam and no waiver',
    !plainSV.includes('localparam') && !plainSV.includes('UNUSEDPARAM'), plainSV)

  // Test 4
  class Added extends Holder { static localparams = { add: ['mode', 'depths', 'ratio'] } }
  class AddedChild extends Added {}
  const added = waiverLines(moduleSV(new AddedChild({ name: 'Added', mode: 'fast', depths: [4, 8, 16], ratio: 1.5, wide: [1, 1n << 40n], size: 2 })))
  check('Test 4: add writes a string, an array of numbers and a number that is not whole; a subclass inherits it',
    JSON.stringify(added.slice(1, -1)) === JSON.stringify([
      "localparam int unsigned depths[3] = '{4, 8, 16};",
      'localparam string mode = "fast";',
      'localparam real ratio = 1.5;',
      'localparam int unsigned size = 2;'
    ]), added.join('\n'))
  const wideArray = waiverLines(moduleSV(holder({ add: ['wide'] }, { name: 'WideArray', wide: [1, 1n << 40n] })))
  check('Test 4: an array takes the type that holds its widest element',
    wideArray[1] === "localparam longint unsigned wide[2] = '{64'h1, 64'h10000000000};", wideArray.join('\n'))

  // Test 5
  const omitted = waiverLines(moduleSV(holder({ add: ['mode'], omit: ['depth', 'mode'] }, { name: 'Omitted', depth: 4, width: 8, mode: 'fast' })))
  check('Test 5: omit leaves a number out, and wins over add',
    JSON.stringify(omitted.slice(1, -1)) === JSON.stringify(['localparam int unsigned width = 8;']), omitted.join('\n'))

  // Test 6
  const objectErr = thrown(() => moduleSV(holder({ add: ['cfg'] }, { name: 'Obj', cfg: { a: 1 } })))
  check('Test 6: add refuses an object', objectErr.includes("Obj: parameter cfg can't be written as a localparam: an object is never written"), objectErr)
  const quoteErr = thrown(() => moduleSV(holder({ add: ['mode'] }, { name: 'Quote', mode: 'say "hi"' })))
  check('Test 6: add refuses a string with a quote', quoteErr.includes('Quote: parameter mode') && quoteErr.includes('a quote, backslash or newline'), quoteErr)
  const emptyErr = thrown(() => moduleSV(holder({ add: ['depths'] }, { name: 'Empty', depths: [] })))
  check('Test 6: add refuses an empty array', emptyErr.includes('Empty: parameter depths') && emptyErr.includes('no elements'), emptyErr)

  // Test 7
  const leaf = new Module({ name: 'Leaf' }, { o: { direction: 'output' } })
  leaf.addAssign({ in: new Expr("1'b0"), out: 'o' })
  const clashes: Array<[string, string, (m: Module) => void]> = [
    ['o', 'a port', () => {}],
    ['count', 'a signal', m => { m.addSignal('count', { width: 4 }) }],
    ['bus', 'an interface instance', m => { m.addInterface('bus', new Bus()) }],
    ['u_leaf', 'a submodule instance', m => { m.addSignal('leaf_o', {}); m.addSubmodule('u_leaf', leaf, { o: 'leaf_o' }, false) }],
    ['logic', 'an SV keyword', () => {}]
  ]
  for (const [param, what, build] of clashes) {
    const m = new Holder({ name: `Clash_${param}`, [param]: 1 })
    build(m)
    const err = thrown(() => moduleSV(m))
    check(`Test 7: a parameter named as ${what} throws`,
      err.startsWith(`Clash_${param}: parameter ${param} is ${what === 'an SV keyword' ? 'an SV keyword' : `also the name of ${what}`}, so it can't be written as a localparam`) &&
      err.includes(`static localparams = { omit: ['${param}'] }`), err)
  }
  const lifted = holder({ omit: ['o'] }, { name: 'Lifted', o: 1 })
  check('Test 7: omit lifts a clash', thrown(() => moduleSV(lifted)) === '' && !moduleSV(lifted).includes('localparam'))
  const typed = new Holder({ name: 'Typed', type: 'sram', depth: 4 })
  check('Test 7: a string parameter named type is not written, so it passes',
    JSON.stringify(waiverLines(moduleSV(typed)).slice(1, -1)) === JSON.stringify(['localparam int unsigned depth = 4;']))

  // Test 8
  const importer = new Module({ name: 'Importer' }, {
    a: { direction: 'input', width: 8, isSigned: true },
    b: { direction: 'input', width: 9, isSigned: true },
    sum: { direction: 'output', width: 10, isSigned: true }
  })
  importer.addSystemVerilogSubmodule('add3', '$TSSV_ROOT/ts/test/testImport.sv', { aWidth: 8, bWidth: 9, sumWidth: 10 },
    { a: 'a', b: 'b', sum: 'sum' }, true, { moduleName: 'testImport' })
  const importerFiles = emittedFiles(importer)
  const importedText = importerFiles.get('testImport.sv') ?? ''
  const source = readFileSync(join(TSSV_ROOT, 'ts/test/testImport.sv'), 'utf8')
  check('Test 8: the imported module is copied unchanged, with no localparam added',
    importedText.includes(source) && !importedText.includes('localparam'), importedText)
  const importerSV = importerFiles.get('Importer.sv') ?? ''
  check('Test 8: its instance still sets its SV parameters', /testImport\s*#\(/.test(importerSV) && /\.aWidth\s*\(8\)/.test(importerSV), importerSV)

  // Test 9
  const probe = spawnSync('verilator', ['--version'], { encoding: 'utf8' })
  if (probe.status === 0) {
    const lint = (dir: string, top: string): { ok: boolean, out: string } => {
      const run = spawnSync('verilator', ['--lint-only', '-Wall', `${TSSV_ROOT}/doc/rtl-style/sv-style/common_waivers.vlt`,
        `+incdir+${dir}`, join(dir, `${top}.sv`)], { encoding: 'utf8' })
      return { ok: run.status === 0, out: `${run.stdout}${run.stderr}` }
    }
    const out = join(scratch, 'wide')
    wide.writeSystemVerilogFiles(out)
    const r1 = lint(out, wide.name)
    check('Test 9: Verilator lints the module clean under -Wall', r1.ok, r1.out)
    const path = join(out, `${wide.name}.sv`)
    writeFileSync(path, readFileSync(path, 'utf8').split('\n').filter(l => !l.includes('UNUSEDPARAM')).join('\n'))
    const r2 = lint(out, wide.name)
    check('Test 9: without the waiver, Verilator flags UNUSEDPARAM', !r2.ok && r2.out.includes('UNUSEDPARAM'), r2.out)
  } else {
    console.log('SKIP: Verilator lints (verilator not found)')
  }
} finally {
  rmSync(scratch, { recursive: true, force: true })
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
