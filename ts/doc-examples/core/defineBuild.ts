// The example on Module.defineBuild(): FPGA builds define a vendor's view and a trace view
// together, so a module that uses either is also checked with both defined. Run by
// `npm run docs:examples`.
import { Expr, Module } from 'tssv/lib/core/TSSV'
import { writeExample } from './writeExample.js'

const CLK = { direction: 'input', isClock: 'posedge' } as const
const RST = { direction: 'input', isReset: 'lowasync' } as const
const BYTE_IN = { direction: 'input', width: 8 } as const
const BYTE_OUT = { direction: 'output', width: 8 } as const

const m = new Module({ name: 'DefineBuildExample' }, { clk: CLK, rst_b: RST, d: BYTE_IN, q: BYTE_OUT })
m.addSignal('d_q', { width: 8 })
m.addRegister({ d: 'd', clk: 'clk', reset: 'rst_b', q: 'd_q' })
// #region example
// FPGA builds define TSSV_TRACE with TSSV_XILINX. The module is checked with no view defined,
// with TSSV_XILINX, with TSSV_TRACE, and, for build fpga_trace, with both
Module.defineBuild('fpga_trace', ['TSSV_XILINX', 'TSSV_TRACE'])
m.views({
  TSSV_XILINX: () => {
    m.addSignal('x_q', { width: 8 })
    m.addRegister({ d: 'd_q', clk: 'clk', reset: 'rst_b', q: 'x_q' })
    m.addAssign({ in: new Expr('x_q'), out: 'q' })
  },
  default: () => {
    m.addAssign({ in: new Expr('d_q'), out: 'q' })
  }
})
m.inView(['TSSV_TRACE'], () => {
  m.addBody('always_ff @(posedge clk) $display("q = %0d", q);')
})
// #endregion example
writeExample('defineBuild', m)
