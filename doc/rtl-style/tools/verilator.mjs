// Shared helpers for the doc/rtl-style checks of both guides: the Verilator pin, linting and simulation.

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The common lint waivers that every Verilator lint run passes (SV guide, section 8).
export const COMMON_WAIVERS = fileURLToPath(new URL('../sv-style/common_waivers.vlt', import.meta.url))

// Exit unless the Verilator on PATH is the version pinned in README.md. Returns the pin.
export function requirePinnedVerilator () {
  const pinMatch = readFileSync('README.md', 'utf8').match(/^VERILATOR_VERSION=v(\S+)$/m)
  if (!pinMatch) {
    console.error('ERROR: no VERILATOR_VERSION=v<version> line in README.md')
    process.exit(1)
  }
  const pin = pinMatch[1]
  let version
  try {
    version = execFileSync('verilator', ['--version'], { encoding: 'utf8' }).trim()
  } catch {
    console.error('ERROR: verilator not found on PATH')
    process.exit(1)
  }
  if (!version.startsWith(`Verilator ${pin} `)) {
    console.error(`ERROR: expected Verilator ${pin} (README.md pin), found "${version}"`)
    process.exit(1)
  }
  return pin
}

// Generated SV is one guarded file per module and interface, and each file `include`s the files
// it needs inside `ifdef USE_INCLUDES (Module.writeSystemVerilogFiles()). Every lint and build
// here defines USE_INCLUDES, and the caller puts the top file's directory on the include path
// (+incdir+<dir>), so naming a top file brings in everything it reaches.
export const USE_INCLUDES = '+define+USE_INCLUDES'

// A generated testbench's build folder, <dir>/preloaded/<configuration>/<testcase>/ or
// <dir>/reloaded/<configuration>/, finds its DUT in <dir>/dut/<configuration>/ when its runner gave
// the testbench generator a buildDut (ts/src/tb/testbenchGenerator.ts, DUT_DIR). Returns that DUT
// folder for directory `dir` if it exists, otherwise undefined. scripts/lint-sv.sh and
// verilatorTB/Makefile's tb_regression_sim follow the same rule.
export function dutDirOf (dir) {
  const m = /^(.*)\/(?:preloaded|reloaded)\/([^/]+)(?:\/.*)?$/.exec(dir)
  if (m === null) return undefined
  const dut = join(m[1], 'dut', m[2])
  return existsSync(dut) ? dut : undefined
}

// The include path of SV file `file`: its own directory, then its DUT folder if it has one.
export function includeDirs (file) {
  const dir = dirname(file)
  const dut = dutDirOf(dir)
  return dut === undefined ? [dir] : [dir, dut]
}

// The file that an include line in `file`, `include "<name>", names: the first directory of
// includeDirs(file) that holds it, or `file`'s own directory if none does.
export function resolveInclude (file, name) {
  const dirs = includeDirs(file)
  return dirs.map((d) => join(d, name)).find((p) => existsSync(p)) ?? join(dirs[0], name)
}

// The lint tops among `files`, SV paths: each file that no file in `files` includes. A file
// includes another by name, from its include path (includeDirs()). A top's lint reaches
// everything it includes, so an included file is never linted alone: one with interface ports
// would fail as a top.
export function lintTops (files) {
  const included = new Set()
  for (const file of files) {
    // An include line, `include "<file>", capturing <file>
    for (const m of readFileSync(file, 'utf8').matchAll(/^[ \t]*`include[ \t]+"([^"]+)"/gm)) {
      included.add(resolveInclude(file, m[1]))
    }
  }
  return files.filter((f) => !included.has(join(f)))
}

// Lint with -Wall, the common waivers and USE_INCLUDES. Returns the sorted, de-duplicated warning
// codes, any hard errors and the raw output.
export function lint (files, flags = []) {
  const run = spawnSync('verilator', ['--lint-only', '-Wall', '-Wno-fatal', COMMON_WAIVERS, USE_INCLUDES, ...flags, ...files], { encoding: 'utf8' })
  const out = run.stdout + run.stderr
  const warnings = [...new Set([...out.matchAll(/%Warning-([A-Z0-9_]+)/g)].map((m) => m[1]))].sort()
  const errors = out.split('\n').filter((l) => l.startsWith('%Error') && !l.includes('Exiting due to'))
  return { warnings, errors, out }
}

// Build a testbench with `verilator --binary` and USE_INCLUDES, and run it. Returns its stdout.
// Throws if the build fails or the simulation exits non-zero.
export function simulate (files, top, flags = []) {
  const dir = mkdtempSync(join(tmpdir(), 'rtl-style-sim-'))
  try {
    const build = spawnSync('verilator',
      ['--binary', '--timing', '-Wno-fatal', '-Wno-lint', '-Wno-WIDTH', '--Mdir', dir, '--top-module', top, USE_INCLUDES, ...flags, ...files],
      { encoding: 'utf8' })
    if (build.status !== 0) throw new Error(`build of ${top} failed:\n${build.stdout}${build.stderr}`)
    const run = spawnSync(join(dir, `V${top}`), [], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    if (run.status !== 0) throw new Error(`${top} exited ${run.status}:\n${run.stdout}${run.stderr}`)
    return run.stdout
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// The files SV file `file` reads through its include lines, `file` first, each once, following
// includes in the files it reaches. An include under a view's `ifdef counts too, so this is
// every file that some build of `file` reads.
export function reachable (file) {
  const seen = new Set()
  const walk = (f) => {
    if (seen.has(join(f)) || !existsSync(f)) return
    seen.add(join(f))
    // An include line, `include "<file>", capturing <file>
    for (const m of readFileSync(f, 'utf8').matchAll(/^[ \t]*`include[ \t]+"([^"]+)"/gm)) walk(resolveInclude(f, m[1]))
  }
  walk(file)
  return [...seen]
}

// The sets of macros, besides none, to lint SV files `files` with: each set that the
// <name>.views.json beside a <name>.sv they reach lists (Module.writeSystemVerilogFiles()),
// once. Each is { defines, build, label }, `build` only for a named build's set, and `label`
// the set as messages name it: "with A, B defined" or "in build X: A, B defined".
export function viewSets (files) {
  const sets = new Map()
  for (const file of new Set(files.flatMap(reachable))) {
    // The file's path with its .sv extension replaced
    const manifest = file.replace(/\.sv$/, '.views.json')
    if (manifest === file || !existsSync(manifest)) continue
    for (const set of JSON.parse(readFileSync(manifest, 'utf8')).lint) {
      const key = [...set.defines].sort().join(' ')
      if (sets.has(key)) continue
      const defined = `${set.defines.join(', ')} defined`
      sets.set(key, { ...set, label: set.build === undefined ? `with ${defined}` : `in build ${set.build}: ${defined}` })
    }
  }
  return [...sets.values()]
}

// The Verilator flags that define each macro of a view set
export const defineFlags = (set) => set.defines.map((d) => `+define+${d}`)
