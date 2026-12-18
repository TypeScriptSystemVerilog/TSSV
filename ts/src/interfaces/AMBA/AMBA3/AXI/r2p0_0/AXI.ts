import { type TSSVParameters, type IntRange, Interface, type Signal, type Signals } from 'tssv/lib/core/TSSV'

/**
 * Interface defining the parameters of the AXI TSSV Interface bundle
 */
export interface AXI_Parameters extends TSSVParameters {
  ID_WIDTH?: IntRange<1, 16>

  ADDR_WIDTH?: IntRange<16, 64>

  DATA_WIDTH?: 32 | 64 | 128 | 256 | 512

  USER_WIDTH?: IntRange<1, 64>

  QOS?: 'withQOS' | 'noQOS'

  REGION?: 'withREGION' | 'noREGION'
}

export interface AXI_Signals extends Signals {
  ACLK: { width: 1, isClock: 'posedge' }
  ACLKEN: { width: 1 }
  ARESETn: { width: 1, isReset: 'lowasync' }
  AWID: Signal
  AWADDR: Signal
  AWLEN: { width: 4 }
  AWSIZE: { width: 3 }
  AWBURST: { width: 2 }
  AWLOCK: { width: 2 }
  AWCACHE: { width: 4 }
  AWPROT: { width: 3 }
  AWVALID: { width: 1 }
  AWREADY: { width: 1 }
  WID: Signal
  WDATA: Signal
  WSTRB: Signal
  WLAST: { width: 1 }
  WVALID: { width: 1 }
  WREADY: { width: 1 }
  BID: Signal
  BRESP: { width: 2 }
  BVALID: { width: 1 }
  BREADY: { width: 1 }
  ARID: Signal
  ARADDR: Signal
  ARLEN: { width: 4 }
  ARSIZE: { width: 3 }
  ARBURST: { width: 2 }
  ARLOCK: { width: 2 }
  ARCACHE: { width: 4 }
  ARPROT: { width: 3 }
  ARVALID: { width: 1 }
  ARREADY: { width: 1 }
  RID: Signal
  RDATA: Signal
  RRESP: { width: 2 }
  RLAST: { width: 1 }
  RVALID: { width: 1 }
  RREADY: { width: 1 }
}

/**
 * Defines the role of the Interface instance
 * outward is used in module port interfaces that are transaction initiators
 * inward is used in module port interfaces that are transaction responders
 * leave role undefined to create just a bundle of interconnect wires
 */
export type AXI_Role = 'outward' | 'inward' | undefined

/**
 * TSSV Interface bundle for the AXI protocol
 */
export class AXI extends Interface {
  declare params: AXI_Parameters
  /**
   * VLNV Metadata
   */
  static readonly VLNV = {
    vendor: 'amba.com',
    library: 'AMBA3',
    name: 'AXI',
    version: 'r2p0_0'
  }

  /**
   * Create a new AXI Interface bundle with either outward or inward port interface
   * or just a bundle of interconnect wires
   * @param params param value set
   * @param role sets the role of this instance to choose outward or inward port interface
   * or just a bundle of interconnect wires
   */
  constructor (params: AXI_Parameters = {}, role: AXI_Role = undefined) {
    // Each default is given once, here. The name, the signals and the modports all use these values
    const ID_WIDTH = params.ID_WIDTH || 4
    const ADDR_WIDTH = params.ADDR_WIDTH || 32
    const DATA_WIDTH = params.DATA_WIDTH || 32
    const USER_WIDTH = params.USER_WIDTH || 0
    const QOS = params.QOS || 'withQOS'
    const REGION = params.REGION || 'noREGION'
    super(
      'AXI',
      { ID_WIDTH, ADDR_WIDTH, DATA_WIDTH, USER_WIDTH, QOS, REGION },
      role
    )
    this.signals = {
      ACLK: { width: 1, isClock: 'posedge' },
      ACLKEN: { width: 1 },
      ARESETn: { width: 1, isReset: 'lowasync' },
      AWID: { width: ID_WIDTH },
      AWADDR: { width: ADDR_WIDTH },
      AWLEN: { width: 4 },
      AWSIZE: { width: 3 },
      AWBURST: { width: 2 },
      AWLOCK: { width: 2 },
      AWCACHE: { width: 4 },
      AWPROT: { width: 3 },
      AWVALID: { width: 1 },
      AWREADY: { width: 1 },
      WID: { width: ID_WIDTH },
      WDATA: { width: DATA_WIDTH },
      WSTRB: { width: DATA_WIDTH >> 3 },
      WLAST: { width: 1 },
      WVALID: { width: 1 },
      WREADY: { width: 1 },
      BID: { width: ID_WIDTH },
      BRESP: { width: 2 },
      BVALID: { width: 1 },
      BREADY: { width: 1 },
      ARID: { width: ID_WIDTH },
      ARADDR: { width: ADDR_WIDTH },
      ARLEN: { width: 4 },
      ARSIZE: { width: 3 },
      ARBURST: { width: 2 },
      ARLOCK: { width: 2 },
      ARCACHE: { width: 4 },
      ARPROT: { width: 3 },
      ARVALID: { width: 1 },
      ARREADY: { width: 1 },
      RID: { width: ID_WIDTH },
      RDATA: { width: DATA_WIDTH },
      RRESP: { width: 2 },
      RLAST: { width: 1 },
      RVALID: { width: 1 },
      RREADY: { width: 1 }
    }
    if (USER_WIDTH > 0) {
      this.signals.AWUSER = { width: USER_WIDTH }
      this.signals.WUSER = { width: USER_WIDTH }
      this.signals.BUSER = { width: USER_WIDTH }
      this.signals.ARUSER = { width: USER_WIDTH }
      this.signals.RUSER = { width: USER_WIDTH }
    }
    // Add ARQOS and AWQOS if QOS is true
    if (QOS === 'withQOS') {
      this.signals.ARQOS = { width: 4 }
      this.signals.AWQOS = { width: 4 }
    }
    if (REGION === 'withREGION') {
      this.signals.ARREGION = { width: 4 }
      this.signals.AWREGION = { width: 4 }
    }
    this.modports = {
      outward: {
        ACLK: 'input',
        ACLKEN: 'input',
        ARESETn: 'input',
        AWID: 'output',
        AWADDR: 'output',
        AWLEN: 'output',
        AWSIZE: 'output',
        AWBURST: 'output',
        AWLOCK: 'output',
        AWCACHE: 'output',
        AWPROT: 'output',
        AWVALID: 'output',
        AWREADY: 'input',
        WID: 'output',
        WDATA: 'output',
        WSTRB: 'output',
        WLAST: 'output',
        WVALID: 'output',
        WREADY: 'input',
        BID: 'input',
        BRESP: 'input',
        BVALID: 'input',
        BREADY: 'output',
        ARID: 'output',
        ARADDR: 'output',
        ARLEN: 'output',
        ARSIZE: 'output',
        ARBURST: 'output',
        ARLOCK: 'output',
        ARCACHE: 'output',
        ARPROT: 'output',
        ARVALID: 'output',
        ARREADY: 'input',
        RID: 'input',
        RDATA: 'input',
        RRESP: 'input',
        RLAST: 'input',
        RVALID: 'input',
        RREADY: 'output'
      }
    }
    if (USER_WIDTH > 0) {
      this.modports.outward = {
        ...this.modports.outward,
        AWUSER: 'output',
        WUSER: 'output',
        BUSER: 'input',
        ARUSER: 'output',
        RUSER: 'input'
      }
    }
    // Add modports for QOS signals if QOS is true
    // Add modports for QOS signals if QOS is true
    if (QOS === 'withQOS') {
      this.modports.outward = {
        ...this.modports.outward,
        ARQOS: 'output',
        AWQOS: 'output'
      }
    }
    if (REGION === 'withREGION') {
      this.modports.outward = {
        ...this.modports.outward,
        AWREGION: 'output',
        ARREGION: 'output'
      }
    }
    // The bus clock, clock enable and reset are inputs on both modports
    const busInputs = ['ACLK', 'ACLKEN', 'ARESETn']
    this.modports.inward = Object.fromEntries(
      Object.entries(this.modports.outward).map(([key, value]) =>
        [key, (value === 'input' && !busInputs.includes(key)) ? 'output' : 'input']))
  }
}
