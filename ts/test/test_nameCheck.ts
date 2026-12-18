/**
 * Self-checking test for the check that one name is one definition (#122, doc/framework/concepts.md
 * §2 and §7). Two modules in one design may share a name only if they are the same class with the
 * same parameter values, and so may two interfaces (types-and-blasted-ports spec §3.2). Otherwise
 * the call that joins them throws, naming both classes, both parameter sets and where each sits.
 *
 * Test 1: #122's reproducer, explicit names: two classes named leaf throw, and the call that
 *         throws records nothing
 * Test 2: one class with two parameter sets and one name, explicit or derived, throws; #122's
 *         reproducer with derived names now gives two names
 * Test 3: one class with the same parameter values shares one definition
 * Test 4: a collision between distant branches, one made below a module that already has a
 *         parent, and one with the top itself
 * Test 5: interfaces: two classes, one class with two parameter sets under a derived name and
 *         under a name the class sets (#179), a binding, one shared definition, and createMissing's bundle
 * Test 6: imported SV modules: one file shares a definition whatever the overrides; two files
 *         that declare one module, or an import and a TSSV module, throw
 * Test 7: Module and Interface objects built directly share a name only if they write the same SV,
 *         which writeSystemVerilogFiles() checks
 * Test 8: below two modules of one name, and below a module in omit, the objects are compared
 *         too, though only one of them is written (#308)
 * Test 9: two files that declare one module, in two branches of one views() call, throw (#308)
 * Test 10: the errors: a long parameter value is cut short, two classes of one name from one file
 *          are said to be two classes, and two imports get the rule for imports (#308)
 * Test 11: plain objects whose parameters differ only as 8n and 8 are one definition (#308)
 * Test 12: a module or interface named like an interface's SV interface, <name>_intf, throws (#308)
 * Test 13: two interfaces of one class and parameter values that use different types throw, also
 *          when only a type of another package differs (#308)
 * Test 14: a type, or an interface with a typed signal, as a module parameter: a derived name, a
 *          readable parameter comment, and two names for two types (#308)
 */
import { Interface, Module, type NamedParameters, type TSSVParameters } from 'tssv/lib/core/TSSV'
import { Enum, PackedStruct, type SVType } from 'tssv/lib/core/Types'
import { RegisterBlock } from 'tssv/lib/core/Registers'
import { Memory } from 'tssv/lib/interfaces/Memory'
import { emittedFiles } from 'tssv/test/models/emitted'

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

// Checks that fn throws with a message holding each of `parts`
function expectThrow (label: string, fn: () => unknown, parts: string[]): void {
  try {
    fn()
    check(label, false, 'did not throw')
  } catch (e) {
    const got = (e instanceof Error) ? e.message : String(e)
    const missing = parts.filter(p => !got.includes(p))
    check(label, missing.length === 0, `missing ${missing.map(p => `'${p}'`).join(', ')} in '${got}'`)
  }
}

function expectNoThrow (label: string, fn: () => unknown): void {
  try {
    fn()
    check(label, true)
  } catch (e) {
    check(label, false, (e instanceof Error) ? e.message : String(e))
  }
}

// The module names a design's files define, in the order written
const modulesIn = (m: Module): string[] =>
  [...emittedFiles(m).values()].flatMap(sv => [...sv.matchAll(/^module (\S+)/gm)].map(x => x[1]))

const rule = 'may share a name only if they are the same class with the same parameter values'

// ---- Test 1: the reproducer's explicit names ---------------------------------------------------
// Test classes that name themselves opt in to name (#179)
class Leaf8 extends Module { static takesName = true; constructor () { super({ name: 'leaf' }); this.IOs = { a: { direction: 'input', width: 8 } } } }
class Leaf4 extends Module { static takesName = true; constructor () { super({ name: 'leaf' }); this.IOs = { a: { direction: 'input', width: 4 } } } }
const top2 = new Module({ name: 'top2' }, { a8: { direction: 'input', width: 8 }, a4: { direction: 'input', width: 4 } })
top2.addSubmodule('u8', new Leaf8(), { a: 'a8' }, false)
expectThrow('Test 1: two classes named leaf throw, naming both classes, parameter sets and paths',
  () => top2.addSubmodule('u4', new Leaf4(), { a: 'a4' }, false),
  ['two different modules are named leaf: Leaf8 {} at top2.u8, and Leaf4 {} at top2.u4', `Two modules in one design ${rule}`])
check('Test 1: the call that threw added no instance', modulesIn(top2).join(' ') === 'leaf top2' &&
  !(emittedFiles(top2).get('top2.sv') ?? '').includes('u4'))

// ---- Test 2: one class, two parameter sets ----------------------------------------------------
class Leaf extends Module {
  static takesName = true
  constructor (params: NamedParameters) {
    super(params)
    this.IOs = { a: { direction: 'input', width: 4 } }
  }
}
const top = (name: string): Module => new Module({ name }, { a: { direction: 'input', width: 4 } })

const explicit = top('explicit')
explicit.addSubmodule('u0', new Leaf({ name: 'leaf', depth: 2 }), {})
expectThrow('Test 2: an explicit name on two parameter sets throws',
  () => explicit.addSubmodule('u1', new Leaf({ name: 'leaf', depth: 3 }), {}),
  ['two different modules are named leaf: Leaf {"depth":2} at explicit.u0, and Leaf {"depth":3} at explicit.u1'])

// Parameter sets that still share a derived name (concepts.md §2)
const derived = top('derived')
const ab = new Leaf({ p: 'a_b', q: 'c' })
derived.addSubmodule('u0', ab, {})
check('Test 2: { p: \'a_b\', q: \'c\' } and { p: \'a\', q: \'b_c\' } share a derived name', ab.name === new Leaf({ p: 'a', q: 'b_c' }).name)
expectThrow('Test 2: a derived name that two parameter sets share throws',
  () => derived.addSubmodule('u1', new Leaf({ p: 'a', q: 'b_c' }), {}),
  ['two different modules are named Leaf_a_b_c: Leaf {"p":"a_b","q":"c"} at derived.u0, and Leaf {"p":"a","q":"b_c"} at derived.u1'])
derived.addSubmodule('u2', new Leaf({ w: '8' }), {})
expectThrow('Test 2: 8 and \'8\' share a derived name and throw',
  () => derived.addSubmodule('u3', new Leaf({ w: 8 }), {}),
  ['two different modules are named Leaf_8: Leaf {"w":"8"} at derived.u2, and Leaf {"w":8} at derived.u3'])

// The reproducer's derived names: two register maps give two names since #123. createMissing's
// bundle is a copy of the port, of the port's class, Memory, so both blocks' buses are one definition
const block = (regs: Record<string, bigint>): RegisterBlock<Record<string, bigint>> =>
  new RegisterBlock({ busAddressWidth: 32 }, { wordSize: 32, addrMap: regs, registers: {} }, new Memory())
const repro = new Module({ name: 'top' }, {
  clk: { direction: 'input', isClock: 'posedge' },
  rst_b: { direction: 'input', isReset: 'lowasync' }
})
expectNoThrow('Test 2: the reproducer\'s two register blocks elaborate', () => {
  repro.addSubmodule('u_a', block({ A: 0n }), {}, true, true)
  repro.addSubmodule('u_b', block({ B: 0n, C: 4n }), {}, true, true)
})
const reproModules = modulesIn(repro)
check('Test 2: the reproducer\'s two register blocks are written as two modules',
  reproModules.length === 3 && reproModules.filter(n => n.startsWith('RegisterBlock_32_Memory_little_')).length === 2, reproModules.join(' '))

// ---- Test 3: one class, one parameter set -----------------------------------------------------
const shared = top('shared')
const leaves = [new Leaf({ depth: 2 }), new Leaf({ depth: 2 })]
expectNoThrow('Test 3: two objects of one class and parameter set elaborate', () => {
  shared.addSubmodule('u0', leaves[0], {})
  shared.addSubmodule('u1', leaves[1], {})
})
const sharedFiles = emittedFiles(shared)
check('Test 3: they share one definition', modulesIn(shared).join(' ') === 'Leaf_2 shared' &&
  [...(sharedFiles.get('shared.sv') ?? '').matchAll(/^\s*Leaf_2 u\d/gm)].length === 2)

// ---- Test 4: where the two sit ----------------------------------------------------------------
// leaf deep in two branches, joined by the top
const midA = new Module({ name: 'mid_a' }, { a: { direction: 'input', width: 8 } })
midA.addSubmodule('u_x', new Leaf8(), {})
const inner = new Module({ name: 'inner' }, { a: { direction: 'input', width: 4 } })
inner.addSubmodule('u_z', new Leaf4(), {})
const midB = new Module({ name: 'mid_b' }, { a: { direction: 'input', width: 4 } })
midB.addSubmodule('u_y', inner, {})
const far = new Module({ name: 'far' }, { a: { direction: 'input', width: 8 }, b: { direction: 'input', width: 4 } })
far.addSubmodule('u_a', midA, {})
expectThrow('Test 4: a collision between distant branches names both paths',
  () => far.addSubmodule('u_b', midB, { a: 'b' }),
  ['Leaf8 {} at far.u_a.u_x, and Leaf4 {} at far.u_b.u_y.u_z'])

// leaf added below a module that already has a parent
const late = new Module({ name: 'late' }, { a: { direction: 'input', width: 8 }, b: { direction: 'input', width: 4 } })
const mid = new Module({ name: 'mid' }, { b: { direction: 'input', width: 4 } })
late.addSubmodule('u_m', mid, {})
late.addSubmodule('u_l', new Leaf8(), {})
expectThrow('Test 4: a collision made below a module that already has a parent throws',
  () => mid.addSubmodule('u_l', new Leaf4(), { a: 'b' }),
  ['Leaf8 {} at late.u_l, and Leaf4 {} at late.u_m.u_l'])

// the top itself
const selfNamed = new Module({ name: 'leaf' }, { a: { direction: 'input', width: 8 } })
expectThrow('Test 4: a submodule with the top\'s name throws',
  () => selfNamed.addSubmodule('u0', new Leaf8(), {}),
  ['two different modules are named leaf: Module {} at leaf, and Leaf8 {} at leaf.u0'])

// two classes of one name from one file say that they are two classes
const LeafA = class Twin extends Module { static takesName = true; constructor () { super({ name: 'twin' }) } }
const LeafB = class Twin extends Module { static takesName = true; constructor () { super({ name: 'twin' }); this.IOs = { a: { direction: 'input' } } } }
const twins = new Module({ name: 'twins' }, { a: { direction: 'input' } })
twins.addSubmodule('u0', new LeafA(), {})
expectThrow('Test 10: two classes of one name from one file are said to be two classes',
  () => twins.addSubmodule('u1', new LeafB(), {}),
  ['Twin {} at twins.u0, and Twin {} at twins.u1. These are two classes, both named Twin in ts/test/test_nameCheck.ts: two declarations of one name'])

// ---- Test 5: interfaces -----------------------------------------------------------------------
// Two classes whose SV interfaces are both bus_8
const busSignals = { d: { width: 8 } }
const busModports = { outward: { d: 'output' as const }, inward: { d: 'input' as const } }
class BusA extends Interface {
  constructor (role?: string) {
    super('bus', { W: 8 }, role, busSignals)
    this.modports = busModports
  }
}
class BusB extends Interface {
  constructor (role?: string) {
    super('bus', { W: 8 }, role, { d: { width: 8 }, v: { width: 1 } })
    this.modports = { outward: { d: 'output', v: 'output' }, inward: { d: 'input', v: 'input' } }
  }
}
// A module with one port of the interface `intf` makes
const portOf = (name: string, intf: Interface): Module => {
  const m = new Module({ name })
  m.addInterface('p', intf)
  return m
}
const twoBuses = new Module({ name: 'two_buses' })
twoBuses.addSubmodule('u_x', portOf('x', new BusA('inward')), {}, false)
expectThrow('Test 5: two interface classes with one name throw, naming both and where each sits',
  () => twoBuses.addSubmodule('u_y', portOf('y', new BusB('inward')), {}, false),
  ['two different interfaces are named bus_8: BusA {"W":8} at two_buses.u_x.p, and BusB {"W":8} at two_buses.u_y.p',
    `Two interfaces in one design ${rule}`])
const oneModule = new Module({ name: 'one_module' })
oneModule.addInterface('p', new BusA('inward'))
expectThrow('Test 5: two interface classes with one name in one module throw',
  () => oneModule.addInterface('q', new BusB('inward')),
  ['BusA {"W":8} at one_module.p, and BusB {"W":8} at one_module.q'])

// A binding between them: the names match, so only this check tells them apart
const binder = new Module({ name: 'binder' })
binder.addInterface('p', new BusA())
expectThrow('Test 5: a binding between two interface classes with one name throws',
  () => binder.addSubmodule('u_y', portOf('y', new BusB('inward')), { p: 'p' }, false),
  ['BusA {"W":8} at binder.p, and BusB {"W":8} at binder.u_y.p'])

// One class, two parameter sets, one derived name: the values are joined in insertion order
class Pair extends Interface {
  constructor (params: TSSVParameters, role?: string) {
    super('pair', params, role, { d: { width: Number(params.a) } })
    this.modports = { inward: { d: 'input' } }
  }
}
const pairs = new Module({ name: 'pairs' })
pairs.addSubmodule('u0', portOf('p0', new Pair({ a: 1, b: 2 }, 'inward')), {}, false)
check('Test 5: { a: 1, b: 2 } and { b: 1, a: 2 } share an interface name',
  new Pair({ a: 1, b: 2 }).interfaceName() === new Pair({ b: 1, a: 2 }).interfaceName())
expectThrow('Test 5: two parameter sets with one derived interface name throw',
  () => pairs.addSubmodule('u1', portOf('p1', new Pair({ b: 1, a: 2 }, 'inward')), {}, false),
  ['two different interfaces are named pair_1_2: Pair {"a":1,"b":2} at pairs.u0.p, and Pair {"a":2,"b":1} at pairs.u1.p'])

// A class that names itself with #179's opt-in name: PacketBus_d8 whatever `flags` is
class PacketBus extends Interface {
  static takesName = true
  constructor (params: { dataWidth: number, flags: boolean }, role?: string) {
    super('PacketBus', { name: `PacketBus_d${params.dataWidth}`, ...params }, role,
      { data: { width: params.dataWidth }, ...(params.flags ? { flags: { width: 2 } } : {}) })
    this.modports = { inward: Object.fromEntries(Object.keys(this.signals).map(k => [k, 'input' as const])) }
  }
}
const packets = new Module({ name: 'packets' })
packets.addSubmodule('u0', portOf('k0', new PacketBus({ dataWidth: 8, flags: false }, 'inward')), {}, false)
expectThrow('Test 5: a name the class sets, on two parameter sets, throws',
  () => packets.addSubmodule('u1', portOf('k1', new PacketBus({ dataWidth: 8, flags: true }, 'inward')), {}, false),
  ['two different interfaces are named PacketBus_d8: PacketBus {"dataWidth":8,"flags":false} at packets.u0.p, ' +
    'and PacketBus {"dataWidth":8,"flags":true} at packets.u1.p'])

// One class and parameter set in two modules: one file. createMissing's bundle counts as BusA.
const sharedBus = new Module({ name: 'shared_bus' })
expectNoThrow('Test 5: one interface class and parameter set elaborate in two modules, with createMissing', () => {
  sharedBus.addSubmodule('u_x', portOf('x', new BusA('inward')), {}, true, true)
  sharedBus.addSubmodule('u_w', portOf('w', new BusA('outward')), {}, true, true)
})
const busFiles = [...emittedFiles(sharedBus).keys()]
check('Test 5: they share one file', busFiles.filter(f => f === 'bus_8.sv').length === 1 && busFiles.length === 4, busFiles.join(' '))

// ---- Test 6: imported SV modules --------------------------------------------------------------
const importer = (name: string): Module => new Module({ name }, { a: { direction: 'input', width: 8 }, y: { direction: 'output', width: 8 } })
const fileA = '$TSSV_ROOT/ts/test/nameCheck/adder_a.sv'
const fileB = '$TSSV_ROOT/ts/test/nameCheck/adder_b.sv'

const overrides = importer('overrides')
overrides.addSignal('y1', { width: 4 })
overrides.addSignal('a1', { width: 4 })
expectNoThrow('Test 6: one file\'s module, with two sets of overrides, elaborates', () => {
  overrides.addSystemVerilogSubmodule('u0', fileA, { W: 8 }, { a: 'a', y: 'y' }, false, { moduleName: 'adder' })
  overrides.addSystemVerilogSubmodule('u1', fileA, { W: 4 }, { a: 'a1', y: 'y1' }, false, { moduleName: 'adder' })
})
const overridesSV = emittedFiles(overrides).get('overrides.sv') ?? ''
check('Test 6: the two instances share the file, each with its overrides',
  /adder\s*#\(\s*\.W\(8\)\s*\)\s*u0/.test(overridesSV) && /adder\s*#\(\s*\.W\(4\)\s*\)\s*u1/.test(overridesSV) &&
  [...emittedFiles(overrides).keys()].join(' ') === 'adder_a.sv overrides.sv')

const twoFiles = importer('two_files')
twoFiles.addSystemVerilogSubmodule('u0', fileA, {}, { a: 'a', y: 'y' }, false, { moduleName: 'adder' })
expectThrow('Test 6: one module name from two files throws, naming both files',
  () => twoFiles.addSystemVerilogSubmodule('u1', fileB, {}, { a: 'a', y: 'y' }, false, { moduleName: 'adder' }),
  ['two different modules are named adder: a module imported from ', 'ts/test/nameCheck/adder_a.sv at two_files.u0, and a module imported from ',
    'ts/test/nameCheck/adder_b.sv at two_files.u1',
    'An imported module is one definition with another only if one file, by its real path, declares both'])

class Adder extends Module { static takesName = true; constructor () { super({ name: 'adder' }); this.IOs = { a: { direction: 'input', width: 8 } } } }
const mixed = importer('mixed')
mixed.addSubmodule('u0', new Adder(), {}, false)
expectThrow('Test 6: an import and a TSSV module with one name throw',
  () => mixed.addSystemVerilogSubmodule('u1', fileA, {}, { a: 'a', y: 'y' }, false, { moduleName: 'adder' }),
  ['two different modules are named adder: Adder {} at mixed.u0, and a module imported from '])

// ---- Test 7: Module and Interface objects built directly -------------------------------------
const plainLeaf = (width: number, body = ''): Module => new Module({ name: 'plain' }, { a: { direction: 'input', width } }, {}, body)
const samePlain = new Module({ name: 'same_plain' }, { a: { direction: 'input', width: 8 } })
samePlain.addSubmodule('u0', plainLeaf(8), {})
samePlain.addSubmodule('u1', plainLeaf(8), {})
check('Test 7: two Module objects that write the same SV share one definition', modulesIn(samePlain).join(' ') === 'plain same_plain')

const portsPlain = new Module({ name: 'ports_plain' }, { a: { direction: 'input', width: 8 }, b: { direction: 'input', width: 4 } })
portsPlain.addSubmodule('u0', plainLeaf(8), {})
expectNoThrow('Test 7: two Module objects with one name and different ports elaborate',
  () => portsPlain.addSubmodule('u1', plainLeaf(4), { a: 'b' }))
expectThrow('Test 7: writing them throws',
  () => emittedFiles(portsPlain),
  ['writeSystemVerilogFiles: two different modules are named plain: the Module objects at ports_plain.u0 and ports_plain.u1 write different SV',
    'may share a name only if they write the same SV'])

const bodyPlain = new Module({ name: 'body_plain' }, { a: { direction: 'input', width: 8 } })
bodyPlain.addSubmodule('u0', plainLeaf(8, '// one'), {})
bodyPlain.addSubmodule('u1', plainLeaf(8, '// two'), {})
expectThrow('Test 7: two Module objects that differ only in their body throw when written',
  () => emittedFiles(bodyPlain),
  ['the Module objects at body_plain.u0 and body_plain.u1 write different SV'])

// Two local bundles of the Interface class itself, with different signals
const flit = (width: number): Module => {
  const m = new Module({ name: `flit_user_${width}` })
  m.addInterface('w', new Interface('flit', {}, undefined, { d: { width } }))
  return m
}
const plainBus = new Module({ name: 'plain_bus' })
plainBus.addSubmodule('u0', flit(8), {})
expectNoThrow('Test 7: two Interface objects with one name and different signals elaborate',
  () => plainBus.addSubmodule('u1', flit(4), {}))
expectThrow('Test 7: writing them throws',
  () => emittedFiles(plainBus),
  ['writeSystemVerilogFiles: two different interfaces are named flit_: the Interface objects at plain_bus.u0.w and plain_bus.u1.w write different SV'])

// ---- Test 8: below a module that isn't written -----------------------------------------------
// A plain Module named wrap, holding `inner`: two wraps write the same SV, whatever they hold
const wrapOf = (inner: Module): Module => {
  const w = new Module({ name: 'wrap' })
  w.addSubmodule('u_leaf', inner, {})
  return w
}
const leafOf = (body: string): Module => new Module({ name: 'leaf' }, {}, {}, body)
const twoWraps = (a: Module, b: Module): Module => {
  const top = new Module({ name: 'two_wraps' })
  top.addSubmodule('u0', a, {})
  top.addSubmodule('u1', b, {})
  return top
}
expectThrow('Test 8: different plain modules below two plain modules of one name throw when written',
  () => emittedFiles(twoWraps(wrapOf(leafOf('// one')), wrapOf(leafOf('// two')))),
  ['writeSystemVerilogFiles: two different modules are named leaf: the Module objects at two_wraps.u0.u_leaf and two_wraps.u1.u_leaf write different SV'])
check('Test 8: the same plain modules below them are written once',
  modulesIn(twoWraps(wrapOf(leafOf('// one')), wrapOf(leafOf('// one')))).join(' ') === 'leaf wrap two_wraps')
// A plain Module named holder, with a local bundle of a plain Interface named flit
const holderOf = (width: number): Module => {
  const h = new Module({ name: 'holder' })
  h.addInterface('w', new Interface('flit', { name: 'flit' }, undefined, { d: { width } }))
  return h
}
expectThrow('Test 8: different plain interfaces below two plain modules of one name throw when written',
  () => emittedFiles(twoWraps(holderOf(8), holderOf(4))),
  ['writeSystemVerilogFiles: two different interfaces are named flit: the Interface objects at two_wraps.u0.w and two_wraps.u1.w write different SV'])
const omittedWrap = wrapOf(leafOf('// one'))
expectThrow('Test 8: so do different plain modules when one of the two wraps is in omit',
  () => twoWraps(omittedWrap, wrapOf(leafOf('// two'))).writeSystemVerilogFiles('sv-examples/test_nameCheck/omit', { omit: [omittedWrap] }),
  ['two different modules are named leaf: the Module objects at two_wraps.u0.u_leaf and two_wraps.u1.u_leaf write different SV'])

// ---- Test 9: two files for one module in two views --------------------------------------------
expectThrow('Test 9: two files that declare one module, in two branches of one views() call, throw', () => {
  const m = importer('ram_views')
  m.views({
    TSSV_XILINX: () => { m.addSystemVerilogSubmodule('u_ram_xilinx', fileA, {}, { a: 'a', y: 'y' }, false, { moduleName: 'adder' }) },
    default: () => { m.addSystemVerilogSubmodule('u_ram', fileB, {}, { a: 'a', y: 'y' }, false, { moduleName: 'adder' }) }
  })
}, ['two different modules are named adder: a module imported from ', 'adder_a.sv at ram_views.u_ram_xilinx', 'adder_b.sv at ram_views.u_ram'])

// ---- Test 10: a long parameter value ----------------------------------------------------------
const longValues = new Module({ name: 'long_values' }, { a: { direction: 'input', width: 4 } })
longValues.addSubmodule('u0', new Leaf({ name: 'leaf', contents: Array<bigint>(4096).fill(1n) }), {})
let longMessage = ''
try {
  longValues.addSubmodule('u1', new Leaf({ name: 'leaf', contents: Array<bigint>(4096).fill(2n) }), {})
} catch (e) {
  longMessage = (e as Error).message
}
check('Test 10: a long parameter value is cut short, with its length and its hash, so the two differ',
  longMessage.length < 600 && /"contents":\[1,1,1,[0-9,]*\.\.\. \(8193 characters, hash \w{8}\)\} at long_values\.u0/.test(longMessage) &&
  longMessage.includes('(8193 characters, hash ') && new Set([...longMessage.matchAll(/hash (\w{8})/g)].map(x => x[1])).size === 2, longMessage)

// ---- Test 11: 8n and 8 ------------------------------------------------------------------------
const bigAndSmall = new Module({ name: 'big_and_small' })
const flitUser = (w: number | bigint, name: string): Module => {
  const m = new Module({ name })
  m.addInterface('w', new Interface('flit', { W: w }, undefined, { d: { width: 8 } }))
  return m
}
bigAndSmall.addSubmodule('u0', flitUser(8n, 'flit_user_a'), {})
bigAndSmall.addSubmodule('u1', flitUser(8, 'flit_user_b'), {})
expectNoThrow('Test 11: two plain Interface objects whose parameters differ only as 8n and 8 are written as one', () => {
  const files = [...emittedFiles(bigAndSmall).keys()]
  if (files.filter(f => f === 'flit_8.sv').length !== 1) throw Error(files.join(' '))
})
const sized = (w: number | bigint): Module => new Module({ name: 'sized', W: w }, { a: { direction: 'input', width: 8 } })
const twoSized = new Module({ name: 'two_sized' }, { a: { direction: 'input', width: 8 } })
twoSized.addSubmodule('u0', sized(8n), {})
twoSized.addSubmodule('u1', sized(8), {})
expectNoThrow('Test 11: and so are two plain Module objects', () => {
  if (modulesIn(twoSized).join(' ') !== 'sized two_sized') throw Error(modulesIn(twoSized).join(' '))
})

// ---- Test 12: <name>_intf ---------------------------------------------------------------------
const pktUser = (): Module => {
  const m = new Module({ name: 'pkt_user' })
  m.addInterface('p', new Interface('pkt', { name: 'pkt' }, undefined, { d: { width: 8 } }))
  return m
}
expectThrow('Test 12: a module named like an interface\'s SV interface throws', () => {
  const top = new Module({ name: 'intf_names' })
  top.addSubmodule('u0', pktUser(), {})
  top.addSubmodule('u1', new Module({ name: 'pkt_intf' }), {})
  emittedFiles(top)
}, ['writeSystemVerilogFiles: module pkt_intf (used by intf_names) has the name of the SV interface of interface pkt (used by pkt_user), pkt_intf', 'MODDUP'])
expectThrow('Test 12: so does another interface of that name', () => {
  const top = pktUser()
  top.addInterface('q', new Interface('pkt_intf', { name: 'pkt_intf' }, undefined, { e: { width: 2 } }))
  emittedFiles(top)
}, ['writeSystemVerilogFiles: interface pkt_intf (used by pkt_user) has the name of the SV interface of interface pkt (used by pkt_user), pkt_intf'])

// ---- Test 13: one interface name, different types -----------------------------------------------
// An interface whose enum's members come from its constructor, not from its parameters
class KindBus extends Interface {
  constructor (members: Record<string, number>, role?: string) {
    super('KindBus', { W: 2 }, role)
    const kind = this.addType(new Enum('kind_e', 2, members))
    this.signals = { kind: { type: kind } }
    this.modports = { inward: { kind: 'input' } }
  }
}
expectThrow('Test 13: two interfaces of one class and parameter values with different types throw', () => {
  const top = new Module({ name: 'kinds' })
  top.addSubmodule('u0', portOf('k0', new KindBus({ A: 0, B: 1 }, 'inward')), {}, false)
  top.addSubmodule('u1', portOf('k1', new KindBus({ A: 0, C: 1 }, 'inward')), {}, false)
}, ['two different interfaces are named KindBus_2: the KindBus objects at kinds.u0.p and kinds.u1.p have the same parameter values but use different types',
  "KindBus_2::kind_e = typedef enum logic [1:0] { A = 2'd0, B = 2'd1 } kind_e;", "and KindBus_2::kind_e = typedef enum logic [1:0] { A = 2'd0, C = 2'd1 } kind_e;"])
// An interface whose struct has a field of another interface's enum
class FrameBus extends Interface {
  constructor (inner: KindBus, role?: string) {
    super('FrameBus', { W: 2 }, role)
    const frame = this.addType(new PackedStruct('frame_t', [{ name: 'kind', type: inner.types.kind_e }, { name: 'last', width: 1 }]))
    this.signals = { frame: { type: frame } }
    this.modports = { inward: { frame: 'input' } }
  }
}
expectThrow('Test 13: so do two whose types use another package\'s type that differs', () => {
  const top = new Module({ name: 'frames' })
  top.addSubmodule('u0', portOf('f0', new FrameBus(new KindBus({ A: 0, B: 1 }), 'inward')), {}, false)
  top.addSubmodule('u1', portOf('f1', new FrameBus(new KindBus({ A: 0, C: 1 }), 'inward')), {}, false)
}, ['two different interfaces are named FrameBus_2: the FrameBus objects at frames.u0.p and frames.u1.p have the same parameter values but use different types',
  "KindBus_2::kind_e = typedef enum logic [1:0] { A = 2'd0, B = 2'd1 } kind_e;"])
expectNoThrow('Test 13: two with the same types share one definition', () => {
  const top = new Module({ name: 'same_frames' })
  top.addSubmodule('u0', portOf('f0', new FrameBus(new KindBus({ A: 0, B: 1 }), 'inward')), {}, false)
  top.addSubmodule('u1', portOf('f1', new FrameBus(new KindBus({ A: 0, B: 1 }), 'inward')), {}, false)
  emittedFiles(top)
})

// ---- Test 14: a type or an interface as a parameter -------------------------------------------
// A register for any payload, which takes the payload's type as a parameter
class PayloadReg extends Module {
  constructor (params: { payload: SVType }) {
    super({ payload: params.payload }, {
      clk: { direction: 'input', isClock: 'posedge' },
      d: { direction: 'input', type: params.payload },
      q: { direction: 'output', type: params.payload }
    })
    this.addSequentialAlways({ clk: 'clk', outputs: ['q'] }, 'q <= d;')
    this.addResetWaiver('q', 'a datapath register (RST-3)')
  }
}
// A module that takes the interface it reads as a parameter
class BusTap extends Module {
  constructor (params: { bus: KindBus }) {
    super({ bus: params.bus })
    this.addInterface('in', params.bus)
  }
}
{
  const kindA = new KindBus({ A: 0, B: 1 })
  const frameA = new FrameBus(kindA)
  const reg = new PayloadReg({ payload: kindA.types.kind_e })
  check('Test 14: a module that takes a type gets a derived name', /^PayloadReg_\w{8}$/.test(reg.name), reg.name)
  const regSV = emittedFiles(reg).get(`${reg.name}.sv`) ?? ''
  check('Test 14: its parameter comment names the type', regSV.includes('// payload = KindBus_2::kind_e'), regSV)
  const other = new PayloadReg({ payload: frameA.types.frame_t })
  check('Test 14: two types give two names', other.name !== reg.name && /^PayloadReg_\w{8}$/.test(other.name), `${reg.name} ${other.name}`)
  const tap = new BusTap({ bus: new KindBus({ A: 0, B: 1 }, 'inward') })
  check('Test 14: a module that takes an interface with a typed signal gets a derived name', /^BusTap_\w{8}$/.test(tap.name), tap.name)
  const tapSV = emittedFiles(tap).get(`${tap.name}.sv`) ?? ''
  check('Test 14: its parameter comment names the interface', tapSV.includes('// bus = KindBus_2'), tapSV)
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
