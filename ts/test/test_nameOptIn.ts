/**
 * Self-checking test for the opt-in name (#179, doc/framework/concepts.md §2 and §4). A module or
 * interface class takes a `name` only if it opts in, with `static takesName = true` and parameters
 * that extend NamedParameters. Every other class gets the name derived from its parameters: given
 * a `name`, it fails to compile, and throws at run time if the type is bypassed.
 *
 * `npx tsc` checks the compile-time half: each `@ts-expect-error` below marks a call that must not
 * compile, and tsc fails if one does. The call then runs, with the type bypassed, and must throw.
 *
 * Test 1: every module class that takes no name refuses one, at compile time and at run time
 * Test 2: the classes that take a name use it as given; Module used directly, and a subclass of
 *         a class that opted in, take one too; without one, an opted-in class gets its derived name
 * Test 3: interfaces: an opted-in class is named by its `name`, one that hasn't opted in refuses
 *         a `name`, Interface used directly takes one, and createMissing's bundle keeps it
 * Test 4: the derived names that replaced the names TSSV's own classes and testbenches gave the
 *         classes that now take none: SFIFO's SRAM, the testbench components' LFSRs, throttles
 *         and memories, and the two-domain example's AFIFO and synchronizer
 * Test 5: one parameters object builds two modules, and a later change to it renames neither
 */
import { Bits, Interface, Module, type NamedParameters, type TSSVParameters } from 'tssv/lib/core/TSSV'
import { RegisterBlock } from 'tssv/lib/core/Registers'
import { Memory } from 'tssv/lib/interfaces/Memory'
import { AFIFO } from 'tssv/lib/modules/AFIFO'
import { APB_to_Memory } from 'tssv/lib/modules/APB_to_Memory'
import { AXI4XBar, type AXI4XBarParams } from 'tssv/lib/modules/AXI4XBar'
import { CDCSynchronizer } from 'tssv/lib/modules/CDCSynchronizer'
import { FIR } from 'tssv/lib/modules/FIR'
import { GrayPointer } from 'tssv/lib/modules/GrayPointer'
import { IpXactComponent } from 'tssv/lib/modules/IpXactComponent'
import { LFSR } from 'tssv/lib/modules/LFSR'
import { LZC } from 'tssv/lib/modules/LZC'
import { ROM } from 'tssv/lib/modules/ROM'
import { SFIFO } from 'tssv/lib/modules/SFIFO'
import { SRAM } from 'tssv/lib/modules/SRAM'
import { shift } from 'tssv/lib/modules/shift'
import { TwoClockRegFile } from 'tssv/lib/modules/TwoClockRegFile'
import { FPGASimTop } from 'tssv/lib/tb/FPGASimTop'
import { FPGATop } from 'tssv/lib/tb/FPGATop'
import { Harness } from 'tssv/lib/tb/Harness'
import { PatternMemory } from 'tssv/lib/tb/PatternMemory'
import { recordLayout } from 'tssv/lib/tb/patternRecord'
import { RecordChecker } from 'tssv/lib/tb/RecordChecker'
import { RecordInjector } from 'tssv/lib/tb/RecordInjector'
import { SimTop } from 'tssv/lib/tb/SimTop'
import { Throttle } from 'tssv/lib/tb/Throttle'
import { TrafficPhases } from 'tssv/lib/tb/TrafficPhases'
import { VectorChecker } from 'tssv/lib/tb/VectorChecker'
import { VectorPlayer } from 'tssv/lib/tb/VectorPlayer'
import { emittedFiles } from 'tssv/test/models/emitted'
import { AFIFOStreamHarness } from './tb/AFIFOStreamHarness.js'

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

// The error a class that takes no name gives for name 'x'
const refusal = (cls: string, kind = 'module'): string[] =>
  [`${cls}: got name "x", but the class takes no name: its ${kind} name is derived from its parameters`,
    'A class opts in to name with static takesName = true']

// A submodule's module, from outside the class
const sub = (m: Module, instance: string): Module | undefined =>
  (m as unknown as { submodules: Record<string, { module: Module } | undefined> }).submodules[instance]?.module

// ---- Test 1: module classes that take no name -------------------------------------------------
const layout = recordLayout([{ name: 'data', width: 8 }])
// Each call is refused by the compiler, and then by the constructor
expectThrow('Test 1: AFIFO refuses a name',
  // @ts-expect-error -- AFIFO takes no name
  () => new AFIFO({ name: 'x', dataWidth: 8n }), refusal('AFIFO'))
expectThrow('Test 1: APB_to_Memory refuses a name',
  // @ts-expect-error -- APB_to_Memory takes no name
  () => new APB_to_Memory({ name: 'x' }), refusal('APB_to_Memory'))
expectThrow('Test 1: CDCSynchronizer refuses a name',
  // @ts-expect-error -- CDCSynchronizer takes no name
  () => new CDCSynchronizer({ name: 'x', width: 1n }), refusal('CDCSynchronizer'))
expectThrow('Test 1: GrayPointer refuses a name',
  // @ts-expect-error -- GrayPointer takes no name
  () => new GrayPointer({ name: 'x', width: 3n }), refusal('GrayPointer'))
expectThrow('Test 1: LZC refuses a name',
  // @ts-expect-error -- LZC takes no name
  () => new LZC({ name: 'x', dataWidth: 8 }), refusal('LZC'))
expectThrow('Test 1: ROM refuses a name',
  // @ts-expect-error -- ROM takes no name
  () => new ROM({ name: 'x', dataWidth: 8, ROMContents: [1, 2] }), refusal('ROM'))
expectThrow('Test 1: SFIFO refuses a name',
  // @ts-expect-error -- SFIFO takes no name
  () => new SFIFO({ name: 'x', dataWidth: 8n, depth: 4n }), refusal('SFIFO'))
expectThrow('Test 1: SRAM refuses a name',
  // @ts-expect-error -- SRAM takes no name
  () => new SRAM({ name: 'x', dataWidth: 8n, depth: 4n, ports: '1rw' }), refusal('SRAM'))
expectThrow('Test 1: shift refuses a name',
  // @ts-expect-error -- shift takes no name
  () => new shift({ name: 'x', dataWidth: 8, shift_val: 1 }), refusal('shift'))
expectThrow('Test 1: TwoClockRegFile refuses a name',
  // @ts-expect-error -- TwoClockRegFile takes no name
  () => new TwoClockRegFile({ name: 'x', dataWidth: 8n, depth: 4n }), refusal('TwoClockRegFile'))
expectThrow('Test 1: LFSR refuses a name',
  // @ts-expect-error -- LFSR takes no name
  () => new LFSR({ name: 'x', width: 8n, seed: Bits.from(1n) }), refusal('LFSR'))
expectThrow('Test 1: PatternMemory refuses a name',
  // @ts-expect-error -- PatternMemory takes no name
  () => new PatternMemory({ name: 'x', layout, depth: 4, mode: 'reloaded' }), refusal('PatternMemory'))
expectThrow('Test 1: Throttle refuses a name',
  // @ts-expect-error -- Throttle takes no name
  () => new Throttle({ name: 'x', seed: 1n }), refusal('Throttle'))
expectThrow('Test 1: TrafficPhases refuses a name',
  // @ts-expect-error -- TrafficPhases takes no name
  () => new TrafficPhases({ name: 'x', recordsPerPhase: 1, timeout: 9 }), refusal('TrafficPhases'))

// A class of one's own, with parameters that extend TSSVParameters, refuses one the same way
class Delay extends Module {
  constructor (params: TSSVParameters) { super({ ...params }) }
}
expectThrow('Test 1: a class whose parameters extend TSSVParameters refuses a name',
  // @ts-expect-error -- Delay takes no name
  () => new Delay({ name: 'x', stages: 2 }), refusal('Delay'))
check('Test 1: name undefined is no name: the class gets its derived name', new Delay({ name: undefined, stages: 2 }).name === 'Delay_2')
// A class's own super() call isn't checked by the compiler, since Module's parameters accept a
// name for the classes that take one; the constructor still refuses it
class SelfNamed extends Module { constructor () { super({ name: 'x' }) } }
expectThrow('Test 1: a class that names itself without opting in throws', () => new SelfNamed(), refusal('SelfNamed'))

// ---- Test 2: classes that take a name ---------------------------------------------------------
check('Test 2: Module used directly takes a name', new Module({ name: 'tb_top' }).name === 'tb_top')
const regs = new RegisterBlock({ name: 'my_regs', busAddressWidth: 32 }, { wordSize: 32, addrMap: { A: 0n }, registers: {} }, new Memory())
check('Test 2: RegisterBlock uses its name as given', regs.name === 'my_regs')
check('Test 2: RegisterBlock names its RALF block after it', regs.writeRALF().startsWith('block my_regs {'))
const fir = new FIR({ name: 'my_fir', numTaps: 2 })
check('Test 2: FIR uses its name as given, and names its coefficient block after it',
  fir.name === 'my_fir' && sub(fir, 'u_coeff_regs')?.name === 'my_fir_coeffRegs')
const SAMPLES = '$TSSV_ROOT/ts/test/modules/IpxactComponent'
const component = new IpXactComponent({
  name: 'my_adder', xmlDataPath: `${SAMPLES}/Adder/adder.xml`, svFilePath: `${SAMPLES}/Adder/apb_adder.sv`, moduleName: 'apb_adder'
})
check('Test 2: IpXactComponent uses its name as given', component.name === 'my_adder')
// Building an AXI4XBar runs the Rocket Chip generator, so its opt-in is checked without one: its
// parameters type takes a name, which the compiler checks, and the class has opted in
const xbarName: AXI4XBarParams['name'] = 'my_xbar'
check('Test 2: AXI4XBar takes a name', AXI4XBar.takesName && xbarName === 'my_xbar')
for (const cls of [Harness, SimTop, FPGATop, FPGASimTop, VectorPlayer, VectorChecker, RecordInjector, RecordChecker]) {
  check(`Test 2: ${cls.name} takes a name`, cls.takesName)
}
const injector = new RecordInjector({ name: 'inj', fields: [{ name: 'data', width: 8 }], depth: 4, memory: 'reloaded' })
check('Test 2: RecordInjector uses its name as given', injector.name === 'inj')

// A class of one's own that opts in, and a subclass of it, which inherits the opt-in
interface Tagged_Parameters extends NamedParameters {
  width: number
}
class Tagged extends Module {
  static takesName = true
  constructor (params: Tagged_Parameters) { super({ name: params.name, width: params.width }) }
}
class WideTagged extends Tagged {}
check('Test 2: a class that opts in uses its name as given', new Tagged({ name: 'tag8', width: 8 }).name === 'tag8')
check('Test 2: without a name it gets its derived name', new Tagged({ width: 8 }).name === 'Tagged_8')
check('Test 2: a subclass inherits the opt-in', new WideTagged({ name: 'wide', width: 64 }).name === 'wide')

// ---- Test 3: interfaces ------------------------------------------------------------------------
const signals = (width: number): Record<string, { width: number }> => ({ data: { width } })
const modports = { inward: { data: 'input' as const }, outward: { data: 'output' as const } }

// An interface class that opts in and passes its caller's name on
interface NamedBus_Parameters extends NamedParameters {
  width?: number
}
class NamedBus extends Interface {
  static takesName = true
  constructor (params: NamedBus_Parameters = {}, role?: 'inward' | 'outward') {
    super('NamedBus', { name: params.name, width: params.width ?? 8 }, role, signals(params.width ?? 8))
    this.modports = modports
  }
}
check('Test 3: an interface class that opts in is named by its name, as given',
  new NamedBus({ name: 'my_bus', width: 16 }).interfaceName() === 'my_bus')
check('Test 3: without a name, its name joins the base name and the other values, with nothing for name',
  new NamedBus({ width: 16 }).interfaceName() === 'NamedBus_16', new NamedBus({ width: 16 }).interfaceName())

// The spec's PacketBus (types-and-blasted-ports spec §3.1): the class builds its own name
class PacketBus extends Interface {
  static takesName = true
  constructor (params: { dataWidth?: number } = {}, role?: 'inward' | 'outward') {
    const dataWidth = params.dataWidth ?? 8
    super('PacketBus', { name: `PacketBus_d${dataWidth}`, dataWidth }, role, signals(dataWidth))
    this.modports = modports
  }
}
check('Test 3: PacketBus is PacketBus_d8, not PacketBus_PacketBus_d8_8', new PacketBus().interfaceName() === 'PacketBus_d8')

// Its file and package take the name, and its SV interface the name with `_intf` (#260)
const user = new Module({ name: 'bus_user' })
user.addInterface('p', new NamedBus({ name: 'my_bus' }, 'inward'))
const userFiles = emittedFiles(user)
check('Test 3: the name names the file, the package and the SV interface',
  /^\s*package my_bus;/m.test(userFiles.get('my_bus.sv') ?? '') && /^\s*interface my_bus_intf;/m.test(userFiles.get('my_bus.sv') ?? ''),
  [...userFiles.keys()].join(' '))

// An interface class that hasn't opted in refuses a name
interface PlainBus_Parameters extends TSSVParameters {
  width: number
}
class PlainBus extends Interface {
  constructor (params: PlainBus_Parameters, role?: 'inward' | 'outward') {
    super('PlainBus', params, role, signals(params.width))
    this.modports = modports
  }
}
expectThrow('Test 3: an interface class that hasn\'t opted in refuses a name',
  // @ts-expect-error -- PlainBus takes no name
  () => new PlainBus({ name: 'x', width: 8 }), refusal('PlainBus', 'interface'))
check('Test 3: without one it is named by its values', new PlainBus({ width: 8 }).interfaceName() === 'PlainBus_8')

// TSSV's own interface classes take no name. They build their parameters without one, so a name
// given past the type doesn't reach the check, and has no effect
// @ts-expect-error -- Memory takes no name
const memory = new Memory({ name: 'x' })
check('Test 3: Memory takes no name, and one given past the type has no effect', memory.interfaceName() === 'memory_bidi_32_32')

check('Test 3: Interface used directly takes a name', new Interface('flit', { name: 'my_flit', W: 8 }).interfaceName() === 'my_flit')

// createMissing's bundle is a copy of the child's port, of its class (#259), so it keeps its name
const parent = new Module({ name: 'bus_parent' })
const child = new Module({ name: 'bus_child' })
child.addInterface('p', new NamedBus({ name: 'my_bus' }, 'inward'))
let bound = true
try {
  parent.addSubmodule('u_child', child, {}, true, true)
} catch (e) {
  bound = false
  console.error(e)
}
check('Test 3: createMissing\'s bundle of an opted-in interface takes its name and binds',
  bound && /^\s*my_bus_intf\s+p\s*\(\s*\)\s*;/m.test(emittedFiles(parent).get('bus_parent.sv') ?? ''))

// ---- Test 4: derived names where TSSV's classes named a submodule before #179 ----------------
const fifo = new SFIFO({ dataWidth: 8n, depth: 4n })
check('Test 4: SFIFO\'s SRAM has its derived name, not <SFIFO>_sram',
  sub(fifo, 'u_sram')?.name === 'SRAM_8_4_default_1024_1r_1w_undefOnWrite_none', sub(fifo, 'u_sram')?.name)
check('Test 4: a Throttle has its derived name, and so does its LFSR',
  new Throttle({ seed: 1n }).name === 'Throttle_1' && sub(new Throttle({ seed: 1n }), 'rate_lfsr')?.name === 'LFSR_8_false_8_ahzefomw_1_32',
  `${String(sub(new Throttle({ seed: 1n }), 'rate_lfsr')?.name)}`)
const throttled = new RecordInjector({
  name: 'inj', fields: [{ name: 'data', width: 8 }], depth: 4, memory: 'reloaded', throttle: { seed: 1n }, lfsr: { fields: ['data'], width: 32, seed: 7n }
})
const names = ['throttle', 'pattern', 'payload_lfsr'].map(i => sub(throttled, i)?.name ?? '')
check('Test 4: an injector\'s throttle, memory and payload LFSR have their derived names, not names after the injector',
  names.join(' ') === 'Throttle_2654435761 PatternMemory_4_X_n9mdftcl_reloaded LFSR_8_true_8_ahzefomw_7_32', names.join(' '))
const twoDomains = new AFIFOStreamHarness({ name: 'two_domains', records: 8, stimulus: 's.hex', expected: 'e.hex' })
check('Test 4: the two-domain example\'s AFIFO and synchronizer have their derived names, not names after the harness',
  sub(twoDomains, 'dut')?.name === 'AFIFO_17_4_X_false_false_2' && sub(twoDomains, 'sync_inj_done')?.name === 'CDCSynchronizer_2_1',
  `${String(sub(twoDomains, 'dut')?.name)} ${String(sub(twoDomains, 'sync_inj_done')?.name)}`)
const phases = new TrafficPhases({ recordsPerPhase: 2, timeout: 9 })
check('Test 4: TrafficPhases has its derived name', phases.name === 'TrafficPhases_5zlcly9z_16_2_9', phases.name)

// ---- Test 5: one parameters object builds two modules ------------------------------------------
// The constructor keeps a copy, so the derived name it writes never reaches the caller's object
class Accum extends Module<TSSVParameters> {}
const shared: TSSVParameters = { width: 8 }
const firstAccum = new Accum(shared)
let secondName = ''
try { secondName = new Accum(shared).name } catch (e) { secondName = String(e) }
check('Test 5: one parameters object builds two modules', firstAccum.name === 'Accum_8' && secondName === 'Accum_8', secondName)
check('Test 5: the caller\'s object gets no name', shared.name === undefined, String(shared.name))
shared.width = 4
check('Test 5: after the object changes, a new module takes the new value and the first keeps its name',
  new Accum(shared).name === 'Accum_4' && firstAccum.name === 'Accum_8')

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
