// Runs that must fail (doc/framework/fpga-top.md, "Testing it"): a passing testbench doesn't show that
// FPGATop reports a failure, and a top that lost its fail bits would pass every one of them. Each
// testcase here is SliceOrder's seeded_packets with one mistake in it, for the slice of 2 stages:
//
//   - wrong_record: the expected record 20 has its `last` bit flipped, so `order` fails there;
//   - missing_record: the stimulus ends a record early, so the last phase never drains, and
//     `progress` fails with the phase's number.
//
// The generator builds both under sv-examples/tb_failing/StreamSlice/SliceFail/, each with SimTop and
// with FPGATop, in both modes. A run ends at its first failure, so each testcase has a configuration of
// its own. verilatorTB/Makefile's tb_failing_sim runs every one, and requires it to fail, and the two
// tops to print the same FAIL lines, records and cycle. The folder isn't under sv-examples/tb/, whose
// runs must all pass.
import { TSSV_ROOT } from 'tssv/lib/core/TSSV'
import { writeManifest, writePatternFile, type PatternObject } from 'tssv/lib/tb/patternFile'
import { checkerLayout, injectorLayout } from 'tssv/lib/tb/recordStream'
import { writeConfiguration } from 'tssv/lib/tb/testbenchConfiguration'
import { generateTestbenches } from 'tssv/lib/tb/testbenchGenerator'
import { SliceOrderHarness, SLICE_FIELDS, SLICE_LFSR, sliceOrderParameters, sliceOrderTestcase, streamSliceDut } from './RecordStreamHarness.js'
import { rmSync } from 'fs'

const OUT = `${TSSV_ROOT}/sv-examples/tb_failing`
const DIR = `${OUT}/StreamSlice/SliceFail`
rmSync(DIR, { recursive: true, force: true })

const DEPTH = 48
const packets = sliceOrderTestcase(DEPTH)

/** `packets` with record `n`, counted from 0 across the packets, put through `change`, or left out if that gives undefined */
function changed (n: number, change: (r: PatternObject['records'][number]) => PatternObject['records'][number] | undefined): PatternObject[] {
  let at = 0
  return packets.map(p => ({
    ...p,
    records: p.records.flatMap(r => {
      const now = at++ === n ? change(r) : r
      return now === undefined ? [] : [now]
    })
  })).filter(p => p.records.length > 0)
}

const CASES: Array<{ testcase: string, what: string, stimulus: PatternObject[], expected: PatternObject[] }> = [
  { testcase: 'wrong_record', what: 'the expected record 20 has the wrong last bit', stimulus: packets, expected: changed(20, r => ({ ...r, last: BigInt(r.last ?? 0n) ^ 1n })) },
  { testcase: 'missing_record', what: 'the stimulus is a record short', stimulus: changed(DEPTH - 1, () => undefined), expected: packets }
]

const configurations: string[] = []
const testcases: Array<{ manifest: string, configurations: string[] }> = []
for (const { testcase, what, stimulus, expected } of CASES) {
  const configuration = `stages2_${testcase}`
  const path = `${DIR}/configurations/${configuration}.json`
  writeConfiguration(path, { configuration, parameters: { stages: 2 }, depths: { 'h.inj_s_in.pattern': DEPTH, 'h.chk_m_out.pattern': DEPTH }, maxCycles: 2000 })
  configurations.push(path)
  const dir = `${DIR}/testcases/${testcase}`
  const content = (purpose: string, objects: PatternObject[]): Parameters<typeof writePatternFile>[2] =>
    ({ dut: 'StreamSlice', testcase, purpose: `${purpose}; must fail: ${what}`, recordNoun: 'record', objectNoun: 'packet', objects })
  const manifest = `${dir}/${testcase}.json`
  writeManifest(manifest, {
    testcase,
    files: [
      { file: 'stimulus.hex', memory: 'h.inj_s_in.pattern', radix: 'h', records: writePatternFile(`${dir}/stimulus.hex`, injectorLayout(SLICE_FIELDS, { lfsr: SLICE_LFSR }), content('stimulus for s_in', stimulus)) },
      { file: 'expected.hex', memory: 'h.chk_m_out.pattern', radix: 'h', records: writePatternFile(`${dir}/expected.hex`, checkerLayout(SLICE_FIELDS, { lfsr: SLICE_LFSR }), content('expected on m_out', expected)) }
    ]
  })
  testcases.push({ manifest, configurations: [configuration] })
}

const runs = generateTestbenches({
  dut: 'StreamSlice',
  testbench: 'SliceFail',
  outRoot: OUT,
  configurations,
  testcases,
  modes: ['preloaded', 'reloaded'],
  parameters: sliceOrderParameters,
  harness: build => new SliceOrderHarness(build),
  buildDut: config => streamSliceDut(config.parameters),
  fpga: true
})
for (const r of runs) console.log(`${r.mode} ${r.configuration} ${r.testcase}: ${r.top}, run in sv-examples/tb_failing/StreamSlice/SliceFail/${r.runDir}/`)
