// Declares module adder, which adder_a.sv declares differently (test_nameCheck.ts)
module adder #(parameter W = 8) (
  input  logic [W-1:0] a,
  output logic [W-1:0] y
);
  assign y = a + 2'd2;
endmodule
