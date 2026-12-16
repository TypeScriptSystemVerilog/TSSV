import { Module, type TSSVParameters, type IntRange, Expr } from 'tssv/lib/core/TSSV'
import { Memory } from 'tssv/lib/interfaces/Memory'

/** configuration parameters of the AXI4Lite_to_Memory module */
export interface AXI4Lite_to_Memory_Parameters extends TSSVParameters {
  /** width of the AXI4-Lite and Memory data buses, the two that AXI4-Lite allows (default 32) */
  DATA_WIDTH?: 32 | 64
  /** width of the AXI4-Lite and Memory address buses (default 32) */
  ADDR_WIDTH?: IntRange<16, 64>
}

/**
 * Converts an AXI4-Lite subordinate port into a Memory master port, one access at a time. It takes
 * the write address and the write data in either order, issues one Memory request, and responds
 * when the slave's `READY` is high again. See {@link Memory} for the Memory contract. When a write
 * and a read both wait, the one that didn't go last goes first.
 *
 * The AXI4-Lite signals are plain ports, `s_axil_*`, so that a top-level module can bring them out
 * for a board to connect, without `AxPROT`, which the bridge would ignore.
 *
 * @see doc/modules/AXI4Lite_to_Memory/AXI4Lite_to_Memory-spec.md
 */
export class AXI4Lite_to_Memory extends Module {
  /** this module's spec, named in the file header of each file it generates */
  static spec = 'doc/modules/AXI4Lite_to_Memory/AXI4Lite_to_Memory-spec.md'

  declare params: AXI4Lite_to_Memory_Parameters

  constructor (params: AXI4Lite_to_Memory_Parameters = {}) {
    super({
      name: params.name,
      DATA_WIDTH: params.DATA_WIDTH ?? 32,
      ADDR_WIDTH: params.ADDR_WIDTH ?? 32
    })
    const dataWidth = this.params.DATA_WIDTH ?? 32
    const addrWidth = this.params.ADDR_WIDTH ?? 32
    if (dataWidth !== 32 && dataWidth !== 64) throw Error(`AXI4Lite_to_Memory: DATA_WIDTH must be 32 or 64, got ${String(dataWidth)}`)
    // The address bits that pick a byte within a word, and the word address above them
    const byteBits = this.bitWidth(dataWidth / 8 - 1)
    const wordBits = addrWidth - byteBits

    this.IOs = {
      clk: { direction: 'input', isClock: 'posedge' },
      rst_b: { direction: 'input', isReset: 'lowasync' },
      ...axi4LitePorts(addrWidth, dataWidth)
    }
    this.addInterface('mem', new Memory({ DATA_WIDTH: dataWidth, ADDR_WIDTH: params.ADDR_WIDTH }, 'outward'))

    // What each request channel holds: a channel takes one transfer, and is full until the access
    // it belongs to completes. So every READY comes from a flop
    for (const [sig, width] of [
      ['aw_full_q', 1], ['aw_word_q', wordBits], ['w_full_q', 1], ['w_data_q', dataWidth], ['w_strb_q', dataWidth / 8],
      ['ar_full_q', 1], ['ar_word_q', wordBits], ['pick_rd', 1], ['go', 1], ['busy_q', 1], ['is_rd_q', 1],
      ['wr_settled', 1], ['rd_settled', 1], ['addr_rd', 1]
    ] as const) {
      this.addSignal(sig, { width })
    }
    const reg = (q: string, d: string, en?: string): void => {
      this.addRegister({ d: new Expr(d), clk: 'clk', reset: 'rst_b', q, ...(en === undefined ? {} : { en: new Expr(en) }) })
    }
    reg('aw_full_q', 'aw_full_q ? !wr_settled : s_axil_awvalid')
    reg('w_full_q', 'w_full_q ? !wr_settled : s_axil_wvalid')
    reg('ar_full_q', 'ar_full_q ? !rd_settled : s_axil_arvalid')
    reg('aw_word_q', `s_axil_awaddr[${addrWidth - 1}:${byteBits}]`, 's_axil_awvalid && !aw_full_q')
    reg('w_data_q', 's_axil_wdata', 's_axil_wvalid && !w_full_q')
    reg('w_strb_q', 's_axil_wstrb', 's_axil_wvalid && !w_full_q')
    reg('ar_word_q', `s_axil_araddr[${addrWidth - 1}:${byteBits}]`, 's_axil_arvalid && !ar_full_q')
    this.addAssign({ in: new Expr('!aw_full_q'), out: 's_axil_awready' })
    this.addAssign({ in: new Expr('!w_full_q'), out: 's_axil_wready' })
    this.addAssign({ in: new Expr('!ar_full_q'), out: 's_axil_arready' })

    // One access at a time: a request goes out when the last one has settled and its response has
    // been taken. A read goes first unless a write waits too and the last access was a read
    this.addAssign({ in: new Expr('ar_full_q && !(aw_full_q && w_full_q && is_rd_q)'), out: 'pick_rd' })
    this.addAssign({ in: new Expr('(ar_full_q || (aw_full_q && w_full_q)) && !busy_q && !s_axil_bvalid && !s_axil_rvalid && mem.READY'), out: 'go' })
    this.addAssign({ in: new Expr('go && pick_rd'), out: 'mem.RE' })
    this.addAssign({ in: new Expr('go && !pick_rd'), out: 'mem.WE' })
    reg('is_rd_q', 'pick_rd', 'go')

    // The access is in flight from the cycle after its request until READY is high
    reg('busy_q', 'go || (busy_q && !mem.READY)')
    this.addAssign({ in: new Expr('busy_q && mem.READY && !is_rd_q'), out: 'wr_settled' })
    this.addAssign({ in: new Expr('busy_q && mem.READY && is_rd_q'), out: 'rd_settled' })

    // The address and write data hold from the request until the access settles, as the Memory
    // contract asks: the channel that holds them stays full until then
    this.addAssign({ in: new Expr('busy_q ? is_rd_q : pick_rd'), out: 'addr_rd' })
    this.addAssign({ in: new Expr(`{addr_rd ? ar_word_q : aw_word_q, ${byteBits}'b0}`), out: 'mem.ADDR' })
    this.addAssign({ in: new Expr('w_data_q'), out: 'mem.DATA_WR' })
    this.addAssign({ in: new Expr('w_strb_q'), out: 'mem.WSTRB' })

    // The responses, held until they are taken. A Memory bus has no errors, so both are OKAY
    reg('s_axil_bvalid', 's_axil_bvalid ? !s_axil_bready : wr_settled')
    reg('s_axil_rvalid', 's_axil_rvalid ? !s_axil_rready : rd_settled')
    reg('s_axil_rdata', 'mem.DATA_RD', 'rd_settled')
    this.addAssign({ in: new Expr("2'b00"), out: 's_axil_bresp' })
    this.addAssign({ in: new Expr("2'b00"), out: 's_axil_rresp' })

    // AXI allows no combinational path from a subordinate's inputs to its outputs. These are the
    // paths a faster bridge would be tempted by: within a channel, and from a response to the
    // next request
    for (const [from, to] of [['awvalid', 'awready'], ['wvalid', 'wready'], ['bready', 'bvalid'], ['arvalid', 'arready'], ['rready', 'rvalid'], ['bready', 'awready'], ['rready', 'arready']]) {
      this.addNoCombinationalPathContract(`s_axil_${from}`, `s_axil_${to}`)
    }

    this.addBody(`
      // An address names a whole word; WSTRB picks the bytes of a write, and a read returns all of
      // them, as AXI4-Lite says. So the bits that pick a byte are ignored
      /* verilator lint_off UNUSEDSIGNAL */
      logic unused_addr_bits;
      /* verilator lint_on UNUSEDSIGNAL */
      assign unused_addr_bits = ^{s_axil_awaddr[${byteBits - 1}:0], s_axil_araddr[${byteBits - 1}:0]};
    `)
  }
}

/** A port of an AXI4-Lite subordinate: its direction and width */
interface AXI4LitePort { direction: 'input' | 'output', width: number }

/**
 * The AXI4-Lite subordinate port as plain ports, `s_axil_*`, without `AxPROT`. A module that
 * instantiates the bridge brings them out with this, so that the two can't differ.
 */
export function axi4LitePorts (addrWidth: number, dataWidth: 32 | 64): Record<`s_axil_${string}`, AXI4LitePort> {
  return {
    s_axil_awaddr: { direction: 'input', width: addrWidth },
    s_axil_awvalid: { direction: 'input', width: 1 },
    s_axil_awready: { direction: 'output', width: 1 },
    s_axil_wdata: { direction: 'input', width: dataWidth },
    s_axil_wstrb: { direction: 'input', width: dataWidth / 8 },
    s_axil_wvalid: { direction: 'input', width: 1 },
    s_axil_wready: { direction: 'output', width: 1 },
    s_axil_bresp: { direction: 'output', width: 2 },
    s_axil_bvalid: { direction: 'output', width: 1 },
    s_axil_bready: { direction: 'input', width: 1 },
    s_axil_araddr: { direction: 'input', width: addrWidth },
    s_axil_arvalid: { direction: 'input', width: 1 },
    s_axil_arready: { direction: 'output', width: 1 },
    s_axil_rdata: { direction: 'output', width: dataWidth },
    s_axil_rresp: { direction: 'output', width: 2 },
    s_axil_rvalid: { direction: 'output', width: 1 },
    s_axil_rready: { direction: 'input', width: 1 }
  }
}

export default AXI4Lite_to_Memory
