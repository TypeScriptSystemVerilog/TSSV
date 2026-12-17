import { Module, type TSSVParameters, type NamedParameters, type IntRange, type ExprParams, Expr } from 'tssv/lib/core/TSSV'
import { mkdirSync } from 'fs'

const OUT = 'sv-examples/Core/test1'

export interface Adder_Parameters extends TSSVParameters {
  aWidth?: IntRange<1, 32>
  bWidth?: IntRange<1, 32>
}
export class Adder extends Module {
  declare params: Adder_Parameters
  constructor (params: Adder_Parameters) {
    super({
      // define the default parameter values
      aWidth: params.aWidth || 8,
      bWidth: params.bWidth || 8
    })

    // define IO signals
    this.IOs = {
      a: { direction: 'input', width: this.params.aWidth, isSigned: true },
      b: { direction: 'input', width: this.params.bWidth, isSigned: true },
      sum: { direction: 'output', width: Math.max((this.params.aWidth || 1), (this.params.bWidth || 1)) + 1, isSigned: true }
    }
    this.addAdder({ a: 'a', b: 'b', result: 'sum' })
  }
}

export interface Adder3_Parameters extends TSSVParameters {
  aWidth?: IntRange<1, 32>
  bWidth?: IntRange<1, 32>
  cWidth?: IntRange<1, 32>
}
export class Adder3 extends Module {
  declare params: Adder3_Parameters
  constructor (params: Adder_Parameters) {
    super({
      // define the default parameter values
      aWidth: params.aWidth || 8,
      bWidth: params.bWidth || 8,
      cWidth: params.bWidth || 8
    })

    // define IO signals
    const sumWidth = Math.max((this.params.aWidth || 1), (this.params.bWidth || 1, (this.params.cWidth || 1))) + 2
    this.IOs = {
      a: { direction: 'input', width: this.params.aWidth, isSigned: true },
      b: { direction: 'input', width: this.params.bWidth, isSigned: true },
      c: { direction: 'input', width: this.params.bWidth, isSigned: true },
      clk: { direction: 'input', isClock: 'posedge' },
      rst_b: { direction: 'input', isReset: 'lowasync' },
      sum: { direction: 'output', width: sumWidth, isSigned: true },
      sum_d3: { direction: 'output', width: sumWidth, isSigned: true },
      sum_d4: { direction: 'output', width: sumWidth, isSigned: true },
      sum_d5: { direction: 'output', width: sumWidth, isSigned: true }
    }

    const psumWidth = Math.max((this.params.aWidth || 1), (this.params.bWidth || 1)) + 1 as IntRange<1, 32>
    const psum = this.addSignal('psum', { width: psumWidth, isSigned: true })
    this.addSubmodule('add1', new Adder({ aWidth: this.params.aWidth, bWidth: this.params.bWidth }), { sum: psum })

    this.addSignal('sum_d', { width: sumWidth, isSigned: true })
    this.addSubmodule('add2', new Adder({ aWidth: this.params.cWidth, bWidth: psumWidth }), { a: 'c', b: 'psum', sum: 'sum_d' })

    this.addSystemVerilogSubmodule(
      'add3',
      '$TSSV_ROOT/ts/test/testImport.sv',
      { aWidth: 8, bWidth: 9, sumWidth: 10 },
      { a: 'c', b: 'psum', sum: 'sum_d3' },
      true,
      { moduleName: 'testImport' }
    )

    this.addSubmodule(
      'add4',
      new Adder({ aWidth: this.params.cWidth, bWidth: psumWidth }),
      { a: this.addConstSignal('testSignExtend', -5n, true, 5), b: 'psum', sum: 'sum_d4' },
      true,
      true,
      true
    )

    this.addSubmodule('add5', new Adder({ aWidth: this.params.cWidth, bWidth: psumWidth }), { a: -32n, b: 'psum', sum: 'sum_d5' })

    this.addSequentialAlways({
      clk: 'clk',
      reset: 'rst_b',
      outputs: ['sum']
    },
`
    always_ff @(posedge clk or negedge rst_b)
      if(!rst_b)
        sum <= '0;
      else
        sum <= sum_d;
`
    )
  }
}

export interface testMem_Parameters extends NamedParameters {
  dataWidth: IntRange<1, 32>
  depth: bigint
}

export class testMem extends Module {
  // A test module, named by its caller
  static takesName = true
  declare params: testMem_Parameters
  constructor (params: testMem_Parameters) {
    super(params)
    this.IOs = {
      data_in: { direction: 'input', width: this.params.dataWidth },
      addr: { direction: 'input', width: this.bitWidth(this.params.depth - 1n) },
      we: { direction: 'input' },
      re: { direction: 'input' },
      clk: { direction: 'input', isClock: 'posedge' },
      data_out: { direction: 'output', width: this.params.dataWidth }
    }

    this.addSignal('mem', { width: this.params.dataWidth, isArray: this.params.depth })

    this.addSequentialAlways({ clk: 'clk', outputs: ['mem', 'data_out'] },
`
  always_ff @(posedge clk)
    begin
      if(we)
        mem[addr] <= data_in;
      if(re)
        data_out <= mem[addr];
    end          
`
    )
    this.addResetWaiver('mem', 'memory')
    this.addResetWaiver('data_out', 'memory read data')
  }
}

export interface testAddrDecode_Parameters extends NamedParameters {
  numBlocks: IntRange<1, 32>
  blockSize: bigint
  addrWidth: IntRange<1, 64>
  baseAddr: bigint
}

export class testAddrDecode extends Module {
  // A test module, named by its caller
  static takesName = true
  declare params: testAddrDecode_Parameters
  constructor (params: testAddrDecode_Parameters) {
    super(params)
    this.IOs = {
      addr: { direction: 'input', width: this.params.addrWidth },
      we: { direction: 'input' },
      re: { direction: 'input' }
    }
    const zerosWidth = this.bitWidth(this.params.blockSize - 1n) + 2
    const w = this.params.addrWidth
    const mask = `${w}'h${(((1n << BigInt(w)) - 1n) >> BigInt(zerosWidth) << BigInt(zerosWidth)).toString(16)}`
    const decodeFuncRe = (p: ExprParams): string => {
      return `((addr & ${mask}) == ${w}'h${p.match.toString(16)}) && re`
    }
    const decodeFuncWe = (p: ExprParams): string => {
      return `((addr & ${mask}) == ${w}'h${p.match.toString(16)}) && we`
    }
    const indexes = [...Array(this.params.numBlocks).keys()]
    indexes.forEach(element => {
      this.IOs[`blk_${element}_re`] = { direction: 'output' }
      this.IOs[`blk_${element}_we`] = { direction: 'output' }
      this.addAssign(
        {
          in: new Expr(decodeFuncRe, { match: this.params.baseAddr + BigInt(element * 4) * this.params.blockSize }),
          out: `blk_${element}_re`
        })
      this.addAssign(
        {
          in: new Expr(decodeFuncWe, { match: this.params.baseAddr + BigInt(element * 4) * this.params.blockSize }),
          out: `blk_${element}_we`
        })
    })
  }
}

const test1 = new Adder3({ aWidth: 8, bWidth: 8, cWidth: 8 })
mkdirSync(OUT, { recursive: true })
try {
  // one module per file, each including the files it needs under USE_INCLUDES
  test1.writeSystemVerilogFiles(OUT)
} catch (err) {
  console.error(err)
}

const testMem1 = new testMem({ name: 'testMem1', dataWidth: 8, depth: 32n })
try {
  testMem1.writeSystemVerilogFiles(OUT)
} catch (err) {
  console.error(err)
}

const testAddrDecode1 = new testAddrDecode({ name: 'testAddrDecode1', numBlocks: 5, blockSize: 16n, addrWidth: 32, baseAddr: BigInt('0xabcdef00') })
try {
  testAddrDecode1.writeSystemVerilogFiles(OUT)
} catch (err) {
  console.error(err)
}
