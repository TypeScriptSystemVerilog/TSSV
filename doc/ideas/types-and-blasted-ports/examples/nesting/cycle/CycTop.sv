module CycTop (input CycA::ab_t i, input CycB::ba_t j, output logic [3:0] o, output logic [3:0] p);
  assign o = i.b.b;
  assign p = j.a.a;
endmodule
