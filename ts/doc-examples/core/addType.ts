// The example on Module.addType(): a state machine whose state enum is the module's own, since no
// port or other module uses it. Run by `npm run docs:examples`.
import { Expr, Module } from 'tssv/lib/core/TSSV'
import { Enum } from 'tssv/lib/core/Types'
import { writeExample } from './writeExample.js'

const m = new Module({ name: 'TypeExample' }, {
  clk: { direction: 'input', isClock: 'posedge' },
  rst_n: { direction: 'input', isReset: 'lowasync' },
  go: { direction: 'input' },
  done: { direction: 'input' },
  busy: { direction: 'output' }
})
// #region example
const state = m.addType(new Enum('state_e', 2, { IDLE: 0, RUN: 1, DRAIN: 2 }))
m.addSignal('state_q', { type: state })
m.addSignal('state_nxt', { type: state })
m.addCombAlways({ outputs: ['state_nxt'] }, `
  begin : next_state
    state_nxt = state_q;
    case (state_q)
      IDLE: if (go) state_nxt = RUN;
      RUN: if (done) state_nxt = DRAIN;
      default: state_nxt = IDLE;
    endcase
  end`)
m.addRegister({ d: 'state_nxt', q: 'state_q', clk: 'clk', reset: 'rst_n' }) // resets to IDLE
m.addAssign({ in: new Expr('state_q != IDLE'), out: 'busy' })
// #endregion example

writeExample('addType', m)
