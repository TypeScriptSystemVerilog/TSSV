/**
 * Self-checking test for every interface class under ts/src/interfaces/ (#82): a class builds its
 * name, its signals and its modports from the same resolved parameter values
 * (doc/interfaces/adding-an-interface.md §1, "Rules for a correct interface").
 *
 * It finds the classes in the compiled files, so a new class is covered with no change here. A
 * parameter that adds or removes signals is covered once it is in `signalParameters` below.
 *
 * Each class is built with `{}`, with each value of each such parameter it has, and with all of
 * them adding their signals. For each of those builds:
 *
 * Test 1: every modport entry names a signal that the class declares
 * Test 2: building the class again from its resolved parameters, so with every default written
 *         out, gives the same signals and modports
 * Test 3: a signal that a parameter adds is in every modport, and every other signal keeps the
 *         directions it has without the parameter
 * Test 4: Verilator lints a module that has the interface as a port in each of its roles
 * Test 5: every signal that the class declares is in at least one modport (#305)
 * Test 6: AXI4Stream's TUSER, like TDATA, is an output of `outward` and an input of `inward`
 */
import { Interface, Module, TSSV_ROOT } from 'tssv/lib/core/TSSV'
import { MEMORY_TYPES } from 'tssv/lib/interfaces/Memory'
import { AXI4Stream } from 'tssv/lib/interfaces/AMBA/AMBA4/AXI4Stream/r0p0_1/AXI4Stream'
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, relative } from 'path'
import { pathToFileURL } from 'url'
import { spawnSync } from 'child_process'

let passed = 0
let failed = 0

function check (label: string, problems: string[]): void {
  if (problems.length === 0) {
    console.log(`PASS: ${label}`)
    passed++
  } else {
    console.error(`FAIL: ${label}\n  ${problems.join('\n  ')}`)
    failed++
  }
}

type InterfaceClass = new (params?: any, role?: any) => Interface
type Parameters = Record<string, string | number>

// The parameters that add or remove signals: their values, the value that adds the fewest signals
// (`off`), and the one that adds the most (`on`)
const signalParameters: Record<string, { values: ReadonlyArray<string | number>, off: string | number, on: string | number }> = {
  USER_WIDTH: { values: [0, 1, 4], off: 0, on: 4 },
  QOS: { values: ['withQOS', 'noQOS'], off: 'noQOS', on: 'withQOS' },
  REGION: { values: ['withREGION', 'noREGION'], off: 'noREGION', on: 'withREGION' },
  // Memory's type only removes signals from `bidi`, so `bidi` is the build to compare with
  type: { values: MEMORY_TYPES, off: 'bidi', on: 'bidi' }
}

// ---- The classes --------------------------------------------------------------------------------
const compiled = join(TSSV_ROOT, 'out/src/interfaces')
const files = readdirSync(compiled, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.js')).sort()
const classes: Array<{ name: string, cls: InterfaceClass }> = []
for (const file of files) {
  const path = join(compiled, file)
  const exported = await import(pathToFileURL(path).href) as Record<string, unknown>
  for (const [name, value] of Object.entries(exported)) {
    if (typeof value === 'function' && value.prototype instanceof Interface) {
      classes.push({ name: `${relative(compiled, path).replace(/\.js$/, '')}: ${name}`, cls: value as InterfaceClass }) // the pattern matches the .js extension
    }
  }
}
// Every file holds at least one class, so a walk that finds too few fails here
check(`every one of the ${files.length} files under ts/src/interfaces/ exports an interface class`,
  files.filter(f => !classes.some(c => c.name.startsWith(`${f.slice(0, -'.js'.length)}:`))))

// ---- The checks ---------------------------------------------------------------------------------
const verilator = spawnSync('verilator', ['--version'], { encoding: 'utf8' }).status === 0
const scratch = mkdtempSync(join(tmpdir(), 'interface-classes-'))

// What the SV interface holds: each signal, and each modport's directions
const contents = (i: Interface): Record<string, unknown> => ({ signals: i.signals, modports: i.modports })

// The modports of `i`, as [modport, its signals' directions]
const modportsOf = (i: Interface): Array<[string, Record<string, string | undefined>]> => Object.entries(i.modports ?? {})

// Where two builds differ, as the names of the signals that are declared or listed differently
function differences (a: Interface, b: Interface): string[] {
  const found: string[] = []
  for (const s of new Set([...Object.keys(a.signals), ...Object.keys(b.signals)])) {
    const [inA, inB] = [a, b].map(i => JSON.stringify((i.signals as Record<string, unknown>)[s]) ?? 'not declared')
    if (inA !== inB) found.push(`signal ${s}: ${inA}, with the defaults written out ${inB}`)
  }
  if (found.length === 0 && JSON.stringify(contents(a)) !== JSON.stringify(contents(b))) found.push('the modports differ')
  return found
}

// The output of a lint of `cls` as a port in each of its roles, or '' if it passes
function lint (cls: InterfaceClass, params: Parameters, dir: string): string {
  try {
    const top = new Module({ name: 'interface_ports' })
    for (const [role] of modportsOf(new cls(params))) top.addInterface(`${role}_port`, new cls(params, role)) // eslint-disable-line new-cap
    mkdirSync(dir)
    top.writeSystemVerilogFiles(dir)
  } catch (e) {
    return (e as Error).message
  }
  const run = spawnSync('verilator', ['--lint-only', '+define+USE_INCLUDES', `+incdir+${dir}`, join(dir, 'interface_ports.sv')], { encoding: 'utf8' })
  // The pattern matches the lines that name an error or a warning
  return run.status === 0 ? '' : run.stderr.split('\n').filter(l => /^%(Error|Warning)/.test(l)).map(l => l.split(`${dir}/`).join('')).join('\n    ')
}

try {
  for (const [index, { name, cls }] of classes.entries()) {
    const undeclared: string[] = []
    const unresolved: string[] = []
    const misplaced: string[] = []
    const lints: string[] = []
    const unlisted: string[] = []
    let builds: Parameters[] = []
    try {
      const own = Object.entries(signalParameters).filter(([p]) => p in new cls({}).params) // eslint-disable-line new-cap
      const off = new cls(Object.fromEntries(own.map(([p, v]) => [p, v.off]))) // eslint-disable-line new-cap
      builds = [{}, ...own.flatMap(([p, { values }]) => values.map(v => ({ [p]: v })))]
      if (own.length > 1) builds.push(Object.fromEntries(own.map(([p, v]) => [p, v.on])))

      for (const [n, params] of builds.entries()) {
        const what = JSON.stringify(params)
        const built = new cls(params) // eslint-disable-line new-cap
        for (const [modport, directions] of modportsOf(built)) {
          const names = Object.keys(directions).filter(s => !(s in built.signals))
          if (names.length > 0) undeclared.push(`${what}: ${modport} names ${names.join(', ')}`)
        }
        const inNone = Object.keys(built.signals).filter(s => !modportsOf(built).some(([, directions]) => s in directions))
        if (inNone.length > 0) unlisted.push(`${what}: no modport has ${inNone.join(', ')}`)
        unresolved.push(...differences(built, new cls({ ...built.params })).map(d => `${what}: ${d}`)) // eslint-disable-line new-cap
        for (const [modport, directions] of modportsOf(built)) {
          for (const s of Object.keys(built.signals)) {
            const before = off.modports?.[modport]?.[s]
            if (!(s in off.signals)) {
              if (directions[s] === undefined) misplaced.push(`${what}: ${s} isn't in ${modport}`)
            } else if (directions[s] !== before) {
              misplaced.push(`${what}: ${s} is ${directions[s] ?? 'missing'} in ${modport}, and ${before ?? 'missing'} without the parameter`)
            }
          }
        }
        if (verilator) {
          const output = lint(cls, params, join(scratch, `${index}_${n}`))
          if (output !== '') lints.push(`${what}: ${output}`)
        }
      }
    } catch (e) {
      undeclared.push(`the class doesn't construct: ${(e as Error).message}`)
    }
    check(`Test 1: ${name}: every modport entry names a declared signal (${builds.length} builds)`, undeclared)
    check(`Test 2: ${name}: the defaults written out give the same signals and modports`, unresolved)
    check(`Test 3: ${name}: the modports hold each signal that a parameter adds, and keep the others`, misplaced)
    if (verilator) check(`Test 4: ${name}: Verilator lints it as a port in each role`, lints)
    check(`Test 5: ${name}: every declared signal is in at least one modport`, unlisted)
  }
  if (!verilator) console.log('SKIP: Test 4, the Verilator lints (verilator not found)')

  const { outward, inward } = new AXI4Stream({ USER_WIDTH: 4 }).modports ?? {}
  check('Test 6: AXI4Stream: TUSER is an output of outward and an input of inward',
    outward?.TUSER === 'output' && inward?.TUSER === 'input' ? [] : [`${outward?.TUSER} of outward, ${inward?.TUSER} of inward`])
} finally {
  rmSync(scratch, { recursive: true, force: true })
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
