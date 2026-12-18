/**
 * Self-checking test for the refusal of `type: 'enum'` on a signal (#258).
 *
 * A signal's `type` can't be `'enum'`: TSSV wrote it as `enum [1:0] st`, which isn't legal SV.
 * Enum types are to come from an interface's types (TSSV epic #257). TypeScript refuses the
 * value, so each declaration below carries a `@ts-expect-error`, and `npx tsc` fails if the
 * value ever compiles again. Past the type check, emission throws with an error that names the
 * module, or the interface, and the signal.
 *
 * Test 1: an enum-typed output port throws, naming the module and the port
 * Test 2: an enum-typed internal signal throws, naming the module and the signal
 * Test 3: an enum-typed interface signal throws, naming the interface and the signal
 * Test 4: Interface's and Module's constructors refuse it in the signals they take, at compile time
 *         and when the module is written (#311)
 * Test 5: binding an enum-typed signal to a submodule's input or output gives the same error, as do
 *         addAssign(), addRegister(), addMux() and the always blocks for an enum-typed output (#311)
 */
import { Module, Interface, Expr, type Signals } from 'tssv/lib/core/TSSV'
import { moduleSV } from 'tssv/test/models/emitted'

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

function expectThrow (label: string, fn: () => unknown, message: string): void {
  try {
    fn()
    check(label, false, 'did not throw')
  } catch (e) {
    const got = (e instanceof Error) ? e.message : String(e)
    check(label, got.includes(message), `expected a message containing '${message}', got '${got}'`)
  }
}

const refusal = "a signal can't have type 'enum'; an enum type is added with an interface's or a module's addType()"

// ---- Test 1: a port -----------------------------------------------------------------------
class EnumPort extends Module {
  static takesName = true
  constructor () {
    super({ name: 'enum_port' })
    this.IOs = {
      a: { direction: 'input', width: 2 },
      st: {
        direction: 'output',
        width: 2,
        // @ts-expect-error 'enum' is not a signal type (#258)
        type: 'enum'
      }
    }
    this.addBody('assign st = a;')
  }
}
expectThrow('Test 1: an enum-typed port throws', () => moduleSV(new EnumPort()), `enum_port.st: ${refusal}`)

// ---- Test 2: an internal signal -----------------------------------------------------------
class EnumSignal extends Module {
  static takesName = true
  constructor () {
    super({ name: 'enum_signal' })
    this.IOs = {
      a: { direction: 'input', width: 2 },
      y: { direction: 'output', width: 2 }
    }
    // @ts-expect-error 'enum' is not a signal type (#258)
    this.addSignal('st', { width: 2, type: 'enum' })
    this.addBody('assign st = a;\nassign y = st;')
  }
}
expectThrow('Test 2: an enum-typed internal signal throws', () => moduleSV(new EnumSignal()),
  `enum_signal.st: ${refusal}`)

// ---- Test 3: an interface signal ----------------------------------------------------------
class EnumBus extends Interface {
  constructor (role?: string) {
    super('enum_bus', {}, role)
    // @ts-expect-error 'enum' is not a signal type (#258)
    this.signals = { st: { width: 2, type: 'enum' } }
    this.modports = { inward: { st: 'input' }, outward: { st: 'output' } }
  }
}
class BusUser extends Module {
  static takesName = true
  constructor () {
    super({ name: 'bus_user' })
    this.IOs = { y: { direction: 'output', width: 2 } }
    this.addInterface('bus', new EnumBus('inward'))
    this.addBody('assign y = bus.st;')
  }
}
expectThrow('Test 3: an enum-typed interface signal throws', () => moduleSV(new BusUser()),
  `enum_bus.st: ${refusal}`)

// ---- Test 4: the constructors' signals ----------------------------------------------------
const inModule = new Module({ name: 'enum_ctor' }, { y: { direction: 'output', width: 2 } }, {
  // @ts-expect-error 'enum' is not a signal type (#311)
  st: { width: 2, type: 'enum' }
}, 'assign y = st;')
expectThrow('Test 4: an enum-typed signal passed to Module\'s constructor throws', () => moduleSV(inModule), `enum_ctor.st: ${refusal}`)
const inInterface = new Interface('enum_ctor_bus', { name: 'enum_ctor_bus' }, undefined, {
  // @ts-expect-error 'enum' is not a signal type (#311)
  st: { width: 2, type: 'enum' }
})
const busHolder = new Module({ name: 'bus_holder' })
busHolder.addInterface('bus', inInterface)
expectThrow('Test 4: an enum-typed signal passed to Interface\'s constructor throws', () => moduleSV(busHolder), `enum_ctor_bus.st: ${refusal}`)

// ---- Test 5: the builders -----------------------------------------------------------------
// A module with an enum-typed signal `st`, past the type check
const withEnum = (): Module => new Module({ name: 'enum_use' }, {
  clk: { direction: 'input', isClock: 'posedge' },
  rst_n: { direction: 'input', isReset: 'lowasync' },
  a: { direction: 'input', width: 2 },
  sel: { direction: 'input' }
}, { st: { width: 2, type: 'enum' } } as unknown as Signals)
const child = (direction: 'input' | 'output'): Module => new Module({ name: 'enum_child' }, { d: { direction, width: 2 } })
const uses: Array<[string, (m: Module) => unknown]> = [
  ['a binding to a submodule\'s input', m => m.addSubmodule('u', child('input'), { d: 'st' })],
  ['a binding to a submodule\'s output', m => m.addSubmodule('u', child('output'), { d: 'st' })],
  ['addAssign()', m => m.addAssign({ in: new Expr('a'), out: 'st' })],
  ['addRegister()', m => m.addRegister({ d: 'a', clk: 'clk', reset: 'rst_n', q: 'st' })],
  ['addMux()', m => m.addMux({ in: ['a', 'a'], sel: 'sel', out: 'st' })],
  ['addCombAlways()', m => { m.addCombAlways({ outputs: ['st'] }, 'st = a;') }],
  ['addSequentialAlways()', m => { m.addSequentialAlways({ clk: 'clk', outputs: ['st'] }, 'st <= a;') }]
]
for (const [what, use] of uses) expectThrow(`Test 5: ${what} throws, naming the module and the signal`, () => use(withEnum()), `enum_use.st: ${refusal}`)

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
