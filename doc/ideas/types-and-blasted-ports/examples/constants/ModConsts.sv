// A TSSV module's own parameters as localparams, as types-and-blasted-ports-spec.md §6
// specifies: numbers and a boolean, in the waiver, at the top of the body. The string parameter
// macroConfig stays in the parameter comment only. The body names depth directly; dataWidth and
// bypass are unused, which the waiver covers.
module ModConsts (
  input  logic       clk,
  input  logic       rst_n,
  input  logic       push,
  output logic       full
);
  // ------------------------------------------------------------------
  // Parameters
  // ------------------------------------------------------------------
  // bypass = false
  // dataWidth = 32
  // depth = 16
  // macroConfig = sram_1rw
  // ------------------------------------------------------------------
  /* verilator lint_off UNUSEDPARAM */  // constants that this file's users may not all name (LINT-3)
  localparam bit          bypass = 1'b0;
  localparam int unsigned dataWidth = 32;
  localparam int unsigned depth = 16;
  /* verilator lint_on UNUSEDPARAM */

  logic [4:0] count;
  always_ff @(posedge clk or negedge rst_n) begin : count_reg
    if (!rst_n)              count <= 5'd0;
    else if (push && !full)  count <= count + 5'd1;
  end
  assign full = (count == 5'(depth));
endmodule
