import { type TSSVParameters, type IntRange, Interface, type Signal, type Signals } from 'tssv/lib/core/TSSV'

/**
 * Interface defining the parameters of the AHB TSSV Interface bundle
 */
export interface AHB_Parameters extends TSSVParameters {

  DATA_WIDTH?: 32 | 64 | 128 | 256 | 512 | 1024

  HPROT_WIDTH?: IntRange<4, 6>

  HRESP_WIDTH?: 1 | 2

  USER_WIDTH?: IntRange<0, 64>

  MASTERS?: number
}

export interface AHB_Signals extends Signals {
  HCLK: { width: 1, isClock: 'posedge' }
  HCLKEN: { width: 1 }
  HRESETn: { width: 1, isReset: 'lowasync' }
  HADDR: { width: 32 }
  HBURST: { width: 3 }
  HMASTLOCK: { width: 1 }
  HPROT: Signal
  HSIZE: { width: 3 }
  HTRANS: { width: 2 }
  HWDATA: Signal
  HWRITE: { width: 1 }
  HRDATA: Signal
  HREADYOUT: { width: 1 }
  HRESP: Signal
  HSELx: { width: 1 }
  HREADY: { width: 1 }
  HBUSREQ: { width: 1 }
  HLOCK: { width: 1 }
  HGRANT: { width: 1 }
  HMASTER: Signal
  HSPLIT: Signal
  HBSTRB: Signal
}

/**
 * Defines the role of the Interface instance
 * master is used in module port interfaces that are transaction initiators
 * slave is used in module port interfaces that are transaction responders
 * leave role undefined to create just a bundle of interconnect wires
 */
export type AHB_Role = 'outward' | 'inward' | undefined

/**
 * TSSV Interface bundle for the AHB protocol
 */
export class AHB extends Interface {
  declare params: AHB_Parameters
  declare signals: AHB_Signals
  /**
   * VLNV Metadata
   */
  static readonly VLNV = {
    vendor: 'amba.com',
    library: 'AMBA2',
    name: 'AHB',
    version: 'r3p0_1'
  }

  /**
   * Create a new AHB Interface bundle with either master or slave port interface
   * or just a bundle of interconnect wires
   * @param params param value set
   * @param role sets the role of this instance to choose master or slave port interface
   * or just a bundle of interconnect wires
   */
  constructor (params: AHB_Parameters = {}, role: AHB_Role = undefined) {
    // Each default is given once, here. The name, the signals and the modports all use these values
    const DATA_WIDTH = params.DATA_WIDTH || 32
    const HPROT_WIDTH = params.HPROT_WIDTH || 4
    const HRESP_WIDTH = params.HRESP_WIDTH || 1
    const USER_WIDTH = params.USER_WIDTH || 0
    const MASTERS = params.MASTERS || 0
    super(
      'AHB',
      { DATA_WIDTH, HPROT_WIDTH, HRESP_WIDTH, USER_WIDTH, MASTERS },
      role
    )
    this.signals = {
      HCLK: { width: 1, isClock: 'posedge' },
      HCLKEN: { width: 1 },
      HRESETn: { width: 1, isReset: 'lowasync' },
      HADDR: { width: 32 },
      HBURST: { width: 3 },
      HMASTLOCK: { width: 1 },
      HPROT: { width: HPROT_WIDTH },
      HSIZE: { width: 3 },
      HTRANS: { width: 2 },
      HWDATA: { width: DATA_WIDTH },
      HWRITE: { width: 1 },
      HRDATA: { width: DATA_WIDTH },
      HREADYOUT: { width: 1 },
      HRESP: { width: HRESP_WIDTH },
      HSELx: { width: 1 },
      HREADY: { width: 1 },
      HBUSREQ: { width: 1 },
      HLOCK: { width: 1 },
      HGRANT: { width: 1 },
      HMASTER: { width: MASTERS ? Math.ceil(Math.log2(MASTERS)) : 0 },
      HSPLIT: { width: MASTERS || 1 },
      HBSTRB: { width: DATA_WIDTH >> 3 }
    }
    if (USER_WIDTH > 0) {
      this.signals.HRUSER = { width: USER_WIDTH }
      this.signals.HWUSER = { width: USER_WIDTH }
      this.signals.HAUSER = { width: USER_WIDTH }
    }
    this.modports = {
      outward: {
        HCLK: 'input',
        HCLKEN: 'input',
        HRESETn: 'input',
        HADDR: 'output',
        HBURST: 'output',
        HMASTLOCK: 'output',
        HPROT: 'output',
        HSIZE: 'output',
        HTRANS: 'output',
        HWDATA: 'output',
        HWRITE: 'output',
        HRDATA: 'input',
        HRESP: 'input',
        HREADY: 'input',
        HBUSREQ: 'output',
        HLOCK: 'output',
        HGRANT: 'input',
        HMASTER: 'input',
        HBSTRB: 'output'
      }
    }
    if (USER_WIDTH > 0) {
      this.modports.outward = {
        ...this.modports.outward,
        HRUSER: 'input',
        HWUSER: 'output',
        HAUSER: 'output'
      }
    }

    // The bus clock, clock enable and reset are inputs on both modports
    const busInputs = ['HCLK', 'HCLKEN', 'HRESETn']
    this.modports.inward = Object.fromEntries(
      Object.entries(this.modports.outward).map(([key, value]) =>
        [key, (value === 'input' && !busInputs.includes(key)) ? 'output' : 'input']))
  }
}
