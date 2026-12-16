// 2. The type named with ::, as a package's would be
module T2 (input Bus_if::word_t f, output logic [7:0] q);
  assign q = f.data;
endmodule
