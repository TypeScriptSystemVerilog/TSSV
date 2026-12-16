// A string constant in a generate if.
module ConstsStrUse (input logic a, output logic y);
  if (ConstsStr::mode == "fast") begin : g_fast
    assign y = a;
  end else begin : g_other
    assign y = 1'b0;
  end
endmodule
