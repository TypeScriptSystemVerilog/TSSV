// The contract check of the simulation-only example (doc/framework/testbench.md, "Simulation-only
// checks"): MergeSourcesHarness (RecordStreamHarness.ts) has one in simOnly(). It is test code, not
// tier 1.
import TSSV, { Expr } from 'tssv/lib/core/TSSV'
import { type CheckDetail } from 'tssv/lib/tb/Harness'

export interface StreamHoldCheck_Parameters extends TSSV.TSSVParameters {
  /** Bits in a word. */
  width: number
}

/**
 * StreamHoldCheck — watches a valid/ready stream and checks, every cycle, that a word offered
 * while `ready` is low is still offered, unchanged, in the next cycle. `fail` rises at the first
 * violation and stays high. The word that waited, and what followed it, are latched then for
 * `detail()`.
 *
 * Ports: `clk`, `rst_b`, `valid`, `ready`, `word` in; `fail` out.
 */
export class StreamHoldCheck extends TSSV.Module {
  constructor (params: StreamHoldCheck_Parameters) {
    super({ width: params.width })
    const w = params.width
    this.IOs = {
      clk: { direction: 'input', isClock: 'posedge' },
      rst_b: { direction: 'input', isReset: 'lowasync' },
      valid: { direction: 'input' },
      ready: { direction: 'input' },
      word: { direction: 'input', width: w },
      fail: { direction: 'output' }
    }

    // The last cycle: whether a word waited in it, and the word
    this.addSignal('waited', { width: 1 })
    this.addSignal('was_word', { width: w })
    this.addRegister({ d: new Expr('valid && !ready'), clk: 'clk', reset: 'rst_b', q: 'waited' })
    this.addRegister({ d: 'word', clk: 'clk', reset: 'rst_b', q: 'was_word' })

    this.addSignal('bad', { width: 1 })
    this.addAssign({ in: new Expr('waited && !(valid && word == was_word)'), out: 'bad' })
    this.addRegister({ d: new Expr('fail || bad'), clk: 'clk', reset: 'rst_b', q: 'fail' })

    const first = new Expr('bad && !fail')
    this.addSignal('err_was_word', { width: w })
    this.addSignal('err_valid', { width: 1 })
    this.addSignal('err_word', { width: w })
    this.addRegister({ d: 'was_word', clk: 'clk', reset: 'rst_b', en: first, q: 'err_was_word' })
    this.addRegister({ d: 'valid', clk: 'clk', reset: 'rst_b', en: first, q: 'err_valid' })
    this.addRegister({ d: 'word', clk: 'clk', reset: 'rst_b', en: first, q: 'err_word' })
  }

  /** The check's detail line, for the instance at `path` in the harness: the first word that didn't hold. */
  static detail (path: string): CheckDetail {
    return { format: 'first: word %h waited, then valid was %b with word %h', args: [`${path}.err_was_word`, `${path}.err_valid`, `${path}.err_word`] }
  }
}

export default StreamHoldCheck
