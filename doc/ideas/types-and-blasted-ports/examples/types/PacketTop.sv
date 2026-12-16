// Feature 1 only: a local bundle of PacketBus_d8_intf, connected as today, and its typed member bound to a
// plain port of the same type: .word(bus.word).
module PacketTop (
  input  logic             clk,
  input  logic             rst_n,
  output PacketBus_d8::kind_e kind_q,
  output logic [3:0]       dest_q,
  output logic [7:0]       data_q
);
  PacketBus_d8_intf bus ();
  PacketGen u_gen (
    .clk   (clk),
    .rst_n (rst_n),
    .out   (bus)
  );
  PacketParse u_parse (
    .clk     (clk),
    .rst_n   (rst_n),
    .valid   (bus.valid),
    .is_head (bus.is_head),
    .word    (bus.word),
    .kind_q  (kind_q),
    .dest_q  (dest_q),
    .data_q  (data_q)
  );
endmodule
