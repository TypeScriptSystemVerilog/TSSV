#!/usr/bin/env node
// Prints the sets of views to lint each lint unit with, for scripts/lint-sv.sh: one line per unit
// and set, `<unit>\t<label>\t<flags>`, for each unit that reaches a module with views (viewSets()
// in doc/rtl-style/tools/verilator.mjs, doc/framework/concepts.md §9). <label> names the set, as
// in "with TSSV_XILINX defined", and <flags> are its `+define+` flags, separated by spaces. A unit
// is a .sv top, or a Verilator filelist whose .sv files are its sources.
//
// Usage: node scripts/view-sets.mjs <unit>...
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { defineFlags, viewSets } from '../doc/rtl-style/tools/verilator.mjs'

for (const unit of process.argv.slice(2)) {
  // A filelist's sources: its .sv lines, relative to its own directory as -F reads them
  const sources = unit.endsWith('.f')
    ? readFileSync(unit, 'utf8').split('\n').map((l) => l.trim())
      .filter((l) => l.endsWith('.sv') && !l.startsWith('//') && !l.startsWith('-'))
      .map((l) => join(dirname(unit), l))
    : [unit]
  for (const set of viewSets(sources)) console.log([unit, set.label, defineFlags(set).join(' ')].join('\t'))
}
