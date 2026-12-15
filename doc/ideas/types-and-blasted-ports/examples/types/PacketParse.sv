// Feature 1 only: plain ports with the types of the TSSV interface PacketBus, used without an
// instance of it, and an enum register whose reset is a member's name.
module PacketParse (
  input  logic             clk,
  input  logic             rst_n,
  input  logic             valid,
  input  logic             is_head,
  input  PacketBus_d8::word_t word,
  output PacketBus_d8::kind_e kind_q,
  output logic [3:0]       dest_q,
  output logic [7:0]       data_q
);
  logic unused_len_pad;
  assign unused_len_pad = ^{word.head.len, word.beat.pad};

  always_ff @(posedge clk or negedge rst_n) begin : head_reg
    if (!rst_n) begin
      kind_q <= PacketBus_d8::READ;               // an enum's reset is a member's name
      dest_q <= '0;
    end else if (valid && is_head) begin
      kind_q <= word.head.kind;
      dest_q <= word.head.dest;
    end
  end
  always_ff @(posedge clk or negedge rst_n) begin : data_reg
    if (!rst_n)                 data_q <= '0;
    else if (valid && !is_head) data_q <= word.beat.data;
  end
endmodule
