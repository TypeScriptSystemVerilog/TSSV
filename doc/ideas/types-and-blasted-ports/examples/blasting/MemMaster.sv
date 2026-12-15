// Feature 2 only: an ordinary module with a Memory port `mem`, role outward, written as today. It
// writes one word, then reads it back.
module MemMaster (
  input  logic              clk,
  input  logic              rst_n,
  memory_bidi_32_16.outward mem,
  output logic [31:0]       rdata
);
  logic [1:0] step;
  always_ff @(posedge clk or negedge rst_n) begin : step_reg
    if (!rst_n)              step <= '0;
    else if (step != 2'd2)   step <= step + 2'd1;
  end
  assign mem.ADDR    = 16'h0004;
  assign mem.DATA_WR = 32'hA5A5_0001;
  assign mem.WSTRB   = 4'hF;
  assign mem.WE      = (step == 2'd0);
  assign mem.RE      = (step == 2'd1);
  always_ff @(posedge clk or negedge rst_n) begin : rdata_reg
    if (!rst_n)                    rdata <= '0;
    else if (mem.RE && mem.READY)  rdata <= mem.DATA_RD;
  end
endmodule
