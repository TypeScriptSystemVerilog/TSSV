import { Expr, type IntRange } from 'tssv/lib/core/TSSV'
import { Memory } from 'tssv/lib/interfaces/Memory'
import { AXI4Lite_to_Memory, axi4LitePorts } from 'tssv/lib/modules/AXI4Lite_to_Memory'
import { type DirectedCase, type DirectedRow, type LaneValue } from 'tssv/lib/tb/directedTable'
import { Harness } from 'tssv/lib/tb/Harness'
import { type JsonValue } from 'tssv/lib/tb/testbenchConfiguration'
import { harnessDut, type HarnessBuild } from 'tssv/lib/tb/testbenchGenerator'
import { VectorPlayer, fetchWidth, type DriveLane } from 'tssv/lib/tb/VectorPlayer'
import { VectorChecker, type CheckLane } from 'tssv/lib/tb/VectorChecker'

/** A BridgeTable configuration's parameters: the bridge's two bus widths. */
export interface BridgeTableParameters {
  dataWidth: 32 | 64
  addrWidth: IntRange<16, 64>
}

/** Checks a BridgeTable configuration's parameters, for the testbench generator. */
export function bridgeTableParameters (raw: Record<string, JsonValue>, where: string): BridgeTableParameters {
  for (const key of Object.keys(raw)) {
    if (key !== 'dataWidth' && key !== 'addrWidth') throw Error(`${where}: parameters has ${key}; a BridgeTable configuration has only dataWidth and addrWidth`)
  }
  const { dataWidth, addrWidth } = raw
  if (dataWidth !== 32 && dataWidth !== 64) throw Error(`${where}: parameters.dataWidth must be 32 or 64, got ${JSON.stringify(dataWidth)}`)
  if (typeof addrWidth !== 'number' || !Number.isInteger(addrWidth) || addrWidth < 16 || addrWidth > 64) throw Error(`${where}: parameters.addrWidth must be 16 to 64, got ${JSON.stringify(addrWidth)}`)
  return { dataWidth, addrWidth: addrWidth as BridgeTableParameters['addrWidth'] }
}

/** The bridge's `mem` signals, by lane: what the table plays as the slave, and what it checks */
const MEM_DRIVEN = { mem_ready: 'READY', mem_data_rd: 'DATA_RD' }
const MEM_CHECKED = { mem_we: 'WE', mem_re: 'RE', mem_addr: 'ADDR', mem_data_wr: 'DATA_WR', mem_wstrb: 'WSTRB' }

/** The table's lanes: the bridge's inputs, which the player drives, and its outputs, which the checker checks */
export function bridgeLanes ({ dataWidth, addrWidth }: BridgeTableParameters): { driven: DriveLane[], checked: CheckLane[] } {
  const axi = Object.entries(axi4LitePorts(addrWidth, dataWidth))
  const of = (direction: string): DriveLane[] => axi.filter(([, p]) => p.direction === direction).map(([port, p]) => ({ port, width: p.width }))
  return {
    driven: [...of('input'), { port: 'mem_ready', width: 1 }, { port: 'mem_data_rd', width: dataWidth }],
    checked: [...of('output'), { port: 'mem_we', width: 1 }, { port: 'mem_re', width: 1 }, { port: 'mem_addr', width: addrWidth }, { port: 'mem_data_wr', width: dataWidth }, { port: 'mem_wstrb', width: dataWidth / 8 }]
  }
}

/**
 * BridgeTableHarness — drives an AXI4Lite_to_Memory's AXI4-Lite port and plays the slave on its
 * Memory port, from a directed table, and checks every output in the cycles that the table names.
 *
 * TB spec: doc/modules/AXI4Lite_to_Memory/AXI4Lite_to_Memory-tb-spec.md. It checks the module
 * spec's Functional Description. The table is a testcase, written by `bridgeCases()`.
 *
 *   play ──s_axil_* inputs, mem_ready, mem_data_rd──▶ dut ──s_axil_* outputs, mem_*──▶ chk
 *     └────────────────────────── row, fetch, run ──────────────────────────────────────┘
 *
 * Checks: one per output, named after it.
 */
export class BridgeTableHarness extends Harness {
  constructor (build: HarnessBuild<BridgeTableParameters>) {
    super({ name: build.name })
    const { dataWidth, addrWidth } = build.config.parameters
    const { driven, checked } = bridgeLanes(build.config.parameters)
    const stimulus = build.memory('h.play.pattern')
    const expected = build.memory('h.chk.pattern')
    const size = stimulus.records ?? stimulus.depth

    const dutBindings: Record<string, string> = { clk: 'clk', rst_b: 'rst_b', mem: 'mem' }
    const playerBindings: Record<string, string> = { clk: 'clk', rst_b: 'rst_b', row: 'row', fetch: 'fetch', run: 'run', done: 'done' }
    const checkerBindings: Record<string, string> = { clk: 'clk', rst_b: 'rst_b', row: 'row', fetch: 'fetch', run: 'run' }
    for (const { port, width } of [...driven, ...checked]) {
      this.addSignal(port, { width })
      if (port.startsWith('s_axil_')) dutBindings[port] = port
    }
    for (const { port } of driven) playerBindings[port] = port
    for (const { port } of checked) {
      checkerBindings[port] = port
      checkerBindings[`fail_${port}`] = this.check(port, `${port} follows the testcase's table`, VectorChecker.firstError('chk', port, 'cycle'))
    }
    this.addInterface('mem', new Memory({ DATA_WIDTH: dataWidth, ADDR_WIDTH: addrWidth }))
    for (const [lane, sig] of Object.entries(MEM_DRIVEN)) this.addAssign({ in: new Expr(lane), out: `mem.${sig}` })
    for (const [lane, sig] of Object.entries(MEM_CHECKED)) this.addAssign({ in: new Expr(`mem.${sig}`), out: lane })

    this.addSignal('row', { width: this.bitWidth(size) })
    this.addSignal('fetch', { width: fetchWidth(size) })
    this.addSignal('run', { width: 1 })
    const play = new VectorPlayer({ name: `VectorPlayer_${build.name}`, rows: stimulus.records, lanes: driven, memory: build.mode, depth: stimulus.depth, file: stimulus.file })
    this.addSubmodule('play', play, { ...playerBindings, ...this.registerMemories('play', play) }, false)
    const chk = new VectorChecker({ name: `VectorChecker_${build.name}`, rows: expected.records, lanes: checked, memory: build.mode, depth: expected.depth, file: expected.file })
    this.addSubmodule('chk', chk, { ...checkerBindings, ...this.registerMemories('chk', chk) }, false)
    this.addSubmodule('dut', harnessDut(build), dutBindings, false)
    this.finish()
  }
}

/** The DUT of a BridgeTable configuration, for the testbench generator's `buildDut`. */
export function bridgeTableDut (p: BridgeTableParameters): AXI4Lite_to_Memory {
  return new AXI4Lite_to_Memory({ DATA_WIDTH: p.dataWidth, ADDR_WIDTH: p.addrWidth })
}

/** What every output but the data and addresses is in a cycle where the bridge does nothing */
const QUIET = { s_axil_awready: 1, s_axil_wready: 1, s_axil_arready: 1, s_axil_bvalid: 0, s_axil_rvalid: 0, mem_we: 0, mem_re: 0 }

/**
 * The directed cases, for a bridge of `dataWidth` bits. Each row is a cycle, and names every
 * control output, starting from QUIET, so a pulse that comes early, late or twice fails. The
 * slave is zero-wait, `mem_ready` high, unless a case drives it. The expected values come from the
 * module spec's timing diagrams and rules, not from the RTL.
 */
export function bridgeCases ({ dataWidth }: BridgeTableParameters): DirectedCase[] {
  const word = dataWidth / 8
  // `n`, repeated over the bus's bytes, so that every byte lane carries something
  const data = (n: number): bigint => BigInt(`0x${n.toString(16).padStart(2, '0').repeat(word)}`)
  const all = (1 << word) - 1
  const row = (drive: Record<string, LaneValue>, expect: Record<string, LaneValue> = {}): DirectedRow => ({ drive, expect: { ...QUIET, ...expect } })
  const aw = (n: number): Record<string, LaneValue> => ({ s_axil_awvalid: 1, s_axil_awaddr: n * word })
  const w = (n: number, strb = all): Record<string, LaneValue> => ({ s_axil_wvalid: 1, s_axil_wdata: data(n), s_axil_wstrb: strb })
  const ar = (n: number): Record<string, LaneValue> => ({ s_axil_arvalid: 1, s_axil_araddr: n * word })
  const noWr = { s_axil_awvalid: 0, s_axil_wvalid: 0 }
  // A write's channels are full from the cycle after they are taken until the access settles
  const wrFull = { s_axil_awready: 0, s_axil_wready: 0 }
  const rdFull = { s_axil_arready: 0 }
  const write = (n: number, d: number, strb = all): Record<string, LaneValue> => ({ mem_addr: n * word, mem_data_wr: data(d), mem_wstrb: strb })
  return [
    { label: 'idle after reset', rows: [row({ mem_ready: 1, s_axil_bready: 1, s_axil_rready: 1 }), row({})] },
    {
      label: 'write, address and data together',
      rows: [
        row({ ...aw(1), ...w(0x11) }),
        row(noWr, { ...wrFull, mem_we: 1, ...write(1, 0x11) }),
        row({}, { ...wrFull, ...write(1, 0x11) }),
        row({}, { s_axil_bvalid: 1, s_axil_bresp: 0 }),
        row({})
      ]
    },
    {
      label: 'write, address two cycles before data',
      rows: [
        row(aw(2)),
        row({ s_axil_awvalid: 0 }, { s_axil_awready: 0 }),
        row(w(0x22), { s_axil_awready: 0 }),
        row({ s_axil_wvalid: 0 }, { ...wrFull, mem_we: 1, ...write(2, 0x22) }),
        row({}, { ...wrFull, ...write(2, 0x22) }),
        row({}, { s_axil_bvalid: 1 })
      ]
    },
    {
      label: 'write, data a cycle before address',
      rows: [
        row(w(0x33)),
        row({ s_axil_wvalid: 0, ...aw(3) }, { s_axil_wready: 0 }),
        row({ s_axil_awvalid: 0 }, { ...wrFull, mem_we: 1, ...write(3, 0x33) }),
        row({}, { ...wrFull, ...write(3, 0x33) }),
        row({}, { s_axil_bvalid: 1 })
      ]
    },
    {
      label: 'write response held until it is taken, with the next write waiting behind it',
      rows: [
        row({ ...aw(4), ...w(0x44), s_axil_bready: 0 }),
        row(noWr, { ...wrFull, mem_we: 1, ...write(4, 0x44) }),
        row({}, wrFull),
        row({ ...aw(5), ...w(0x55, 1) }, { s_axil_bvalid: 1 }),
        row(noWr, { ...wrFull, s_axil_bvalid: 1 }),
        row({ s_axil_bready: 1 }, { ...wrFull, s_axil_bvalid: 1 }),
        row({}, { ...wrFull, mem_we: 1, ...write(5, 0x55, 1) }),
        row({}, wrFull),
        row({}, { s_axil_bvalid: 1 })
      ]
    },
    {
      label: 'read',
      rows: [
        row(ar(6)),
        row({ s_axil_arvalid: 0 }, { ...rdFull, mem_re: 1, mem_addr: 6 * word }),
        row({ mem_data_rd: data(0x66) }, { ...rdFull, mem_addr: 6 * word }),
        row({ mem_data_rd: data(0xee) }, { s_axil_rvalid: 1, s_axil_rdata: data(0x66), s_axil_rresp: 0 }),
        row({})
      ]
    },
    {
      label: 'read with two wait states, and its response held until it is taken',
      rows: [
        row({ ...ar(7), s_axil_rready: 0 }),
        row({ s_axil_arvalid: 0 }, { ...rdFull, mem_re: 1, mem_addr: 7 * word }),
        row({ mem_ready: 0 }, { ...rdFull, mem_addr: 7 * word }),
        row({}, { ...rdFull, mem_addr: 7 * word }),
        row({ mem_ready: 1, mem_data_rd: data(0x77) }, { ...rdFull, mem_addr: 7 * word }),
        row({ mem_data_rd: data(0xee) }, { s_axil_rvalid: 1, s_axil_rdata: data(0x77) }),
        row({}, { s_axil_rvalid: 1, s_axil_rdata: data(0x77) }),
        row({ s_axil_rready: 1 }, { s_axil_rvalid: 1, s_axil_rdata: data(0x77) }),
        row({})
      ]
    },
    {
      label: 'write with two wait states',
      rows: [
        row({ ...aw(8), ...w(0x88) }),
        row(noWr, { ...wrFull, mem_we: 1, ...write(8, 0x88) }),
        row({ mem_ready: 0 }, { ...wrFull, ...write(8, 0x88) }),
        row({}, { ...wrFull, ...write(8, 0x88) }),
        row({ mem_ready: 1 }, { ...wrFull, ...write(8, 0x88) }),
        row({}, { s_axil_bvalid: 1 })
      ]
    },
    {
      label: 'a read that arrives while a write is in flight leaves the write\'s address alone',
      rows: [
        row({ ...aw(14), ...w(0xe0) }),
        row({ ...noWr, ...ar(15) }, { ...wrFull, mem_we: 1, ...write(14, 0xe0) }),
        row({ mem_ready: 0, s_axil_arvalid: 0 }, { ...wrFull, ...rdFull, ...write(14, 0xe0) }),
        row({ mem_ready: 1 }, { ...wrFull, ...rdFull, ...write(14, 0xe0) }),
        row({}, { ...rdFull, s_axil_bvalid: 1 }),
        row({}, { ...rdFull, mem_re: 1, mem_addr: 15 * word }),
        row({ mem_data_rd: data(0xf0) }, { ...rdFull, mem_addr: 15 * word }),
        row({}, { s_axil_rvalid: 1, s_axil_rdata: data(0xf0) }),
        row(aw(16)),
        row({ ...w(0x10), s_axil_awvalid: 0 }, { s_axil_awready: 0 }),
        row(noWr, { ...wrFull, mem_we: 1, ...write(16, 0x10) }),
        row({}, wrFull),
        row({}, { s_axil_bvalid: 1 })
      ]
    },
    {
      label: 'a write and a read together, twice: after a write the read goes first, then they take turns',
      rows: [
        row({ ...aw(9), ...w(0x99), ...ar(10) }),
        row({ ...noWr, s_axil_arvalid: 0 }, { ...wrFull, ...rdFull, mem_re: 1, mem_addr: 10 * word }),
        row({ mem_data_rd: data(0xaa), ...ar(11) }, { ...wrFull, ...rdFull }),
        row({}, { ...wrFull, s_axil_rvalid: 1, s_axil_rdata: data(0xaa) }),
        row({ s_axil_arvalid: 0 }, { ...wrFull, ...rdFull, mem_we: 1, ...write(9, 0x99) }),
        row({}, { ...wrFull, ...rdFull }),
        row({}, { ...rdFull, s_axil_bvalid: 1 }),
        row({}, { ...rdFull, mem_re: 1, mem_addr: 11 * word }),
        row({ mem_data_rd: data(0xbb) }, rdFull),
        row({}, { s_axil_rvalid: 1, s_axil_rdata: data(0xbb) })
      ]
    },
    {
      label: 'an address inside a word names the whole word',
      rows: [
        row({ s_axil_awvalid: 1, s_axil_awaddr: 12 * word + word - 1, ...w(0xcc, all - 1) }),
        row(noWr, { ...wrFull, mem_we: 1, ...write(12, 0xcc, all - 1) }),
        row({}, wrFull),
        row({}, { s_axil_bvalid: 1 }),
        row({ s_axil_arvalid: 1, s_axil_araddr: 12 * word + 1 }),
        row({ s_axil_arvalid: 0 }, { ...rdFull, mem_re: 1, mem_addr: 12 * word }),
        row({ mem_data_rd: data(0xcd) }, rdFull),
        row({}, { s_axil_rvalid: 1, s_axil_rdata: data(0xcd) })
      ]
    },
    {
      label: 'a request waits for a slave that is busy on its own account',
      rows: [
        row({ mem_ready: 0, ...ar(13) }),
        row({ s_axil_arvalid: 0 }, rdFull),
        row({}, rdFull),
        row({ mem_ready: 1 }, { ...rdFull, mem_re: 1, mem_addr: 13 * word }),
        row({ mem_data_rd: data(0xdd) }, rdFull),
        row({}, { s_axil_rvalid: 1, s_axil_rdata: data(0xdd) }),
        row({})
      ]
    }
  ]
}

export default BridgeTableHarness
