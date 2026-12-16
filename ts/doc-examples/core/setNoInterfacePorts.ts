// The example on Module.setNoInterfacePorts(): a memory server whose Memory port is written as
// plain ports, and a parent that binds that port to its own bundle. Run by `npm run docs:examples`.
import { Expr, Module } from 'tssv/lib/core/TSSV'
import { Memory } from 'tssv/lib/interfaces/Memory'
import { writeExample } from './writeExample.js'

const CLK = { direction: 'input', isClock: 'posedge' } as const
const RST = { direction: 'input', isReset: 'lowasync' } as const

// #region example
// A read-only memory bus, seen from the memory's side: ADDR and RE are inputs, DATA_RD and READY
// outputs. The module's text names mem.<member>, with or without the setting
const server = new Module({ name: 'PlainPortServer' }, { clk: CLK, rst_b: RST })
server.addInterface('mem', new Memory({ type: 'rd_only' }, 'inward'))
server.addRegister({ d: 'mem.ADDR', clk: 'clk', reset: 'rst_b', en: 'mem.RE', q: 'mem.DATA_RD' })
server.addAssign({ in: new Expr("1'b1"), out: 'mem.READY' })
// Its ports become mem_ADDR, mem_RE, mem_DATA_RD and mem_READY
server.setNoInterfacePorts()

// The parent binds mem as any interface port, and its instance connects it member by member
const top = new Module({ name: 'PlainPortTop' }, {
  clk: CLK,
  rst_b: RST,
  addr: { direction: 'input', width: 32 },
  re: { direction: 'input' },
  data: { direction: 'output', width: 32 },
  ready: { direction: 'output' }
})
top.addInterface('bus', new Memory({ type: 'rd_only' }))
top.addSubmodule('u_server', server, { mem: 'bus' })
// #endregion example
top.addAssign({ in: new Expr('addr'), out: 'bus.ADDR' })
top.addAssign({ in: new Expr('re'), out: 'bus.RE' })
top.addAssign({ in: new Expr('bus.DATA_RD'), out: 'data' })
top.addAssign({ in: new Expr('bus.READY'), out: 'ready' })

writeExample('setNoInterfacePorts', top)
