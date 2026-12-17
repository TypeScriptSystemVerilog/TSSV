`ifdef USE_INCLUDES
`include "Consts_d8.sv"
`endif
// A module whose own text names the package's constants. TSSV sizes the ports with numbers, as
// today; the text uses the constants by name, in a localparam, an expression and a comparison.
module ConstsUse (
  input  logic [7:0]       d,
  input  Consts_d8::mode_e mode,
  output logic [7:0]       q,
  output logic             hit,
  output logic [63:0]      s
);
  localparam int unsigned W = 32'(Consts_d8::dataWidth);
  logic [W-1:0] masked;
  assign masked = Consts_d8::bypass ? d : '0;
  assign q   = masked;
  assign hit = (mode == Consts_d8::WRITE) && (Consts_d8::depth > 2);
  assign s   = Consts_d8::seed;
endmodule
