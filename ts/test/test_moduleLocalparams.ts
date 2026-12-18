/**
 * Self-checking test for a module's parameters as localparams (#261, types-and-blasted-ports spec
 * §6, with the constant rules of §4.3 as #307 set them). A module writes each parameter whose value
 * is a whole number or a bigint as a `longint`, a `Bits` as `logic [width-1:0]`, and a boolean as
 * `bit`, at the top of its body, below the parameter comment, inside an UNUSEDPARAM waiver with its
 * reason. `static localparams` adds a string or an array, and leaves a parameter out. A parameter
 * written may not take the name of a port, a signal, an interface or submodule instance, or an SV
 * keyword.
 *
 * Test 1: the localparams follow the parameter comment, sorted, in the waiver; `name` and a string
 *         aren't written; each whole number and bigint is a longint, each Bits a logic vector of
 *         its width, signed or not, and a boolean a bit
 * Test 2: a longint's literal is plain decimal from −2^31+1 to 2^31−1 and sized outside it, up to
 *         the longint's bounds, in a module and in a package; past them, writing it throws
 * Test 3: a module whose only parameter is `name` writes no localparams and no waiver
 * Test 4: `add` writes a string and an array of whole numbers, as longints; a subclass inherits the
 *         request
 * Test 5: `omit` leaves a number out, and wins over `add`
 * Test 6: `add` refuses an object, a string with a quote, an empty array and an array element
 *         outside longint; a number that isn't whole throws, added or not, and `omit` lifts it
 * Test 7: a parameter named as a port, a signal, an interface instance, a submodule instance or
 *         an SV keyword throws, naming the parameter and the clash; `omit` lifts it, and a string
 *         named `type`, not written, passes
 * Test 8: a module imported with addSystemVerilogSubmodule() is copied unchanged, and its
 *         instance still sets its SV parameters
 * Test 9: Verilator lints the module clean under -Wall, with the constants used on ports of their
 *         widths; without the waiver, it flags UNUSEDPARAM
 * Test 10: a parameter's type doesn't follow its value: 3 and −3 are both longint, so text that
 *         compares a signed port with it compares signed for both, as Verilator shows
 * Test 11: Bits holds a width and a value, refuses a value that doesn't fit, and Bits.from() gives
 *         the narrowest width
 */
import { Bits, Interface, Module, Expr, TSSV_ROOT, type LocalparamRequest, type NamedParameters, type TSSVParameters } from 'tssv/lib/core/TSSV'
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
// Wide brings a number, a 64-bit bigint and a 128-bit Bits out on ports of their widths, through
// body text that names the localparams, so that Verilator checks their widths. A longint is 64
// bits, so the 32-bit port casts it.
class Wide extends Module {
  constructor (params: TSSVParameters) {
    super(params, {
      o32: { direction: 'output', width: 32 },
      o64: { direction: 'output', width: 64 },
      o128: { direction: 'output', width: 128 }
    })
    this.addBody("assign o32 = 32'(depth);\nassign o64 = seed;\nassign o128 = big;")
  }
}

const WIDE = {
  big: new Bits(128, (1n << 100n) + 5n),
  bypass: true,
  depth: 16,
  macroConfig: 'sram_1rw',
  offset: -3,
  seed: 0x0123456789abcdefn,
  skew: -(1n << 40n),
  wideNeg: new Bits(128, -(1n << 70n), { signed: true })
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

// An interface whose only parameter is a number, for a package's constants
class Numbered extends Interface {
  static takesName = true
  constructor (params: NamedParameters) {
    super('Numbered', params, undefined, {})
  }
}

// Below compares the signed input `a` with `threshold`, the way a module's own text would
class Below extends Module {
  constructor (params: TSSVParameters) {
    super(params, {
      a: { direction: 'input', width: 8, isSigned: true },
      below: { direction: 'output' }
    })
    this.addBody("assign below = a < 8'(threshold);")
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
    'localparam longint depth = 16;',
    'localparam longint offset = -3;',
    "localparam longint seed = 64'sd81985529216486895;",
    "localparam longint skew = -64'sd1099511627776;",
    "localparam logic signed [127:0] wideNeg = -128'sd1180591620717411303424;"
  ]
  const block = waiverLines(wideSV)
  check('Test 1: each whole number and bigint is a longint, each Bits a logic vector of its width, a boolean a bit, sorted; the string and name are not written',
    JSON.stringify(block.slice(1, -1)) === JSON.stringify(expected), block.join('\n'))
  check('Test 1: the parameter comment writes a Bits as its literal', wideSV.includes("// big = 128'h10000000000000000000000005"), wideSV)

  // Test 2
  const bounds = {
    a: (1n << 31n) - 1n,
    b: 1n << 31n,
    c: -(1n << 31n) + 1n,
    d: -(1n << 31n),
    e: (1n << 63n) - 1n,
    f: -(1n << 63n)
  }
  const literals = waiverLines(moduleSV(new Wide({ ...bounds, big: new Bits(128, 0n), depth: 0, seed: 0n }))).slice(1, -1)
  check('Test 2: a longint is plain decimal from -2^31+1 to 2^31-1, and sized outside it, up to its bounds',
    JSON.stringify(literals) === JSON.stringify([
      'localparam longint a = 2147483647;',
      "localparam longint b = 64'sd2147483648;",
      "localparam logic [127:0] big = 128'h0;",
      'localparam longint c = -2147483647;',
      "localparam longint d = -64'sd2147483648;",
      'localparam longint depth = 0;',
      "localparam longint e = 64'sd9223372036854775807;",
      "localparam longint f = 64'sh8000000000000000;",
      'localparam longint seed = 0;'
    ]), literals.join('\n'))
  const user = new Module({ name: 'PackageUser' }, { o: { direction: 'output' } })
  user.addAssign({ in: new Expr("1'b0"), out: 'o' })
  user.usePackage(new Numbered({ name: 'Numbered', upper: 1n << 31n, fits: (1n << 31n) - 1n, lower: -(1n << 31n) }))
  // the formatter aligns the declarations, so spaces are squeezed before comparing
  const pkg = (emittedFiles(user).get('Numbered.sv') ?? '').replace(/ +/g, ' ')
  check('Test 2: a package\'s constants are written by the same rules',
    pkg.includes("localparam longint upper = 64'sd2147483648;") && pkg.includes('localparam longint fits = 2147483647;') &&
    pkg.includes("localparam longint lower = -64'sd2147483648;"), pkg)
  const over = thrown(() => moduleSV(new Wide({ over: 1n << 63n, big: new Bits(128, 0n), depth: 0, seed: 0n })))
  check('Test 2: a bigint past longint throws, naming Bits',
    over.includes("parameter over can't be written as a localparam: its value 9223372036854775808 doesn't fit a longint. Declare it as a Bits"), over)
  const under = thrown(() => moduleSV(new Wide({ under: -(1n << 63n) - 1n, big: new Bits(128, 0n), depth: 0, seed: 0n })))
  check('Test 2: a bigint below longint throws', under.includes("parameter under can't be written as a localparam: its value -9223372036854775809 doesn't fit a longint"), under)

  // Test 3
  const plain = new Module({ name: 'Plain' }, { o: { direction: 'output' } })
  plain.addAssign({ in: new Expr("1'b0"), out: 'o' })
  const plainSV = moduleSV(plain)
  check('Test 3: a module with no parameter but name writes no localparam and no waiver',
    !plainSV.includes('localparam') && !plainSV.includes('UNUSEDPARAM'), plainSV)

  // Test 4
  class Added extends Holder { static localparams = { add: ['mode', 'depths', 'wide'] } }
  class AddedChild extends Added {}
  const added = waiverLines(moduleSV(new AddedChild({ name: 'Added', mode: 'fast', depths: [4, 8, 16], wide: [1, 1n << 40n], size: 2 })))
  check('Test 4: add writes a string and an array of whole numbers, as longints; a subclass inherits it',
    JSON.stringify(added.slice(1, -1)) === JSON.stringify([
      "localparam longint depths[3] = '{4, 8, 16};",
      'localparam string mode = "fast";',
      'localparam longint size = 2;',
      "localparam longint wide[2] = '{1, 64'sd1099511627776};"
    ]), added.join('\n'))

  // Test 5
  const omitted = waiverLines(moduleSV(holder({ add: ['mode'], omit: ['depth', 'mode'] }, { name: 'Omitted', depth: 4, width: 8, mode: 'fast' })))
  check('Test 5: omit leaves a number out, and wins over add',
    JSON.stringify(omitted.slice(1, -1)) === JSON.stringify(['localparam longint width = 8;']), omitted.join('\n'))

  // Test 6
  const objectErr = thrown(() => moduleSV(holder({ add: ['cfg'] }, { name: 'Obj', cfg: { a: 1 } })))
  check('Test 6: add refuses an object', objectErr.includes("Obj: parameter cfg can't be written as a localparam: an object is never written"), objectErr)
  const quoteErr = thrown(() => moduleSV(holder({ add: ['mode'] }, { name: 'Quote', mode: 'say "hi"' })))
  check('Test 6: add refuses a string with a quote', quoteErr.includes('Quote: parameter mode') && quoteErr.includes('a quote, backslash or newline'), quoteErr)
  const emptyErr = thrown(() => moduleSV(holder({ add: ['depths'] }, { name: 'Empty', depths: [] })))
  check('Test 6: add refuses an empty array', emptyErr.includes('Empty: parameter depths') && emptyErr.includes('no elements'), emptyErr)
  const elementErr = thrown(() => moduleSV(holder({ add: ['wide'] }, { name: 'Element', wide: [1, 1n << 64n] })))
  check('Test 6: add refuses an array element outside longint', elementErr.includes("Element: parameter wide can't be written as a localparam: its element 18446744073709551616 doesn't fit a longint"), elementErr)
  const realErr = thrown(() => moduleSV(holder({}, { name: 'Ratio', ratio: 1.5 })))
  check('Test 6: a number that isn\'t whole throws, since no localparam is real',
    realErr.includes("Ratio: parameter ratio can't be written as a localparam: its value 1.5 isn't a whole number, and no localparam is real") &&
    realErr.includes("static localparams = { omit: ['ratio'] }"), realErr)
  check('Test 6: it throws when added too', thrown(() => moduleSV(holder({ add: ['ratio'] }, { name: 'RatioAdded', ratio: 1.5 }))).includes("isn't a whole number"))
  check('Test 6: omit lifts it', thrown(() => moduleSV(holder({ omit: ['ratio'] }, { name: 'RatioOmitted', ratio: 1.5 }))) === '')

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
    JSON.stringify(waiverLines(moduleSV(typed)).slice(1, -1)) === JSON.stringify(['localparam longint depth = 4;']))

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

  // Test 10, without Verilator
  const pos = waiverLines(moduleSV(new Below({ threshold: 3 }))).slice(1, -1)
  const neg = waiverLines(moduleSV(new Below({ threshold: -3 }))).slice(1, -1)
  check('Test 10: threshold 3 and -3 are both longint',
    JSON.stringify(pos) === JSON.stringify(['localparam longint threshold = 3;']) &&
    JSON.stringify(neg) === JSON.stringify(['localparam longint threshold = -3;']), `${pos.join('; ')} | ${neg.join('; ')}`)

  // Test 11
  check('Test 11: Bits.from gives the narrowest width',
    Bits.from(0xace1n).width === 16 && Bits.from(-5n, { signed: true }).width === 4 && Bits.from(0n).width === 1 &&
    Bits.from(5n, { signed: true }).width === 4 && Bits.from(-1n, { signed: true }).width === 1)
  check('Test 11: Bits writes hex, and a negative signed value in decimal',
    new Bits(16, 0xace1n).literal() === "16'hace1" && new Bits(8, -5n, { signed: true }).literal() === "-8'sd5" &&
    new Bits(8, 5n, { signed: true }).literal() === "8'sh5" && new Bits(8, -128n, { signed: true }).literal() === "8'sh80")
  const refusals: Array<[string, () => unknown, string]> = [
    ['a value too wide', () => new Bits(4, 16n), "Bits: 16 doesn't fit in 4 bits, which hold 0 to 15"],
    ['a negative unsigned value', () => new Bits(4, -1n), "Bits: -1 doesn't fit in 4 bits, which hold 0 to 15"],
    ['a signed value too wide', () => new Bits(4, 8n, { signed: true }), "Bits: 8 doesn't fit in 4 signed bits, which hold -8 to 7"],
    ['a width of 0', () => new Bits(0, 0n), 'Bits: the width must be a whole number from 1 up, got 0'],
    ['a value that isn\'t whole', () => new Bits(8, 1.5), 'Bits: the value must be a whole number, got 1.5'],
    ['a negative value from from() without signed', () => Bits.from(-5n), 'Bits: -5 is negative, so it needs { signed: true }']
  ]
  for (const [what, f, message] of refusals) {
    const err = thrown(f)
    check(`Test 11: Bits refuses ${what}`, err === message, err)
  }

  // Tests 9 and 10, with Verilator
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

    // Test 10: a testbench drives a = -1 into Below with threshold 3, and checks below
    const below = new Below({ threshold: 3 })
    const dir = join(scratch, 'below')
    below.writeSystemVerilogFiles(dir)
    writeFileSync(join(dir, 'tb.sv'), `module tb;
  logic signed [7:0] a = -8'sd1;
  logic below;
  ${below.name} dut (.a(a), .below(below));
  initial begin
    #1 $display("below=%0d", below);
    $finish;
  end
endmodule
`)
    const build = spawnSync('verilator', ['--binary', '--timing', '-Wno-fatal', '--top-module', 'tb', `+incdir+${dir}`,
      join(dir, `${below.name}.sv`), join(dir, 'tb.sv'), '--Mdir', join(scratch, 'obj')], { encoding: 'utf8' })
    const run = build.status === 0 ? spawnSync(join(scratch, 'obj', 'Vtb'), [], { encoding: 'utf8' }) : undefined
    check('Test 10: with threshold 3, a = -1 compares signed, so below is 1',
      run !== undefined && run.stdout.includes('below=1'), run === undefined ? `${build.stdout}${build.stderr}` : run.stdout)
  } else {
    console.log('SKIP: Verilator lints (verilator not found)')
  }
} finally {
  rmSync(scratch, { recursive: true, force: true })
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
