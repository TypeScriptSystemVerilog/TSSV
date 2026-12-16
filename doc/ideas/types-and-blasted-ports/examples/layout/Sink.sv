`ifdef USE_INCLUDES
`include "Stream_d8.sv"
`endif
module Sink (
  input  Stream_d8::beat_t  in_beat,
  output Stream_d8::ready_t in_ready,
  output logic [7:0]                        last
);
  assign in_ready = 1'b1;
  assign last = (in_beat.valid && in_beat.head && in_beat.tail) ? in_beat.data : 8'd0;
endmodule
