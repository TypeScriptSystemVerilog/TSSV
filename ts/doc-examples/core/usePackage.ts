// The example on Module.usePackage(): an interface whose package holds a constant and two types,
// and a module that types a port with one of them and names the package in its own text, with no
// instance of the interface. Run by `npm run docs:examples`.
import { Expr, Interface, Module, type TSSVParameters } from 'tssv/lib/core/TSSV'
import { Enum, PackedStruct } from 'tssv/lib/core/Types'
import { writeExample } from './writeExample.js'

interface PacketBus_Parameters extends TSSVParameters {
  /** the width of a data beat */
  dataWidth?: 8 | 16
}

// #region interface
// A packet bus. Its package, PacketBus_d<dataWidth>, holds dataWidth as a constant, and the types
// kind_e and head_t
class PacketBus extends Interface {
  static takesName = true // it builds its own name, PacketBus_d8, not PacketBus_8
  constructor (params: PacketBus_Parameters = {}, role: 'source' | 'sink' | undefined = undefined) {
    const dataWidth = params.dataWidth ?? 8
    super('PacketBus', { name: `PacketBus_d${dataWidth}`, dataWidth }, role)
    // each type is added after the types it uses
    const kind = this.addType(new Enum('kind_e', 2, { READ: 0, WRITE: 1 }))
    const head = this.addType(new PackedStruct('head_t', [
      { name: 'kind', type: kind }, // the first field is the most significant
      { name: 'dest', width: 4 },
      { name: 'len', width: 6 }
    ]))
    this.signals = { head: { type: head }, data: { width: dataWidth }, valid: {} }
    this.modports = {
      source: { head: 'output', data: 'output', valid: 'output' },
      sink: { head: 'input', data: 'input', valid: 'input' }
    }
  }
}
// #endregion interface

// #region example
const bus = new PacketBus({ dataWidth: 8 }) // no addInterface(): only its package is used
const m = new Module({ name: 'PackageExample' }, {
  head: { direction: 'input', type: bus.types.head_t }, // input PacketBus_d8::head_t head
  dest: { direction: 'output', width: 4 },
  is_write: { direction: 'output' },
  last: { direction: 'output' }
})
// The module's text names the package's enum member and constant, so it declares the package
const p = m.usePackage(bus)
m.addAssign({ in: new Expr('head.dest'), out: 'dest' })
m.addAssign({ in: new Expr(`head.kind == ${p.ref('WRITE')}`), out: 'is_write' })
m.addAssign({ in: new Expr(`head.len == 6'(${p.ref('dataWidth')} - 1)`), out: 'last' })
// #endregion example

writeExample('usePackage', m)
