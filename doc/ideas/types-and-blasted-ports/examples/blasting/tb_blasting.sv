module tb_blasting;
  logic clk, rst_n;
  logic [31:0] rdata;
  MemTop dut (.clk(clk), .rst_n(rst_n), .rdata(rdata));
  always #5 clk = ~clk;
  initial begin
    clk = 1'b0;
    rst_n = 1'b0;
    #12 rst_n = 1'b1;
    repeat (5) @(posedge clk);
    #1 $display("rdata=%h dut.u_regs.regs.READY=%0d", rdata, dut.u_regs.regs.READY);
    if (rdata == 32'hA5A5_0001) $display("PASS"); else $display("FAIL");
    $finish;
  end
endmodule
