`ifdef USE_INCLUDES
`include "Stream_d8.sv"
`include "Sink.sv"
`endif
module Top (input Stream_d8::beat_t d, output logic r, output logic [7:0] last);
  Stream_d8_intf bus ();                                  // the SV interface, from the same file
  assign bus.beat = d;
  assign r = bus.ready;
  Sink u_sink (.in_beat(bus.beat), .in_ready(bus.ready), .last(last));
endmodule
