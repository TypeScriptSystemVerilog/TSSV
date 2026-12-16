module tb_types;
  logic clk, rst_n;
  PacketBus_d8::kind_e kind_q;
  logic [3:0] dest_q;
  logic [7:0] data_q;
  PacketTop dut (.clk(clk), .rst_n(rst_n), .kind_q(kind_q), .dest_q(dest_q), .data_q(data_q));
  always #5 clk = ~clk;
  initial begin
    clk = 1'b0;
    rst_n = 1'b0;
    #12 rst_n = 1'b1;
    repeat (8) @(posedge clk);
    #1 $display("kind=%s dest=%0d data=%0d", kind_q.name(), dest_q, data_q);
    if (kind_q == PacketBus_d8::WRITE && dest_q == 4'd1 && data_q == 8'd7) $display("PASS"); else $display("FAIL");
    $finish;
  end
endmodule
