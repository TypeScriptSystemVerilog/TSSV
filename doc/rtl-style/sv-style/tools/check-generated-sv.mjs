#!/usr/bin/env node
// Check the SV the test scripts generate (`npm run check:generated-sv`, after `bash runAllTests.sh`):
// `verilator --lint-only -Wall` with the common waivers file (LINT-1, through lint() in
// ../../tools/verilator.mjs) and the scans in sv-scans.mjs (SYN-1, LINT-3) on
// everything under sv-examples/. Every finding fails.
//
// Lint groups files as scripts/lint-sv.sh does, with USE_INCLUDES defined and the unit's
// directory on the include path, and its DUT folder if it is a generated testbench's build folder
// (includeDirs() in ../../tools/verilator.mjs). Each file Module.writeSystemVerilogFiles() writes includes the
// files it needs, and so does SV a test script writes by hand to instantiate a design (a lint
// wrapper for a module with interface ports, a testbench: ts/test/models/guardSV.ts). So each
// .sv that no other file in its directory includes is a top, linted on its own, and its lint
// reaches everything it includes. A Verilator filelist, <top>.f, ties generated SV to a
// testbench outside sv-examples/ (ts/test/models/lintFilelist.ts). It is linted with -F, and the
// .sv files it names aren't tops. A warning is a finding against the file it points at. One in a
// file outside sv-examples/, such as a hand-written testbench in verilatorTB/, isn't generated SV
// and isn't checked.
//
// Views (doc/framework/concepts.md §9): a unit that reaches a module with views is linted once
// more for each set of macros in the <name>.views.json beside it (viewSets() in
// ../../tools/verilator.mjs), and a finding from such a run names its set. A module that only
// views with lint off reach carries the header line `// tssv: unchecked: ...`
// (Module.writeSystemVerilogFiles()): it isn't checked, as an imported file isn't.
//
// The scans run on each .sv file. SYN-1 skips the modules a test script marked as testbenches
// (ts/src/tb/testbench.ts).
//
// Left out: the paths in LEFT_OUT below, each with its reason. Run this before
// `npm run check:rtl-style`, as CI does: the TSSV guide's TEST-1 example also writes an SFIFO
// configuration under sv-examples/SFIFO/ that no test script writes.
//
// Exits 0 if there are no findings and no Verilator errors, 1 otherwise.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { defineFlags, includeDirs, lint, lintTops, requirePinnedVerilator, viewSets } from '../../tools/verilator.mjs'
import { scanFile } from './sv-scans.mjs'

const OUT = 'sv-examples'
// Paths under sv-examples/ that the check skips, and why. Add one only when the SV guide doesn't
// apply to what is written there, never to get a finding past the check.
const LEFT_OUT = {
  [`${OUT}/rtl_style_ts/`]: '`npm run check:rtl-style` writes it, not the test scripts.',
  [`${OUT}/AXI4XBar/`]: "Rocket Chip's generator writes this SV, not TSSV's builders, so the SV guide doesn't apply to it. test_AXI4XBar also needs Docker, so runAllTests.sh skips it (scripts/test-skips.sh)."
}

const pin = requirePinnedVerilator()
if (!existsSync(OUT)) {
  console.error(`ERROR: no ${OUT}/: run bash runAllTests.sh first`)
  process.exit(1)
}

const repoPath = (p) => relative('.', resolve(p))
// A file imported with addSystemVerilogSubmodule() is copied in untouched, inside its SVIMPORT__
// guard (writeSystemVerilogFiles()). It is hand-written input, not generated SV, so the SV guide
// doesn't apply to it, as it doesn't to a file outside sv-examples/. It is still linted, through
// the parent that includes it.
const imported = (p) => statSync(p).isFile() && readFileSync(p, 'utf8').startsWith('`ifndef SVIMPORT__')
// A module that only views with lint off reach: its header has the line `// tssv: unchecked: ...`
const unchecked = (p) => statSync(p).isFile() && /^\/\/ tssv: unchecked:/m.test(readFileSync(p, 'utf8'))
const inScope = (p) => p.startsWith(`${OUT}/`) && !Object.keys(LEFT_OUT).some((e) => p.startsWith(e)) && !imported(p) && !unchecked(p)

const generated = readdirSync(OUT, { recursive: true }).map((p) => join(OUT, p)).filter(inScope).sort()
const svFiles = generated.filter((p) => p.endsWith('.sv'))
const filelists = generated.filter((p) => p.endsWith('.f'))

let failed = 0
const fail = (msg) => { failed++; console.log(`FAIL: ${msg}`) }

// file -> its findings, each with its line if it has one (a scan finding doesn't)
const found = new Map()
const record = (file, finding, line) => {
  if (!found.has(file)) found.set(file, [])
  found.get(file).push(line === undefined ? finding : `${finding} (line ${line})`)
}

// Lint units, grouped as lint-sv.sh groups them. `sources` are the .sv files the unit names,
// which its view sets come from.
const grouped = new Set()
const units = []
for (const filelist of filelists) {
  const sources = []
  for (const line of readFileSync(filelist, 'utf8').split('\n').map((l) => l.trim())) {
    if (line.endsWith('.sv') && !line.startsWith('//') && !line.startsWith('-')) sources.push(repoPath(join(dirname(filelist), line)))
  }
  for (const s of sources) grouped.add(s)
  units.push({ label: filelist, files: [], sources, flags: [`+incdir+${dirname(filelist)}`, '-F', filelist] })
}
for (const file of lintTops(svFiles).filter((f) => !grouped.has(f))) {
  units.push({ label: file, files: [file], sources: [file], flags: includeDirs(file).map((d) => `+incdir+${d}`) })
}

const seen = new Set() // a file in two units, or two sets of views, reports the same warning twice
let runs = 0
for (const unit of units) {
  // No view defined, then each set of views the unit reaches
  for (const set of [undefined, ...viewSets(unit.sources)]) {
    runs++
    const suffix = set === undefined ? '' : ` (${set.label})`
    const { errors, out } = lint(unit.files, set === undefined ? unit.flags : [...unit.flags, ...defineFlags(set)])
    if (errors.length > 0) {
      fail(`${unit.label}${suffix}: Verilator error\n    ${errors.join('\n    ')}`)
      continue
    }
    // A warning line, `%Warning-<code>: [<path>:<line>:<col>:] <message>`, capturing each part
    for (const m of out.matchAll(/^%Warning-(\w+):(?: ([^:\n]+):(\d+):(\d+):)? (.*)$/gm)) {
      const [, code, path, line, col, message] = m
      const file = path === undefined ? unit.label : repoPath(path)
      if (!inScope(file)) continue
      const finding = `LINT-1 ${code}: ${message}`
      const key = `${file}:${line}:${col} ${finding}`
      if (seen.has(key)) continue
      seen.add(key)
      record(file, finding + suffix, line)
    }
  }
}

for (const file of svFiles) {
  for (const { rule, finding } of scanFile(readFileSync(file, 'utf8'))) record(file, `${rule} ${finding}`)
}

let total = 0
for (const file of [...new Set([...svFiles, ...found.keys()])].sort()) {
  const findings = found.get(file) ?? []
  total += findings.length
  if (findings.length === 0) console.log(`PASS: ${file}`)
  for (const finding of findings.sort()) fail(`${file}: ${finding}`)
}

console.log(`\n${units.length} lint units (${runs} runs, with each set of views), ${svFiles.length} files scanned, ${total} findings in ${found.size} files; ${failed} failed (Verilator ${pin})`)
process.exit(failed > 0 ? 1 : 0)
