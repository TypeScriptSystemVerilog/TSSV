// An array constant, indexed.
module ConstsArrUse (output logic [4:0] y);
  assign y = 5'(ConstsArr::depths[1]);
endmodule
