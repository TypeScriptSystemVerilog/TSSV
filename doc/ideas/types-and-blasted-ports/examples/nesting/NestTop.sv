`ifdef USE_INCLUDES
`include "Outer_d16.sv"
`include "Inner_d16.sv"
`endif
// A module that uses Outer's types, whose fields have Inner's types, and Inner's enum.
module NestTop (
  input  logic             clk,
  input  logic             rst_n,
  input  Outer_d16::tagged_t in,
  input  Outer_d16::word2_t w,
  output Inner_d16::kind_e kind_q,
  output logic [3:0]       dx,
  output logic [15:0]      d
);
  always_ff @(posedge clk or negedge rst_n) begin : kind_reg
    if (!rst_n)             kind_q <= Inner_d16::RD;
    else if (in.frame.valid) kind_q <= in.frame.word.head.kind;
  end
  assign dx = in.frame.word.head.dest.x;   // struct > struct > union > struct > struct
  assign d  = w.beat.data;
endmodule
