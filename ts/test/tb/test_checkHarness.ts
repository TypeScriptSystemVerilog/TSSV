/**
 * Checks scripts/check-harness.mjs (doc/framework/testbench.md, "The sim-only boundary") on
 * harnesses with a part that isn't synthesizable, so that each way it can pass or fail is shown
 * (TSSV#232):
 *
 *   - a component that breaks lint and SYN-1 passes in simOnly(), the component's own submodule
 *     included, and the script names the files it left out;
 *   - the same component outside simOnly() fails, on both;
 *   - a component used inside and outside simOnly() is checked;
 *   - a file that the harness and its DUT's folder both have isn't reported as left out;
 *   - SYN-1 skips simulation-only text in the harness's own file, and sees the rest of it.
 *
 * Each fixture is a SimTop over a harness, written to a directory of its own. The tests read only
 * the script's result, never the generated SV.
 */
import TSSV, { Expr, Interface, TSSV_ROOT } from 'tssv/lib/core/TSSV'
import { Harness } from 'tssv/lib/tb/Harness'
import { SimTop } from 'tssv/lib/tb/SimTop'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const SCRIPT = join(TSSV_ROOT, 'scripts/check-harness.mjs')
const FIXTURES = mkdtempSync(join(tmpdir(), 'check-harness-'))
after(() => { rmSync(FIXTURES, { recursive: true, force: true }) })

/** A module that fails -Wall lint, since nothing reads its signal `idle`, and SYN-1, with its `initial` */
class Printer extends TSSV.Module {
  static takesName = true
  constructor () {
    super({ name: 'Printer' })
    this.IOs = { value: { direction: 'input' }, bad: { direction: 'output' } }
    this.addSignal('idle', { width: 1 })
    this.addAssign({ in: new Expr('!value'), out: 'idle' })
    this.addBody('initial $display("watching");')
    this.addAssign({ in: new Expr('value'), out: 'bad' })
  }
}

/** A module that only wraps a Printer */
class PrinterWrapper extends TSSV.Module {
  static takesName = true
  constructor () {
    super({ name: 'PrinterWrapper' })
    this.IOs = { value: { direction: 'input' }, bad: { direction: 'output' } }
    this.addSubmodule('u_print', new Printer(), { value: 'value', bad: 'bad' }, false)
  }
}

/** What a fixture adds to the harness, beside its one check, `late` */
type Part = (h: FixtureHarness) => void

/** A harness that counts to 6 and is done, so `late`, which rises at 7, never fails, with the fixture's part added */
class FixtureHarness extends Harness {
  constructor (part: Part) {
    super({ name: 'Fixture' })
    this.addSignal('cnt', { width: 3 })
    this.addRegister({ d: new Expr("cnt + 3'd1"), clk: 'clk', reset: 'rst_b', q: 'cnt' })
    this.addAssign({ in: new Expr("cnt == 3'd6"), out: 'done' })
    this.addAssign({ in: new Expr("cnt == 3'd7"), out: this.check('late', 'the run ends in time') })
    part(this)
    this.finish()
  }

  inSimOnly (build: () => void): void { this.simOnly(build) }

  /** Adds `component` as instance `name`, its `bad` output a check of the same name */
  addPrinter (name: string, component: TSSV.Module): void {
    this.addSubmodule(name, component, { value: 'fail_late', bad: this.check(name, 'the run ends in time, as a Printer sees it') }, false)
  }
}

/** A one-signal interface, for a DUT with an interface port */
class Wire extends Interface {
  constructor (role?: string) {
    super('Wire', {}, role, { value: { width: 1 } })
    this.modports = { sink: { value: 'input' } }
  }
}

/** A DUT with an interface port: its folder and the harness's each have the interface's file */
class WireDut extends TSSV.Module {
  static takesName = true
  constructor () {
    super({ name: 'WireDut' })
    this.IOs = { y: { direction: 'output' } }
    this.addInterface('w', new Wire('sink'))
    this.addAssign({ in: new Expr('w.value'), out: 'y' })
  }
}

let made = 0

/**
 * Writes a SimTop over a harness with `part`, and runs the script on it: its exit code and output.
 * `dut`, a module that `part` instantiates, goes in a folder of its own, as the testbench
 * generator writes a DUT: dut/<configuration>/ beside the build folder reloaded/<configuration>/.
 */
function checkHarness (part: Part, dut?: TSSV.Module): { status: number | null, out: string } {
  const root = join(FIXTURES, `t${made++}`)
  const dir = join(root, 'reloaded/only')
  dut?.writeSystemVerilogFiles(join(root, 'dut/only'))
  new SimTop({ name: 'tb_Fixture', harness: new FixtureHarness(part), maxCycles: 20 })
    .writeSystemVerilogFiles(dir, { omit: dut === undefined ? [] : [dut] })
  const r = spawnSync(process.execPath, [SCRIPT, join(dir, 'tb_Fixture.sv')], { encoding: 'utf8' })
  return { status: r.status, out: r.stdout + r.stderr }
}

void test('a harness with nothing simulation-only passes, and leaves no file out', () => {
  const r = checkHarness(() => {})
  assert.equal(r.status, 0, r.out)
  assert.equal(r.out.trim(), 'PASS: Fixture is synthesizable (lint -Wall --no-timing, SYN-1 over 1 files)')
})

void test('a component in simOnly() needn\'t be synthesizable, nor need what it instantiates', () => {
  const r = checkHarness(h => { h.inSimOnly(() => { h.addPrinter('print', new PrinterWrapper()) }) })
  assert.equal(r.status, 0, r.out)
  // The files left out, in the order the harness reaches them
  assert.ok(r.out.includes('SYN-1 over 1 files; not in it: PrinterWrapper.sv, Printer.sv)'), r.out)
})

void test('the same component outside simOnly() fails both checks', () => {
  const r = checkHarness(h => { h.addPrinter('print', new PrinterWrapper()) })
  assert.equal(r.status, 1, r.out)
  assert.ok(r.out.includes('%Warning-UNUSEDSIGNAL'), r.out)
  assert.ok(r.out.includes('SYN-1: Printer.sv: testbench-only construct "initial"'), r.out)
})

void test('a component used both inside and outside simOnly() is checked', () => {
  const printer = new Printer()
  const r = checkHarness(h => {
    h.addPrinter('print', printer)
    h.inSimOnly(() => { h.addPrinter('print_sim', printer) })
  })
  assert.equal(r.status, 1, r.out)
  assert.ok(r.out.includes('SYN-1: Printer.sv: testbench-only construct "initial"'), r.out)
})

void test('an interface that the harness and its DUT\'s folder both have isn\'t left out', () => {
  const dut = new WireDut()
  const r = checkHarness(h => {
    h.addInterface('w', new Wire())
    h.addAssign({ in: new Expr('cnt[0]'), out: 'w.value' })
    h.addSubmodule('dut', dut, { w: 'w', y: h.check('y', 'the DUT passes its input on') }, false)
  }, dut)
  assert.equal(r.status, 0, r.out)
  assert.equal(r.out.trim(), 'PASS: Fixture is synthesizable (lint -Wall --no-timing, SYN-1 over 3 files)')
})

void test('SYN-1 skips simulation-only text in the harness\'s own file, and only that', () => {
  const inside = checkHarness(h => { h.inSimOnly(() => { h.addBody('initial $display("in simulation");') }) })
  assert.equal(inside.status, 0, inside.out)
  const outside = checkHarness(h => { h.addBody('initial $display("in every build");') })
  assert.equal(outside.status, 1, outside.out)
  assert.ok(outside.out.includes('SYN-1: Fixture.sv: testbench-only construct "initial"'), outside.out)
})
