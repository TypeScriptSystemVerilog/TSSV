`ifdef USE_INCLUDES
`include "Wires.sv"
`include "Nothing.sv"
`endif
module UsesWires (input logic [7:0] d, input logic v, output logic [7:0] q);
  Wires_intf bus ();                                  // the SV interface, from a file with no package
  assign bus.data  = d;
  assign bus.valid = v;
  assign q = bus.valid ? bus.data : 8'd0;
endmodule
