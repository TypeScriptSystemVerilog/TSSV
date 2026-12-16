#!/usr/bin/env node
// Checks that the harness under each testbench is synthesizable (doc/framework/testbench.md).
// A harness must
//
//   1. lint clean with `verilator --lint-only -Wall --no-timing`, the common waivers and
//      doc/rtl-style/sv-style/harness_waivers.vlt (SV guide LINT-1). --no-timing makes a delay a
//      warning (STMTDLY) and an event control inside a block an error (NOTIMING); without it, or
//      with --timing, lint accepts both. And
//   2. pass the SYN-1 scan in every file it includes: no initial, force or release, no # delay,
//      and no system task (doc/rtl-style/sv-style/tools/sv-scans.mjs). The one initial allowed is
//      a PatternMemory's preload, the line `initial $readmemh("<file>", mem);`.
//
// Both see the synthesizable view: what Verilator's preprocessor leaves with TSSV_SIM undefined.
// A harness's simulation-only part (Harness.simOnly() in ts/src/tb/Harness.ts) is under
// `ifdef TSSV_SIM, so it isn't checked, and needn't be synthesizable. A passing harness's line
// names the files that only such a view includes.
//
// The arguments are testbenches, each a SimTop's .sv. A SimTop instantiates only its harness, so
// the harness is the one file the testbench includes. --harness names harness files directly
// instead, which is how to see the check fail on a SimTop.
//
// A harness in a generated testbench's build folder finds its DUT in the configuration's DUT folder
// as well, <dir>/dut/<configuration>/, when its runner gave the testbench generator a buildDut
// (dutDirOf() in doc/rtl-style/tools/verilator.mjs). Its lint and its scan both look there.
//
// It finds its own files from where it is, so a project runs it through its link to TSSV:
//
// Usage: node scripts/check-harness.mjs <testbench.sv>...                     (in TSSV)
//        node node_modules/tssv/scripts/check-harness.mjs <testbench.sv>...   (in a project)
//        ... --harness <harness.sv>...
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { includeDirs, lint, reachable, resolveInclude, USE_INCLUDES } from '../doc/rtl-style/tools/verilator.mjs'
import { scanFile, svModules } from '../doc/rtl-style/sv-style/tools/sv-scans.mjs'

const WAIVERS = fileURLToPath(new URL('../doc/rtl-style/sv-style/harness_waivers.vlt', import.meta.url))

// The files `file` includes, by name from its include path (resolveInclude() in verilator.mjs).
// Matches an include line, `include "<name>", capturing <name>, as lintTops() there does.
function includes (file) {
  return [...readFileSync(file, 'utf8').matchAll(/^[ \t]*`include[ \t]+"([^"]+)"/gm)].map(m => resolveInclude(file, m[1]))
}

// The text of `top`'s synthesizable view, by file: each file that a build without TSSV_SIM reads,
// with only the lines it compiles, comments included. Verilator's preprocessor writes the files
// as one text, with a line where each stretch of a file starts: `line <n> "<path>" <level>.
function synthesizableView (top) {
  const run = spawnSync('verilator', ['-E', '--pp-comments', USE_INCLUDES, ...includeDirs(top).map(d => `-I${d}`), top],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (run.status !== 0) throw Error(`verilator -E ${top} failed:\n${run.stdout}${run.stderr}`)
  const files = new Map()
  let file = join(top)
  for (const line of run.stdout.split('\n')) {
    // A preprocessor marker, `line <n> "<path>" <level>, capturing <path>
    const marker = /^`line \d+ "([^"]+)" \d+$/.exec(line)
    if (marker !== null) file = join(marker[1])
    const lines = files.get(file) ?? []
    files.set(file, lines)
    if (marker === null) lines.push(line)
  }
  return new Map([...files].map(([f, lines]) => [f, lines.join('\n')]))
}

// The harness under testbench `tb`: the one file it includes
function harnessOf (tb) {
  const modules = svModules(readFileSync(tb, 'utf8'))
  if (!modules.some(m => m.testbench)) throw Error(`${tb}: not a testbench (no "tssv: testbench" marker), so not a SimTop`)
  const files = includes(tb)
  if (files.length !== 1) throw Error(`${tb}: includes ${files.length} files; a SimTop includes only its harness`)
  return files[0]
}

const args = process.argv.slice(2)
const direct = args[0] === '--harness'
const inputs = direct ? args.slice(1) : args
if (inputs.length === 0) {
  console.error('usage: node scripts/check-harness.mjs [--harness] <file.sv>...')
  process.exit(2)
}

let failed = 0
for (const input of inputs) {
  const harness = direct ? input : harnessOf(input)
  const top = basename(harness, '.sv')
  const problems = []

  const { warnings, errors, out } = lint([harness], ['--no-timing', WAIVERS, ...includeDirs(harness).map(d => `-I${d}`), '--top-module', top])
  if (warnings.length > 0 || errors.length > 0) {
    problems.push(`verilator --lint-only -Wall --no-timing: ${[...errors, ...warnings.map(w => `%Warning-${w}`)].join(', ')}`)
    problems.push(...out.trim().split('\n').map(l => `    ${l}`))
  }
  let view = new Map()
  try {
    view = synthesizableView(harness)
  } catch (e) { // a file it includes is missing, say, which lint reports too
    problems.push(e.message)
  }
  for (const [file, text] of view) {
    for (const { rule, finding } of scanFile(text)) problems.push(`${rule}: ${basename(file)}: ${finding}`)
  }

  if (problems.length === 0) {
    // By name, since an interface that the harness and its DUT share has a file in both folders
    const read = new Set([...view.keys()].map(f => basename(f)))
    const leftOut = [...new Set(reachable(harness).map(f => basename(f)))].filter(f => !read.has(f))
    console.log(`PASS: ${top} is synthesizable (lint -Wall --no-timing, SYN-1 over ${view.size} files` +
      `${leftOut.length === 0 ? '' : `; not in it: ${leftOut.join(', ')}`})`)
  } else {
    failed++
    console.error(`FAIL: ${top}`)
    for (const p of problems) console.error(`  ${p}`)
  }
}
if (failed > 0) {
  console.error(`\n${failed} of ${inputs.length} harnesses failed`)
  process.exit(1)
}
