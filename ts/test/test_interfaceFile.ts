/**
 * Self-checking test for an interface's file (#260, types-and-blasted-ports spec §4.1). Under
 * the include guard, the file holds the interface's parameter comment, a package named
 * `interfaceName()` with its constants (#262; test_interfacePackages.ts covers the package's
 * constants and types) if it has constants or types (#290), and, if the interface declares
 * signals, its SV interface, `svInterfaceName()`, `<interfaceName()>_intf`, which every port and
 * local bundle names.
 *
 * Test 1: the file holds, in order, the guard, the parameter comment (sorted, without `name`),
 *         the package with its constants, and the SV interface inside a DECLFILENAME waiver with
 *         its reason
 * Test 2: an interface with no parameter but `name` has no parameter comment, and no package
 * Test 3: an interface with no signals, used through usePackage(), has the package and no SV
 *         interface
 * Test 4: ports and local bundles, one declared in a view among them, name `<NAME>_intf`, and
 *         each module includes `<NAME>.sv`
 * Test 5: in a run that imports an SV file that sets a `timescale, the package sits inside a
 *         TIMESCALEMOD waiver with its reason, and in a run without one it doesn't
 * Test 6: Verilator lints both designs clean under -Wall, and the file of the interface with no
 *         signals beside a module; with the TIMESCALEMOD waiver taken out, the second design fails
 *         on it
 * Test 7: an interface with no constants and no types writes no package (#290): with signals,
 *         only its SV interface, still `<NAME>_intf`, in a DECLFILENAME waiver that names the file
 *         after the interface; and no TIMESCALEMOD waiver in a run that imports a timescale.
 *         One with types and no constants writes its package
 * Test 8: Verilator lints a design with a no-package interface under -Wall, with and without the
 *         timescaled import
 * Test 9: an interface that declares no signals has no SV interface, so addInterface() throws on
 *         it: as a local bundle, in a view, as an interface port, and as an interface port of a
 *         module with noInterfacePorts, with constants or without. Its constants stay reachable
 *         through usePackage() (Test 3)
 */
import { Interface, Module, Expr, TSSV_ROOT, type NamedParameters } from 'tssv/lib/core/TSSV'
import { Enum } from 'tssv/lib/core/Types'
import { emittedFiles } from 'tssv/test/models/emitted'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { spawnSync } from 'child_process'

let passed = 0
let failed = 0

// The error a function throws, or '' if it throws none
function thrown (f: () => unknown): string {
  try {
    f()
  } catch (e) {
    return (e as Error).message
  }
  return ''
}

function check (label: string, ok: boolean, detail?: string): void {
  if (ok) {
    console.log(`PASS: ${label}`)
    passed++
  } else {
    console.error(`FAIL: ${label}${detail !== undefined ? `\n  ${detail}` : ''}`)
    failed++
  }
}

// ---- The designs --------------------------------------------------------------------------
// Src drives a PacketBus from its inputs, and Snk brings it out; Top joins the two with a local
// bundle. Every port is driven and used, so the files lint clean under -Wall.
interface PacketBusParameters extends NamedParameters { dataWidth: number, depth: number }

class PacketBus extends Interface {
  static takesName = true
  constructor (params: PacketBusParameters, role?: 'source' | 'sink') {
    super('PacketBus', params, role, { valid: { width: 1 }, data: { width: params.dataWidth } })
    this.modports = { source: { valid: 'output', data: 'output' }, sink: { valid: 'input', data: 'input' } }
  }
}

const BUS: PacketBusParameters = { name: 'pkt', dataWidth: 8, depth: 4 }

function src (): Module {
  const m = new Module({ name: 'Src' }, { valid: { direction: 'input' }, data: { direction: 'input', width: 8 } })
  m.addInterface('bus', new PacketBus(BUS, 'source'))
  m.addAssign({ in: new Expr('valid'), out: 'bus.valid' })
  m.addAssign({ in: new Expr('data'), out: 'bus.data' })
  return m
}

function snk (): Module {
  const m = new Module({ name: 'Snk' }, { valid_q: { direction: 'output' }, data_q: { direction: 'output', width: 8 } })
  m.addInterface('bus', new PacketBus(BUS, 'sink'))
  m.addAssign({ in: new Expr('bus.valid'), out: 'valid_q' })
  m.addAssign({ in: new Expr('bus.data'), out: 'data_q' })
  return m
}

// Top, and with `timescaled` an imported submodule from a file that sets a `timescale
function top (name: string, timescaled?: string): Module {
  const m = new Module({ name }, {
    valid: { direction: 'input' },
    data: { direction: 'input', width: 8 },
    out_valid: { direction: 'output' },
    out_data: { direction: 'output', width: 8 },
    ...(timescaled !== undefined ? { buf_q: { direction: 'output', width: 8 } } : {})
  })
  if (timescaled !== undefined) {
    m.addSystemVerilogSubmodule('u_buf', timescaled, {}, { d: 'data', q: 'buf_q' }, false, { moduleName: 'ts_buf' })
  }
  m.addInterface('b', new PacketBus(BUS))
  m.addSubmodule('u_src', src(), { valid: 'valid', data: 'data', bus: 'b' }, false)
  m.addSubmodule('u_snk', snk(), { bus: 'b', valid_q: 'out_valid', data_q: 'out_data' }, false)
  return m
}

// WiresTop passes its input through a local bundle of an interface with no constants and no types,
// and with `timescaled` also has an imported submodule from a file that sets a `timescale (#290)
const wires = (): Interface => new Interface('wires', { name: 'wires' }, undefined, { s: { width: 1 } })

function wiresTop (name: string, timescaled?: string): Module {
  const m = new Module({ name }, {
    a: { direction: 'input' },
    y: { direction: 'output' },
    ...(timescaled !== undefined ? { d: { direction: 'input', width: 8 }, q: { direction: 'output', width: 8 } } : {})
  })
  if (timescaled !== undefined) {
    m.addSystemVerilogSubmodule('u_buf', timescaled, {}, { d: 'd', q: 'q' }, false, { moduleName: 'ts_buf' })
  }
  m.addInterface('w', wires())
  m.addAssign({ in: new Expr('a'), out: 'w.s' })
  m.addAssign({ in: new Expr('w.s'), out: 'y' })
  return m
}

const scratch = mkdtempSync(join(tmpdir(), 'tssv-interfaceFile-'))
const timescaled = join(scratch, 'ts_buf.sv')
writeFileSync(timescaled, '`timescale 1ns / 1ps\nmodule ts_buf (\n  input logic [7:0] d,\n  output logic [7:0] q\n);\n  assign q = d;\nendmodule\n')

// Each line of `sv` that isn't blank, trimmed
const lines = (sv: string): string[] => sv.split('\n').map(l => l.trim()).filter(l => l !== '')

try {
  // ---- Test 1: the layout ---------------------------------------------------------------------
  const files = emittedFiles(top('Top'))
  const pkt = files.get('pkt.sv') ?? ''
  const got = lines(pkt)
  const guard = got.indexOf('`ifndef DEF__pkt__')
  const RULE = '// ------------------------------------------------------------------'
  // The package's constants, in their waiver (#262)
  const CONSTANTS = [
    '/* verilator lint_off UNUSEDPARAM */  // the parameters, for text that may name only some (LINT-3)',
    'localparam int unsigned dataWidth = 8;',
    'localparam int unsigned depth = 4;',
    '/* verilator lint_on UNUSEDPARAM */'
  ]
  const expected = [
    '`ifndef DEF__pkt__',
    '`define DEF__pkt__',
    RULE, '// Parameters', RULE, '// dataWidth = 8', '// depth = 4', RULE,
    'package pkt;',
    ...CONSTANTS,
    'endpackage',
    '/* verilator lint_off DECLFILENAME */  // the file is named after the package; the SV interface shares it (LINT-3)',
    'interface pkt_intf;'
  ]
  check('Test 1: under the guard, the parameter comment, the package with its constants, then the SV interface in its waiver',
    guard >= 0 && JSON.stringify(got.slice(guard, guard + expected.length)) === JSON.stringify(expected), pkt)
  check('Test 1: the comment leaves out name', !pkt.includes('// name ='), pkt)
  const tail = got.slice(-3)
  check('Test 1: the waiver ends after endinterface, inside the guard',
    JSON.stringify(tail) === JSON.stringify(['endinterface', '/* verilator lint_on DECLFILENAME */', '`endif //!DEF__pkt__']), tail.join('\n'))
  check('Test 1: the SV interface keeps its signals and modports',
    pkt.includes('logic [7:0] data;') && /modport source\s*\(/.test(pkt) && /modport sink\s*\(/.test(pkt), pkt)
  check('Test 1: one file for the interface, named after the package', [...files.keys()].filter(f => f.startsWith('pkt')).join(' ') === 'pkt.sv',
    [...files.keys()].join(' '))

  // ---- Test 2: no parameter but name -------------------------------------------------------------
  const plain = new Module({ name: 'Plain' })
  plain.addInterface('f', new Interface('flit', { name: 'my_flit' }, undefined, { data: { width: 8 } }))
  const flit = emittedFiles(plain).get('my_flit.sv') ?? ''
  check('Test 2: an interface with no parameter but name has no parameter comment, and no package',
    !flit.includes('Parameters') && !/\bpackage\b/.test(flit) && /^interface my_flit_intf;$/m.test(flit), flit)

  // ---- Test 3: no signals ------------------------------------------------------------------------
  const holder = new Module({ name: 'Holder' })
  holder.usePackage(new Interface('consts', { width: 8 }))
  const consts = emittedFiles(holder).get('consts_8.sv') ?? ''
  check('Test 3: an interface with no signals, used through usePackage(), has its package and no SV interface',
    /^package consts_8;$/m.test(consts) && /^endpackage$/m.test(consts) && !/\binterface\b|DECLFILENAME/.test(consts), consts)

  // ---- Test 4: ports and local bundles -----------------------------------------------------------
  const decl = (file: string, re: RegExp): boolean => re.test(files.get(file) ?? '')
  check('Test 4: an interface port names pkt_intf', decl('Src.sv', /^\s*pkt_intf\.source bus\b/m) && decl('Snk.sv', /^\s*pkt_intf\.sink bus\b/m),
    `${files.get('Src.sv') ?? ''}${files.get('Snk.sv') ?? ''}`)
  check('Test 4: a local bundle names pkt_intf', decl('Top.sv', /^\s*pkt_intf b \(\);/m), files.get('Top.sv'))
  check('Test 4: each module includes pkt.sv', ['Src.sv', 'Snk.sv', 'Top.sv'].every(f => decl(f, /`include "pkt\.sv"/)))
  const viewed = new Module({ name: 'Viewed' })
  viewed.inView(['TSSV_SIM'], () => { viewed.addInterface('vb', new PacketBus(BUS)) })
  const viewedSV = emittedFiles(viewed).get('Viewed.sv') ?? ''
  check('Test 4: a local bundle declared in a view names pkt_intf', /`ifdef TSSV_SIM\s+pkt_intf vb \(\);/.test(viewedSV), viewedSV)

  // ---- Test 5: the TIMESCALEMOD waiver -----------------------------------------------------------
  const out = join(scratch, 'timescaled')
  top('TopT', timescaled).writeSystemVerilogFiles(out)
  const pktT = readFileSync(join(out, 'pkt.sv'), 'utf8')
  check('Test 5: with an imported file that sets a timescale, the package sits inside a TIMESCALEMOD waiver',
    lines(pktT).join('\n').includes([
      '/* verilator lint_off TIMESCALEMOD */  // an imported file sets a timescale; this package, compiled before it, has none (LINT-3)',
      'package pkt;',
      ...CONSTANTS,
      'endpackage',
      '/* verilator lint_on TIMESCALEMOD */'
    ].join('\n')), pktT)
  check('Test 5: without one, there is no TIMESCALEMOD waiver', !pkt.includes('TIMESCALEMOD'), pkt)

  // ---- Test 6: Verilator -------------------------------------------------------------------------
  const verilator = spawnSync('verilator', ['--version'], { encoding: 'utf8' }).status === 0
  const lint = (dir: string, topName: string, extra: string[] = []): { ok: boolean, out: string } => {
    const run = spawnSync('verilator', ['--lint-only', '-Wall', `${TSSV_ROOT}/doc/rtl-style/sv-style/common_waivers.vlt`,
      '--top-module', topName, '+define+USE_INCLUDES', `+incdir+${dir}`, ...extra, join(dir, `${topName}.sv`)], { encoding: 'utf8' })
    return { ok: run.status === 0, out: `${run.stdout}${run.stderr}` }
  }
  if (verilator) {
    const plainDir = join(scratch, 'plain')
    top('Top').writeSystemVerilogFiles(plainDir)
    const r1 = lint(plainDir, 'Top')
    check('Test 6: the design without an import lints clean', r1.ok, r1.out)
    const r2 = lint(out, 'TopT')
    check('Test 6: the design with the timescaled import lints clean', r2.ok, r2.out)
    // A package without an SV interface lints beside a module that includes its file
    writeFileSync(join(scratch, 'consts_8.sv'), consts)
    writeFileSync(join(scratch, 'consts_user.sv'), '`include "consts_8.sv"\nmodule consts_user (\n  input logic a,\n  output logic y\n);\n  assign y = a;\nendmodule\n')
    const r3 = spawnSync('verilator', ['--lint-only', '-Wall', `+incdir+${scratch}`, join(scratch, 'consts_user.sv')], { encoding: 'utf8' })
    check('Test 6: the file of an interface with no signals lints clean beside a module', r3.status === 0, `${r3.stdout}${r3.stderr}`)
    writeFileSync(join(out, 'pkt.sv'), pktT.split('\n').filter(l => !l.includes('TIMESCALEMOD')).join('\n'))
    const r4 = lint(out, 'TopT')
    check('Test 6: without the waiver, Verilator flags the package with TIMESCALEMOD', !r4.ok && r4.out.includes('TIMESCALEMOD'), r4.out)
  } else {
    console.log('SKIP: Verilator lints (verilator not found)')
  }

  // ---- Test 7: no package for an interface with no constants and no types -----------------------
  const wiresFiles = emittedFiles(wiresTop('WiresTop'))
  const wiresSV = wiresFiles.get('wires.sv') ?? ''
  check('Test 7: an interface with no constants and no types writes no package', !/\bpackage\b/.test(wiresSV), wiresSV)
  const wiresLines = lines(wiresSV)
  const wiresAt = wiresLines.indexOf('`define DEF__wires__')
  check('Test 7: its file holds its SV interface, still named wires_intf, in a waiver that names the file after the interface',
    wiresAt >= 0 && JSON.stringify(wiresLines.slice(wiresAt + 1, wiresAt + 3)) === JSON.stringify([
      '/* verilator lint_off DECLFILENAME */  // the file has the interface\'s name, without _intf (LINT-3)',
      'interface wires_intf;'
    ]) && JSON.stringify(wiresLines.slice(-3)) === JSON.stringify(['endinterface', '/* verilator lint_on DECLFILENAME */', '`endif //!DEF__wires__']), wiresSV)
  check('Test 7: the file keeps its name, wires.sv, and the module names wires_intf and includes it',
    [...wiresFiles.keys()].join(' ') === 'wires.sv WiresTop.sv' && /^\s*wires_intf w \(\);/m.test(wiresFiles.get('WiresTop.sv') ?? '') &&
      (wiresFiles.get('WiresTop.sv') ?? '').includes('`include "wires.sv"'), [...wiresFiles.keys()].join(' '))
  const typedHolder = new Module({ name: 'TypedHolder' })
  const typed = new Interface('typed', { name: 'typed' }, undefined, { k: { width: 1 } })
  typed.types = { kind_e: new Enum('kind_e', 1, { A: 0, B: 1 }) }
  typedHolder.addInterface('t', typed)
  const typedSV = emittedFiles(typedHolder).get('typed.sv') ?? ''
  check('Test 7: an interface with types and no constants writes its package, with the types and no constants',
    /^package typed;$/m.test(typedSV) && typedSV.includes('typedef enum') && !typedSV.includes('localparam') &&
      typedSV.includes('// the file is named after the package; the SV interface shares it (LINT-3)'), typedSV)
  const wiresOut = join(scratch, 'wiresTimescaled')
  wiresTop('WiresTopT', timescaled).writeSystemVerilogFiles(wiresOut)
  const wiresT = readFileSync(join(wiresOut, 'wires.sv'), 'utf8')
  check('Test 7: in a run that imports a timescale, a file with no package has no TIMESCALEMOD waiver',
    !wiresT.includes('TIMESCALEMOD') && !/\bpackage\b/.test(wiresT), wiresT)

  // ---- Test 8: Verilator, with no package --------------------------------------------------------
  if (verilator) {
    const wiresDir = join(scratch, 'wires')
    wiresTop('WiresTop').writeSystemVerilogFiles(wiresDir)
    const r1 = lint(wiresDir, 'WiresTop')
    check('Test 8: a module that instances an interface with no package lints clean', r1.ok, r1.out)
    const r2 = lint(wiresOut, 'WiresTopT')
    check('Test 8: so does the design with the timescaled import', r2.ok, r2.out)
  } else {
    console.log('SKIP: Verilator lints with no package (verilator not found)')
  }

  // ---- Test 9: no signals, no SV interface to declare ----------------------------------------------
  const noSignals = (what: string, add: (m: Module) => void, name: string): void => {
    const msg = thrown(() => { add(new Module({ name: 'NoSignals' })) })
    check(`Test 9: addInterface() throws on ${what}`, new RegExp(`^NoSignals\\.\\w+: interface ${name} declares no signals, so it has no SV interface, ` +
      `${name}_intf, to declare \\(types-and-blasted-ports spec §4\\.1\\)\\. Use usePackage\\(\\) for its types and constants$`).test(msg), msg === '' ? 'did not throw' : msg)
  }
  noSignals('a local bundle of an interface with constants and no signals', m => m.addInterface('c', new Interface('consts', { width: 8 })), 'consts_8')
  noSignals('a local bundle of an interface with neither constants, types nor signals',
    m => m.addInterface('n', new Interface('nothing', { name: 'nothing', mode: 'fast' })), 'nothing')
  noSignals('a local bundle declared in a view', m => { m.inView(['TSSV_SIM'], () => { m.addInterface('v', new Interface('consts', { width: 8 })) }) }, 'consts_8')
  noSignals('an interface port', m => m.addInterface('p', new Interface('consts', { width: 8 }, 'inward')), 'consts_8')
  noSignals('an interface port of a module with noInterfacePorts', m => {
    m.setNoInterfacePorts()
    m.addInterface('p', new Interface('consts', { width: 8 }, 'inward'))
  }, 'consts_8')
} finally {
  rmSync(scratch, { recursive: true, force: true })
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
