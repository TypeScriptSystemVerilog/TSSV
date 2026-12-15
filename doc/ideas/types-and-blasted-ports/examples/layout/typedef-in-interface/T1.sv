// 1. The interface alone, its typed signal used through an instance: bus.word.data
module T1 (input logic [7:0] d, output logic [7:0] q, output logic r);
  Bus_if bus ();
  assign bus.word.data  = d;
  assign bus.word.valid = 1'b1;
  assign bus.ready      = 1'b1;
  assign q = bus.word.valid ? bus.word.data : 8'd0;
  assign r = bus.ready;
endmodule
