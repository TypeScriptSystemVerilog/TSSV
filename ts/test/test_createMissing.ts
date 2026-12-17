/**
 * Self-checking test for the local bundle that addSubmodule()'s createMissing makes for a child's
 * interface port (#259, doc/framework/concepts.md §5, types-and-blasted-ports spec §3.3). The bundle
 * is a copy of the port, of the port's interface class, without its role, so it keeps the class's
 * interface name and binds.
 *
 * Test 1: #259's reproducer, an interface class that overrides interfaceName(): the bundle is of
 *         the class, has no role, leaves the child's port its role, and is declared by its name
 * Test 2: an interface class that opts in to a name (#179): the bundle is of the class and keeps
 *         the name
 * Test 3: an Interface built directly: the bundle writes the same SV as the port, so the two share
 *         one interface file, with the port's modports
 * Test 4: the interface file that a parent writes has the port's modports when the child is in
 *         `omit`, so that the bundle, not the child's port, is what the file is written from (#311)
 */
import { Interface, Module, type NamedParameters, type TSSVParameters } from 'tssv/lib/core/TSSV'
import { emittedFiles } from 'tssv/test/models/emitted'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { basename, join } from 'path'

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

// Runs fn, and checks that it doesn't throw
function bind (label: string, fn: () => unknown): boolean {
  try {
    fn()
    check(label, true)
    return true
  } catch (e) {
    check(label, false, (e instanceof Error) ? e.message : String(e))
    return false
  }
}

// A module's interfaces, which are protected
const interfacesOf = (m: Module): Record<string, Interface> => (m as unknown as { interfaces: Record<string, Interface> }).interfaces

// ---- Test 1: #259's reproducer ----------------------------------------------------------------
// As the issue gives it, except that Gen opts in to its name: since #179, a class that sets a
// name without opting in throws.
interface PacketBusParameters extends TSSVParameters { dataWidth: 8 | 16 }

// An interface class that names itself after what its parameter means
class PacketBus extends Interface {
  constructor (params: PacketBusParameters, role?: 'outward' | 'inward') {
    super('PacketBus', params, role)
    this.signals = { valid: { width: 1 }, data: { width: Number(params.dataWidth) } }
    this.modports = { outward: { valid: 'output', data: 'output' }, inward: { valid: 'input', data: 'input' } }
  }

  interfaceName (): string { return `PacketBus_d${String(this.params.dataWidth)}` }
}

class Gen extends Module {
  static takesName = true
  constructor () {
    super({ name: 'Gen' })
    this.IOs = { clk: { direction: 'input', isClock: 'posedge' } }
    this.addInterface('out', new PacketBus({ dataWidth: 8 }, 'outward'))
  }
}

const top = new Module({ name: 'Top' }, { clk: { direction: 'input', isClock: 'posedge' } })
const gen = new Gen()
if (bind('Test 1: createMissing binds a port of a class that overrides interfaceName()',
  () => top.addSubmodule('u_gen', gen, {}, true, true))) {
  const bundle = interfacesOf(top).out
  check('Test 1: the bundle is of the port\'s class, and is named by it',
    bundle instanceof PacketBus && bundle.constructor === PacketBus && bundle.interfaceName() === 'PacketBus_d8',
    `${bundle.constructor.name} ${bundle.interfaceName()}`)
  check('Test 1: the bundle has no role, and the child\'s port keeps its own',
    bundle !== interfacesOf(gen).out && bundle.role === undefined && interfacesOf(gen).out.role === 'outward',
    `${String(bundle.role)} ${String(interfacesOf(gen).out.role)}`)
  const files = emittedFiles(top)
  check('Test 1: Top declares the bundle by the class\'s name, and the two share one interface file',
    /^\s*PacketBus_d8_intf\s+out\s*\(\s*\)\s*;/m.test(files.get('Top.sv') ?? '') &&
      [...files.keys()].filter(f => f.startsWith('PacketBus')).join(' ') === 'PacketBus_d8.sv',
    [...files.keys()].join(' '))
}

// ---- Test 2: an interface class that opts in to a name ----------------------------------------
interface NamedBusParameters extends NamedParameters { width: number }

class NamedBus extends Interface {
  static takesName = true
  constructor (params: NamedBusParameters, role?: 'outward' | 'inward') {
    super('NamedBus', params, role, { data: { width: params.width } })
    this.modports = { outward: { data: 'output' }, inward: { data: 'input' } }
  }
}

const namedParent = new Module({ name: 'named_parent' })
const namedChild = new Module({ name: 'named_child' })
namedChild.addInterface('p', new NamedBus({ name: 'my_bus', width: 8 }, 'inward'))
if (bind('Test 2: createMissing binds a port of a class that takes a name',
  () => namedParent.addSubmodule('u_child', namedChild, {}, true, true))) {
  const bundle = interfacesOf(namedParent).p
  check('Test 2: the bundle is of the port\'s class, keeps its name, and has no role',
    bundle instanceof NamedBus && bundle.interfaceName() === 'my_bus' && bundle.role === undefined,
    `${bundle.constructor.name} ${bundle.interfaceName()} ${String(bundle.role)}`)
}

// ---- Test 3: an Interface built directly ------------------------------------------------------
const flit = new Interface('flit', { W: 8 }, 'inward', { data: { width: 8 }, valid: { width: 1 } })
flit.modports = { inward: { data: 'input', valid: 'input' }, outward: { data: 'output', valid: 'output' } }
const plainParent = new Module({ name: 'plain_parent' })
const plainChild = new Module({ name: 'plain_child' })
plainChild.addInterface('f', flit)
if (bind('Test 3: createMissing binds a port built as a plain Interface',
  () => plainParent.addSubmodule('u_child', plainChild, {}, true, true))) {
  check('Test 3: the bundle is a plain Interface without a role',
    interfacesOf(plainParent).f.constructor === Interface && interfacesOf(plainParent).f.role === undefined)
  let files = new Map<string, string>()
  bind('Test 3: the bundle and the port write the same SV, so writing the design doesn\'t throw',
    () => { files = emittedFiles(plainParent) })
  check('Test 3: they share one interface file, which has the port\'s modports',
    (files.get('flit_8.sv') ?? '').includes('modport inward') && [...files.keys()].filter(f => f.startsWith('flit')).length === 1,
    [...files.keys()].join(' '))
}

// ---- Test 4: the child in omit ------------------------------------------------------------------
const omitTop = new Module({ name: 'OmitTop' }, { clk: { direction: 'input', isClock: 'posedge' } })
const omitted = new Gen()
omitTop.addSubmodule('u_gen', omitted, {}, true, true)
const omitDir = mkdtempSync(join(tmpdir(), 'createMissing-'))
try {
  const files = omitTop.writeSystemVerilogFiles(omitDir, { omit: [omitted] }).map(f => basename(f))
  check('Test 4: the child in omit isn\'t written, and its port\'s interface is', files.join(' ') === 'PacketBus_d8.sv OmitTop.sv', files.join(' '))
  const intf = readFileSync(join(omitDir, 'PacketBus_d8.sv'), 'utf8')
  check('Test 4: the interface file has the port\'s modports', intf.includes('modport outward') && intf.includes('modport inward'), intf)
} finally {
  rmSync(omitDir, { recursive: true, force: true })
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
