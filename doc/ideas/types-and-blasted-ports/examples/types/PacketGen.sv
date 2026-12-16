// Feature 1 only: a module with an ordinary interface port, whose typed member it drives. It
// builds the word in a local variable and assigns the member whole. (Yosys's own reader infers a
// latch when an always_comb writes a union's fields inside an interface member; a local variable
// is fine in every tool.)
module PacketGen (
  input  logic          clk,
  input  logic          rst_n,
  PacketBus_d8_intf.source   out
);
  logic [7:0]       n;
  PacketBus_d8::word_t word;
  always_ff @(posedge clk or negedge rst_n) begin : n_reg
    if (!rst_n) n <= '0;
    else        n <= n + 8'd1;
  end
  always_comb begin : pick
    word = '0;                           // a default first (COMB-1)
    if (n[1:0] == 2'd0) begin
      word.head.kind = PacketBus_d8::WRITE;
      word.head.dest = n[5:2];
      word.head.len  = 6'd3;
    end else begin
      word.beat.data = n;
    end
  end
  assign out.word    = word;
  assign out.is_head = (n[1:0] == 2'd0);
  assign out.valid   = 1'b1;
endmodule
