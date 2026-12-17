import { type TSSVParameters, type IntRange, Interface, type Signal, type Signals } from 'tssv/lib/core/TSSV'

/**
 * Interface defining the parameters of the AXI4Stream TSSV Interface bundle
 */
export interface AXI4Stream_Parameters extends TSSVParameters {
  DATA_WIDTH?: 32 | 64 | 128 | 256 | 512 | 1024

  ID_WIDTH?: IntRange<1, 16>

  USER_WIDTH?: IntRange<0, 64>

  TDEST_WIDTH?: IntRange<4, 16>
}

export interface AXI4Stream_Signals extends Signals {
  ACLK: { width: 1, isClock: 'posedge' }
  ACLKEN: { width: 1 }
  ARESETn: { width: 1, isReset: 'lowasync' }
  TVALID: { width: 1 }
  TREADY: { width: 1 }
  TDATA: Signal
  TSTRB: Signal
  TKEEP: Signal
  TLAST: { width: 1 }
  TID: Signal
  TDEST: Signal
  TWAKEUP: { width: 1 }
}

/**
 * Defines the role of the Interface instance
 * master is used in module port interfaces that are transaction initiators
 * slave is used in module port interfaces that are transaction responders
 * leave role undefined to create just a bundle of interconnect wires
 */
export type AXI4Stream_Role = 'outward' | 'inward' | undefined

/**
 * TSSV Interface bundle for the AXI4Stream protocol
 */
export class AXI4Stream extends Interface {
  declare params: AXI4Stream_Parameters
  declare singals: AXI4Stream_Signals
  /**
   * VLNV Metadata
   */
  static readonly VLNV = {
    vendor: 'amba.com',
    library: 'AMBA4',
    name: 'AXI4Stream',
    version: 'r0p0_1'
  }

  /**
   * Create a new AXI4Stream Interface bundle with either master or slave port interface
   * or just a bundle of interconnect wires
   * @param params param value set
   * @param role sets the role of this instance to choose master or slave port interface
   * or just a bundle of interconnect wires
   */
  constructor (params: AXI4Stream_Parameters = {}, role: AXI4Stream_Role = undefined) {
    // Each default is given once, here. The name, the signals and the modports all use these values
    const DATA_WIDTH = params.DATA_WIDTH || 32
    const ID_WIDTH = params.ID_WIDTH || 4
    const USER_WIDTH = params.USER_WIDTH || 0
    const TDEST_WIDTH = params.TDEST_WIDTH || 4
    super(
      'AXI4Stream',
      { DATA_WIDTH, ID_WIDTH, USER_WIDTH, TDEST_WIDTH },
      role
    )
    this.signals = {
      ACLK: { width: 1, isClock: 'posedge' },
      ACLKEN: { width: 1 },
      ARESETn: { width: 1, isReset: 'lowasync' },
      TVALID: { width: 1 },
      TREADY: { width: 1 },
      TDATA: { width: DATA_WIDTH },
      TSTRB: { width: DATA_WIDTH >> 3 },
      TKEEP: { width: DATA_WIDTH >> 3 },
      TLAST: { width: 1 },
      TID: { width: ID_WIDTH },
      TDEST: { width: TDEST_WIDTH },
      TWAKEUP: { width: 1 }
    }
    if (USER_WIDTH > 0) {
      this.signals.TUSER = { width: USER_WIDTH }
    }
    this.modports = {
      outward: {
        ACLK: 'input',
        ACLKEN: 'input',
        ARESETn: 'input',
        TVALID: 'output',
        TREADY: 'input',
        TDATA: 'output',
        TSTRB: 'output',
        TKEEP: 'output',
        TLAST: 'output',
        TID: 'output',
        TDEST: 'output',
        TWAKEUP: 'output'
      },
      inward: {
        ACLK: 'input',
        ACLKEN: 'input',
        ARESETn: 'input',
        TVALID: 'input',
        TREADY: 'output',
        TDATA: 'input',
        TSTRB: 'input',
        TKEEP: 'input',
        TLAST: 'input',
        TID: 'input',
        TDEST: 'input',
        TWAKEUP: 'input'
      }
    }
    if (USER_WIDTH > 0) {
      this.modports.outward = {
        ...this.modports.outward,
        TUSER: 'output'
      }
      this.modports.inward = {
        ...this.modports.inward,
        TUSER: 'input'
      }
    }
  }
}
