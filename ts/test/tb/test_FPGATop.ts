/**
 * Checks of FPGATop's register map and of what the testbench generator writes for an FPGA
 * (doc/framework/fpga-top.md) that need no simulation. They read the register map and the files' names,
 * never the generated SV:
 *
 *   - the map of a reloaded harness: each memory's registers and load window, and each check's fail bit
 *     and first-error record;
 *   - the map of a preloaded one, and of one with a simulation-only check;
 *   - signalWidth(), which sizes the records, and the paths it refuses;
 *   - the harnesses that FPGATop refuses;
 *   - the runs, load list and map file that `fpga` adds to the generator's output.
 *
 * tb_regression_sim runs SliceOrder and LoadBus through FPGATop, and tb_failing_sim the runs that fail.
 */
import { Bits, Expr, TSSV_ROOT } from 'tssv/lib/core/TSSV'
import { Harness } from 'tssv/lib/tb/Harness'
import { FPGATop } from 'tssv/lib/tb/FPGATop'
import { fpgaRegisterMap } from 'tssv/lib/tb/fpgaRegisterMap'
import { LFSR } from 'tssv/lib/modules/LFSR'
import { writeConfiguration } from 'tssv/lib/tb/testbenchConfiguration'
import { writeManifest, writePatternFile } from 'tssv/lib/tb/patternFile'
import { checkerLayout, injectorLayout } from 'tssv/lib/tb/recordStream'
import { ALL_TESTCASES, generateTestbenches } from 'tssv/lib/tb/testbenchGenerator'
import { SliceOrderHarness, SLICE_FIELDS, SLICE_LFSR, sliceOrderParameters, sliceOrderTestcase, streamSliceDut } from './RecordStreamHarness.js'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

/** SliceOrder's harness, whose two memories hold 48 words of 68 bits: `last` in a hex digit, and a 64-bit seed */
const sliceOrder = (mode: 'preloaded' | 'reloaded'): SliceOrderHarness => new SliceOrderHarness({
  config: { configuration: 'stages2', parameters: { stages: 2 }, depths: {}, maxCycles: 2000 },
  name: `slice_${mode}`,
  mode,
  memory: () => ({ depth: 48, ...(mode === 'preloaded' ? { file: 'patterns/x.hex', records: 40 } : {}) })
})

/** A harness of one LFSR, with the checks and domains that `build` gives it */
class Small extends Harness {
  constructor (build: (h: Small) => void, domains?: Array<{ name: string, period: number }>, finish = true) {
    super({ name: 'small', domains })
    const s = domains === undefined ? '' : `_${domains[0]?.name}`
    this.addSignal('value', { width: 16 })
    this.addSubmodule('gen', new LFSR({ width: 16n, seed: Bits.from(1n) }), { clk: `clk${s}`, rst_n: `rst_b${s}`, step: 1n, value: 'value' }, false)
    build(this)
    if (finish) this.finish()
  }

  simulationOnly (build: () => void): void { this.simOnly(build) }
}

void test('a reloaded harness: a load window per memory, a fail bit per check, and the records in order', () => {
  const map = new FPGATop({ name: 'top', harness: sliceOrder('reloaded') }).registerMap
  assert.equal(map.mode, 'reloaded')
  // 68 bits take 3 words, so records are 4 words apart, and 48 records take a window of 64
  assert.equal(map.loadStride, 16)
  assert.deepEqual(map.memories, [
    { memory: 'h.inj_s_in.pattern', registers: 0x1000, depth: 48, wordWidth: 68, words: 3, window: 0x100000 },
    { memory: 'h.chk_m_out.pattern', registers: 0x1010, depth: 48, wordWidth: 68, words: 3, window: 0x100400 }
  ])
  assert.equal(map.size, 0x100800)
  assert.deepEqual(map.checks.map(c => [c.name, c.fail, c.simOnly]), [['order', { offset: 0x100, bit: 0 }, false], ['progress', { offset: 0x100, bit: 1 }, false]])
  // The order check's record: a 6-bit index in one word, and two 33-bit values in two words each
  assert.deepEqual(map.checks.flatMap(c => c.record?.values ?? []), [
    { signal: 'chk_m_out.err_index', width: 6, offset: 0x10000 },
    { signal: 'chk_m_out.err_got', width: 33, offset: 0x10004 },
    { signal: 'chk_m_out.err_want', width: 33, offset: 0x1000c },
    { signal: 'traffic_phases.phase', width: 3, offset: 0x10014 }
  ])
})

void test('a preloaded harness has no load windows', () => {
  const map = new FPGATop({ name: 'top', harness: sliceOrder('preloaded') }).registerMap
  assert.equal(map.mode, 'preloaded')
  assert.equal(map.loadStride, 0)
  assert.deepEqual(map.memories.map(m => m.window), [undefined, undefined])
  assert.equal(map.size, 0x100000)
})

void test('a simulation-only check keeps its fail bit, marked, and has no record', () => {
  const harness = new Small(h => {
    h.addAssign({ in: new Expr('value[0]'), out: h.check('first', 'the first', { format: '%h', args: ['gen.state_q'] }) })
    h.simulationOnly(() => { h.addAssign({ in: new Expr('value[0]'), out: h.check('hold', 'simulation only', { format: '%h', args: ['not_built.err'] }) }) })
  })
  const map = fpgaRegisterMap('top', harness)
  assert.deepEqual(map.checks.map(c => [c.name, c.fail.bit, c.simOnly, c.record?.values.length]), [['first', 0, false, 1], ['hold', 1, true, undefined]])
})

void test('signalWidth() follows instance names to a signal or port, and refuses a path that leads nowhere', () => {
  const harness = sliceOrder('reloaded')
  assert.equal(harness.signalWidth('fail'), 2)
  assert.equal(harness.signalWidth('chk_m_out.err_got'), 33)
  assert.equal(harness.signalWidth('chk_m_out.pattern.rd_addr'), 6)
  for (const [path, message] of [
    ['chk.err_got', 'slice_reloaded: chk.err_got: slice_reloaded has no submodule chk'],
    ['chk_m_out.err', 'slice_reloaded: chk_m_out.err: RecordChecker_slice_reloaded_m_out has no signal or port err'],
    ['chk_m_out.pattern.mem', 'slice_reloaded: chk_m_out.pattern.mem is an array']
  ] as const) assert.throws(() => harness.signalWidth(path), { message })
})

void test('a harness FPGATop can\'t hold is refused', () => {
  const check = (h: Small): void => { h.addAssign({ in: new Expr('value[0]'), out: h.check('c', 'a check') }) }
  const many = (n: number) => (h: Small): void => { for (let i = 0; i < n; i++) h.addAssign({ in: new Expr('value[0]'), out: h.check(`c${i}`, 'a check') }) }
  const top = (harness: Harness) => () => new FPGATop({ name: 'top', harness })
  assert.throws(top(new Small(() => {}, undefined, false)), { message: 'top: harness small has no checks; it must call finish()' })
  assert.throws(top(new Small(check, [{ name: 'mmio', period: 10 }])), { message: 'top: harness small has a clock domain named mmio, which is the name of the host\'s' })
  assert.throws(top(new Small(many(2049))), { message: 'top: harness small has 2049 checks, and the register map has room for 2048' })
  assert.throws(top(new Small(h => { h.addAssign({ in: new Expr('value[0]'), out: h.check('c', 'a check', { format: '%h', args: ['gen.err'] }) }) })), /small: gen\.err: LFSR\w* has no signal or port err/)
})

void test('fpga adds a run per preloaded build, and one per reloaded build that runs all its testcases', () => {
  const ROOT = `${TSSV_ROOT}/sv-examples/tb/fpgaTest`
  rmSync(ROOT, { recursive: true, force: true })
  const configuration = `${ROOT}/inputs/stages2.json`
  writeConfiguration(configuration, { configuration: 'stages2', parameters: { stages: 2 }, depths: { 'h.inj_s_in.pattern': 48, 'h.chk_m_out.pattern': 48 }, maxCycles: 2000 })
  const testcases = ['one', 'two'].map(testcase => {
    const dir = `${ROOT}/inputs/${testcase}`
    const content = { dut: 'StreamSlice', testcase, purpose: 'test', recordNoun: 'record', objectNoun: 'packet', objects: sliceOrderTestcase(48) }
    writeManifest(`${dir}/${testcase}.json`, {
      testcase,
      files: [
        { file: 'stimulus.hex', memory: 'h.inj_s_in.pattern', radix: 'h', records: writePatternFile(`${dir}/stimulus.hex`, injectorLayout(SLICE_FIELDS, { lfsr: SLICE_LFSR }), content) },
        { file: 'expected.hex', memory: 'h.chk_m_out.pattern', radix: 'h', records: writePatternFile(`${dir}/expected.hex`, checkerLayout(SLICE_FIELDS, { lfsr: SLICE_LFSR }), content) }
      ]
    })
    return `${dir}/${testcase}.json`
  })
  const runs = generateTestbenches({
    dut: 'StreamSlice',
    testbench: 'SliceOrder',
    outRoot: `${ROOT}/out`,
    configurations: [configuration],
    testcases,
    modes: ['preloaded', 'reloaded'],
    parameters: sliceOrderParameters,
    harness: build => new SliceOrderHarness(build),
    buildDut: c => streamSliceDut(c.parameters),
    fpga: true
  })
  assert.deepEqual(runs.filter(r => r.fpga !== undefined).map(r => [r.mode, r.testcase, r.top, r.fpga, r.runDir]), [
    ['preloaded', 'one', 'tb_fpga_SliceOrder_stages2_one', 'fpga_SliceOrder_stages2_one', 'preloaded/stages2/one'],
    ['preloaded', 'two', 'tb_fpga_SliceOrder_stages2_two', 'fpga_SliceOrder_stages2_two', 'preloaded/stages2/two'],
    ['reloaded', ALL_TESTCASES, 'tb_fpga_SliceOrder_stages2_reloaded', 'fpga_SliceOrder_stages2_reloaded', 'reloaded/stages2']
  ])
  const build = `${ROOT}/out/StreamSlice/SliceOrder/reloaded/stages2`
  assert.equal(readFileSync(`${build}/fpga_load.txt`, 'utf8'), [
    'testcase one', 'h.inj_s_in.pattern 48 one/patterns/stimulus.hex', 'h.chk_m_out.pattern 48 one/patterns/expected.hex',
    'testcase two', 'h.inj_s_in.pattern 48 two/patterns/stimulus.hex', 'h.chk_m_out.pattern 48 two/patterns/expected.hex', ''
  ].join('\n'))
  const map = JSON.parse(readFileSync(`${build}/fpga_SliceOrder_stages2_reloaded.map.json`, 'utf8')) as { top: string, harness: string }
  assert.deepEqual([map.top, map.harness], ['fpga_SliceOrder_stages2_reloaded', 'SliceOrder_stages2_reloaded'])
  assert.ok(existsSync(`${build}/tb_fpga_SliceOrder_stages2_reloaded.sv`))
})
