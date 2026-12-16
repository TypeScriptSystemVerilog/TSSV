// import library
import { Module, type NamedParameters, type IntRange } from 'tssv/lib/core/TSSV'

export interface seq_Parameters extends NamedParameters {
  data_Width?: IntRange<1, 32>
}

export class addAlways extends Module {
  // A test module, named by its caller
  static takesName = true
  declare params: seq_Parameters
  constructor (params: seq_Parameters) {
    super({
      // define the default parameter values
      name: params.name,
      data_Width: params.data_Width || 8
    })
    // define IO signals
    this.IOs = {
      clk: { direction: 'input', type: 'wire', isClock: 'posedge' },
      rst_b: { direction: 'input', type: 'wire', isReset: 'lowasync' },
      data_in: { direction: 'input', type: 'wire', width: this.params.data_Width },
      data_out: { direction: 'output', type: 'wire', width: this.params.data_Width },
      data_out2: { direction: 'output', type: 'wire', width: this.params.data_Width },
      a: { direction: 'input', type: 'wire' },
      b: { direction: 'input', type: 'wire' },
      c: { direction: 'output', type: 'logic' },
      c2: { direction: 'output', type: 'logic' }
    }

    // Each pair of variants drives its own output: one output with two drivers is MULTIDRIVEN

    // always_ff test
    // exclude sensitivityList
    const seq_body1: string =
        `
        begin
          ${'data_out'} <= ${'data_in'};  
        end \n
        `
    this.addSequentialAlways({ clk: 'clk', reset: 'rst_b', outputs: ['data_out'] }, seq_body1)

    // include correct sensitivityList
    const seq_body2: string =
        `
        always_ff @( posedge clk or negedge rst_b )
            begin
              ${'data_out2'} <= ${'data_in'};  
            end
        `
    this.addSequentialAlways({ clk: 'clk', reset: 'rst_b', outputs: ['data_out2'] }, seq_body2)
    // the bodies test the headers addSequentialAlways writes, so they have no reset branch
    this.addResetWaiver('data_out', 'a test of addSequentialAlways headers, with no reset branch')
    this.addResetWaiver('data_out2', 'a test of addSequentialAlways headers, with no reset branch')

    // always_comb test

    // exclude sensitivityList
    const comb_body1: string =
`            begin
              c = a & b;  
            end
        `
    this.addCombAlways({ inputs: ['a', 'b'], outputs: ['c'] }, comb_body1)

    // include correct sensitivityList
    const comb_body2: string =
        `
        always @( a or b )
            begin
              c2 = a & b;  
            end
        `
    this.addCombAlways({ inputs: ['a', 'b'], outputs: ['c2'] }, comb_body2)
  }
}
