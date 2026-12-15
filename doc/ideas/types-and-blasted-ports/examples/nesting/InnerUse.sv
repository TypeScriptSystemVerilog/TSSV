`ifdef USE_INCLUDES
`include "Inner_d16.sv"
`endif
// A module that uses only Inner's types, reading four levels down.
module InnerUse (
  input  Inner_d16::frame_t f,
  output logic [3:0]       dx,
  output Inner_d16::kind_e k
);
  assign dx = f.word.head.dest.x;
  assign k  = f.word.head.kind;
endmodule
