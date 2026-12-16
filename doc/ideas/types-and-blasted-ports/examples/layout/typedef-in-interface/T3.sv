// 3. The type reached through an interface port inside the module body (IEEE 1800 25.10)
module T3 (Bus_if.sink i, output logic [7:0] q);
  typedef i.word_t word_t;
  word_t f;
  assign f = i.word;
  assign i.ready = 1'b1;
  assign q = f.valid ? f.data : 8'd0;
endmodule
module T3top (input logic [7:0] d, output logic [7:0] q, output logic r);
  Bus_if bus ();
  assign bus.word.data = d;
  assign bus.word.valid = 1'b1;
  T3 u (.i(bus), .q(q));
  assign r = bus.ready;
endmodule
