/**
 * Self-checking test for the AMBA interface classes' modports (#174): a bus's own clock, clock
 * enable and reset are inputs on both sides of it, the responder's (`inward`) as well as the
 * initiator's (`outward`). Every other signal is an output on one side and an input on the other.
 *
 * Test 1: each class that carries its clock and reset has them as inputs on both modports, and
 *         every other signal flips between the two
 * Test 2: with setNoInterfacePorts(), an `inward` port of each of those classes writes its clock,
 *         clock enable and reset as input ports
 * Test 3: no modport of any AMBA class makes a clock, a clock enable or a reset an output
 * Test 4: both modports of AHBLiteTarget, AXI_WO and AXI4_WO list every signal the class declares
 */
import { Interface, Module } from 'tssv/lib/core/TSSV'
import * as amba from 'tssv/lib/tools/index'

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

type InterfaceClass = new (params?: any, role?: any) => Interface

// The parameters that add every optional signal. A class ignores those it doesn't have. With the
// defaults, some classes' modports name signals that the class doesn't declare (#82), which
// ports() refuses, so Tests 2 and 3 use these.
const allSignals = { USER_WIDTH: 4, QOS: 'withQOS', REGION: 'withREGION' }

// The object a class builds, or the error its constructor throws
function build (cls: InterfaceClass, params: object): Interface | Error {
  try {
    return new cls(params) // eslint-disable-line new-cap
  } catch (e) {
    return e as Error
  }
}

const AHB = ['HCLK', 'HCLKEN', 'HRESETn']
const AXI = ['ACLK', 'ACLKEN', 'ARESETn']
const LPI = ['CLK', 'CLKEN', 'RESETn']

// The classes whose modports are `outward` and `inward` and whose bus carries its clock, clock
// enable and reset, with those three signals
const classes: Array<[string, InterfaceClass, string[]]> = [
  ['AMBA2/AHB r3p0_1', amba.AHB, AHB],
  ['AMBA3/AHBLite r2p0_0', amba.AHBLite, AHB],
  ['AMBA3/AHBLiteInitiator r2p0_0', amba.AHBLiteInitiator, AHB],
  ['AMBA3/AHBLiteTarget r2p0_0', amba.AHBLiteTarget, AHB],
  ['AMBA3/AXI r2p0_0', amba.AXI, AXI],
  ['AMBA3/AXI_RO r2p0_0', amba.AXI_RO_rtl, AXI],
  ['AMBA3/AXI_WO r2p0_0', amba.AXI_WO_rtl, AXI],
  ['AMBA3/LPI r2p0_0', amba.LPI_rtl, LPI],
  ['AMBA3/LPI r2p1_0', amba.LPI_rtl2, LPI],
  ['AMBA3/LPI r3p0_0', amba.LPI_rtl3, LPI],
  ['AMBA4/ACE r0p0_0', amba.ACE_rtl, AXI],
  ['AMBA4/ACE-Lite r0p0_0', amba.ACE_Lite_rtl, AXI],
  ['AMBA4/ACE-Lite_RO r0p0_0', amba.ACE_Lite_RO_rtl, AXI],
  ['AMBA4/ACE-Lite_WO r0p0_0', amba.ACE_Lite_WO_rtl, AXI],
  ['AMBA4/ACP r0p0_0', amba.ACP_rtl, AXI],
  ['AMBA4/AXI4-Lite r0p0_0', amba.AXI4_Lite_rtl, AXI],
  ['AMBA4/AXI4_RO r0p0_0', amba.AXI4_RO_rtl, AXI],
  ['AMBA4/AXI4_WO r0p0_0', amba.AXI4_WO_rtl, AXI]
]

for (const [name, cls, busInputs] of classes) {
  // ---- Test 1: the directions of the two modports --------------------------------------------
  for (const [what, params] of [['default parameters', {}], ['every optional signal', allSignals]] as const) {
    const label = `Test 1: ${name}, ${what}: ${busInputs.join(', ')} are inputs of outward and inward, and every other signal flips`
    const intf = build(cls, params)
    if (intf instanceof Error) {
      check(label, false, `the constructor throws: ${intf.message}`)
      continue
    }
    const { outward = {}, inward = {} } = intf.modports ?? {}
    const wrong = [...new Set([...busInputs, ...Object.keys(outward), ...Object.keys(inward)])].filter(signal => {
      const [initiator, responder] = busInputs.includes(signal)
        ? ['input', 'input']
        : outward[signal] === 'input' ? ['input', 'output'] : ['output', 'input']
      return outward[signal] !== initiator || inward[signal] !== responder
    })
    check(label, wrong.length === 0, wrong.map(s => `${s}: ${outward[s]} of outward, ${inward[s]} of inward`).join('\n  '))
  }

  // ---- Test 2: the plain ports of a responder ------------------------------------------------
  const m = new Module({ name: 'responder' })
  m.addInterface('s', new cls(allSignals, 'inward')) // eslint-disable-line new-cap
  m.setNoInterfacePorts()
  const plain = m.ports().plain
  const directions = busInputs.map(signal => `${plain.find(p => p.name === `s_${signal}`)?.direction} s_${signal}`)
  check(`Test 2: ${name}: a responder without interface ports takes its clock, clock enable and reset as inputs`,
    directions.every(d => d.startsWith('input ')), directions.join(', '))
}

// ---- Test 3: every AMBA class ------------------------------------------------------------------
// ts/src/tools/index.ts exports every AMBA class. In the generated AMBA5 classes the modports are
// `master` and `slave`, so this goes through whichever modports a class has. A clock enable has no
// mark of its own, so it is found by its name.
{
  const exported = Object.entries(amba as Record<string, unknown>)
    .filter((e): e is [string, InterfaceClass] => typeof e[1] === 'function' && e[1].prototype instanceof Interface)
  const wrong: string[] = []
  let clocked = 0
  for (const [name, cls] of exported) {
    const intf = build(cls, allSignals)
    if (intf instanceof Error) {
      wrong.push(`${name}: ${intf.message}`)
      continue
    }
    const clocking = Object.entries(intf.signals)
      .filter(([signal, s]) => s?.isClock !== undefined || s?.isReset !== undefined || signal.endsWith('CLKEN'))
      .map(([signal]) => signal)
    if (clocking.length > 0) clocked++
    for (const [modport, directions] of Object.entries(intf.modports ?? {})) {
      for (const signal of clocking) {
        if (directions[signal] !== undefined && directions[signal] !== 'input') wrong.push(`${name}.${modport}: ${signal} is an ${directions[signal]}`)
      }
    }
  }
  check(`Test 3: no modport of the ${exported.length} AMBA classes outputs a clock, a clock enable or a reset (${clocked} classes carry one)`,
    wrong.length === 0 && clocked >= classes.length, wrong.join('\n  '))
}

// ---- Test 4: complete modports -----------------------------------------------------------------
// The pattern matches AHBLiteTarget, AXI_WO and AXI4_WO, and not ACE-Lite_WO
for (const [name, cls] of classes.filter(([name]) => /AHBLiteTarget|AXI4?_WO/.test(name))) {
  for (const [what, params] of [['default parameters', {}], ['every optional signal', allSignals]] as const) {
    const intf = build(cls, params)
    const missing = intf instanceof Error
      ? [`the constructor throws: ${intf.message}`]
      : ['outward', 'inward'].flatMap(modport => Object.keys(intf.signals)
          .filter(signal => intf.modports?.[modport]?.[signal] === undefined).map(signal => `${modport}: ${signal}`))
    check(`Test 4: ${name}, ${what}: both modports list every signal`, missing.length === 0, missing.join('\n  '))
  }
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
