// The example on Module.defineBuild(): FPGA builds define a vendor's view and a low-latency view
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
m.addSignal('stage', { width: 8 })
// #region example
// FPGA builds define TSSV_LOW_LATENCY with TSSV_XILINX. The module is checked with no view
// defined, with TSSV_XILINX, with TSSV_LOW_LATENCY, and, for build fpga_low_latency, with both
Module.defineBuild('fpga_low_latency', ['TSSV_XILINX', 'TSSV_LOW_LATENCY'])
// A Xilinx build registers d_q again
m.views({
  TSSV_XILINX: () => {
    m.addRegister({ d: 'd_q', clk: 'clk', reset: 'rst_b', q: 'stage' })
  },
  default: () => {
    m.addAssign({ in: new Expr('d_q'), out: 'stage' })
  }
})
// A low-latency build drops the output register
m.views({
  TSSV_LOW_LATENCY: () => {
    m.addAssign({ in: new Expr('stage'), out: 'q' })
  },
  default: () => {
    m.addRegister({ d: 'stage', clk: 'clk', reset: 'rst_b', q: 'q' })
  }
})
// #endregion example
writeExample('defineBuild', m)
