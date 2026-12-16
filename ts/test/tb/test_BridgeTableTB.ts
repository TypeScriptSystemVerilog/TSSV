// BridgeTable, AXI4Lite_to_Memory's testbench (TSSV#202; its TB spec is
// doc/modules/AXI4Lite_to_Memory/AXI4Lite_to_Memory-tb-spec.md): a directed table that the testbench
// generator builds, preloaded, under sv-examples/tb/AXI4Lite_to_Memory/BridgeTable/:
//
//   - configurations/d32_a32.json, d64_a40.json: the bridge's data and address widths;
//   - testcases/directed32/, directed64/: the same cases (bridgeCases()), with each width's word
//     addresses and strobes, so each names its configuration.
//
// verilatorTB/Makefile's tb_regression_sim builds and runs each. This also checks that a data width
// that AXI4-Lite doesn't allow throws.
import { TSSV_ROOT } from 'tssv/lib/core/TSSV'
import { AXI4Lite_to_Memory } from 'tssv/lib/modules/AXI4Lite_to_Memory'
import { writeDirectedTestcase } from 'tssv/lib/tb/directedTable'
import { writeConfiguration } from 'tssv/lib/tb/testbenchConfiguration'
import { generateTestbenches } from 'tssv/lib/tb/testbenchGenerator'
import { BridgeTableHarness, bridgeCases, bridgeLanes, bridgeTableDut, bridgeTableParameters, type BridgeTableParameters } from './BridgeTableHarness.js'
import { strict as assert } from 'assert'
import { rmSync } from 'fs'

assert.throws(() => new AXI4Lite_to_Memory({ DATA_WIDTH: 128 as 64 }), /AXI4Lite_to_Memory: DATA_WIDTH must be 32 or 64, got 128/)

const OUT = `${TSSV_ROOT}/sv-examples/tb`
const DIR = `${OUT}/AXI4Lite_to_Memory/BridgeTable`
rmSync(DIR, { recursive: true, force: true })

const CONFIGURATIONS: BridgeTableParameters[] = [{ dataWidth: 32, addrWidth: 32 }, { dataWidth: 64, addrWidth: 40 }]
const configurations: string[] = []
const testcases: Array<{ manifest: string, configurations: string[] }> = []
for (const p of CONFIGURATIONS) {
  const configuration = `d${p.dataWidth}_a${p.addrWidth}`
  const path = `${DIR}/configurations/${configuration}.json`
  writeConfiguration(path, { configuration, parameters: { ...p }, depths: { 'h.play.pattern': 128, 'h.chk.pattern': 128 }, maxCycles: 200 })
  configurations.push(path)
  const testcase = `directed${p.dataWidth}`
  const manifest = writeDirectedTestcase({ dut: 'AXI4Lite_to_Memory', testcase, dir: `${DIR}/testcases/${testcase}`, lanes: bridgeLanes(p), cases: bridgeCases(p) })
  testcases.push({ manifest, configurations: [configuration] })
}

const runs = generateTestbenches({
  dut: 'AXI4Lite_to_Memory',
  testbench: 'BridgeTable',
  outRoot: OUT,
  configurations,
  testcases,
  modes: ['preloaded'],
  parameters: bridgeTableParameters,
  harness: build => new BridgeTableHarness(build),
  buildDut: config => bridgeTableDut(config.parameters)
})
for (const r of runs) console.log(`${r.mode} ${r.configuration} ${r.testcase}: ${r.top}, run in sv-examples/tb/AXI4Lite_to_Memory/BridgeTable/${r.runDir}/`)
