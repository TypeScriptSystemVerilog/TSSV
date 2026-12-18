/**
 * Self-checking test for xml_interface_build (ts/src/tools/xml_interface_build.ts,
 * doc/interfaces/adding-an-interface.md §3). It runs the tool on a small IP-XACT abstraction
 * definition, ts/test/xmlInterfaceBuild/Mini_rtl.xml, then compiles the class it writes and uses it.
 *
 * Test 1: the class marks the port that the XML qualifies isClock with isClock: 'posedge', the one
 *         it qualifies isReset with isReset: 'lowasync', and no other (#312)
 * Test 2: a module clocks and resets a register on the class's members, which works only with the
 *         marks, and lints under -Wall in the tests' lint wrapper
 */
import { Module, TSSV_ROOT, type Interface } from 'tssv/lib/core/TSSV'
import { writeLintWrapped } from 'tssv/test/models/lintWrapper'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
import { pathToFileURL } from 'url'
import { spawnSync } from 'child_process'
import ts from 'typescript'

const OUT = 'sv-examples/test_xmlInterfaceBuild'
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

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

// ---- Test 1: the marks ------------------------------------------------------------------------
const generated = join(OUT, 'Mini_rtl.ts')
const tool = spawnSync('node', [join(TSSV_ROOT, 'out/src/tools/xml_interface_build.js'), join(TSSV_ROOT, 'ts/test/xmlInterfaceBuild/Mini_rtl.xml'), generated], { encoding: 'utf8' })
check('Test 1: the tool writes the class', tool.status === 0 && tool.stdout.includes(generated), `${tool.stdout}${tool.stderr}`)
const source = readFileSync(generated, 'utf8')
// Each signal's entry in this.signals, by name: `NAME: { ... }`
const entry = (name: string): string => new RegExp(`^\\s*${name}: (\\{[^}]*\\})`, 'm').exec(source)?.[1] ?? ''
check('Test 1: the clock is marked posedge', entry('ACLK') === "{ width: 1, isClock: 'posedge' }", entry('ACLK'))
check('Test 1: the reset is marked lowasync', entry('ARESETn') === "{ width: 1, isReset: 'lowasync' }", entry('ARESETn'))
check('Test 1: the other signals have no mark', entry('VALID') === '{ width: 1 }' && entry('DATA') === '{ width: params.DW || 32 }', `${entry('VALID')} ${entry('DATA')}`)

// ---- Test 2: the class in use -----------------------------------------------------------------
// The class compiles to JavaScript beside it, where it imports TSSV by the package's own name
const compiled = join(OUT, 'Mini_rtl.js')
writeFileSync(compiled, ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText)
import(pathToFileURL(resolve(compiled)).href).then((loaded: Record<string, new (params: object, role?: string) => Interface>) => {
  const Mini = loaded.Mini_rtl
  const m = new Module({ name: 'MiniSink' }, { data_q: { direction: 'output', width: 32 } })
  m.addInterface('bus', new Mini({}, 'inward'))
  let files: string[] = []
  try {
    m.addRegister({ d: 'bus.DATA', q: 'data_q', clk: 'bus.ACLK', reset: 'bus.ARESETn', en: 'bus.VALID' })
    files = writeLintWrapped(m, OUT, 'test_xmlInterfaceBuild')
    check('Test 2: a register clocks on bus.ACLK and resets on bus.ARESETn', true)
  } catch (e) {
    check('Test 2: a register clocks on bus.ACLK and resets on bus.ARESETn', false, (e as Error).message)
  }
  if (files.length > 0 && spawnSync('verilator', ['--version']).status === 0) {
    // The wrapper drives the interface port, which can't be a top on its own
    const lint = spawnSync('verilator', ['--lint-only', '-Wall', `${TSSV_ROOT}/doc/rtl-style/sv-style/common_waivers.vlt`, '--top-module', 'MiniSink_lint_top',
      '+define+USE_INCLUDES', `+incdir+${OUT}`, join(OUT, 'MiniSink_lint_top.sv')], { encoding: 'utf8' })
    check('Test 2: MiniSink lints under -Wall in its lint wrapper', lint.status === 0, lint.stderr)
  } else if (files.length > 0) {
    console.log('SKIP: Test 2: lint (verilator not found)')
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed > 0) process.exit(1)
}, (e: Error) => {
  console.error(`FAIL: Test 2: the class compiles and loads\n  ${e.message}`)
  process.exit(1)
})
