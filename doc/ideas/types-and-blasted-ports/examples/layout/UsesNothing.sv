`ifdef USE_INCLUDES
`include "Empty_d8.sv"
`endif
module UsesNothing (input logic a, output logic y);
  assign y = a;
endmodule
