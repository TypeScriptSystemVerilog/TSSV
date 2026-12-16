// 4. The type reached through an interface port in the port list of a plain port
module T4 (Bus_if.sink i, output i.word_t o);
  assign i.ready = 1'b1;
  assign o = i.word;
endmodule
