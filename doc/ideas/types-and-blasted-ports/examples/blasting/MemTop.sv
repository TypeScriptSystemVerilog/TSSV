// Feature 2 only: a parent with a Memory bundle `bus`, as today. The master's binding is written
// as today, .mem(bus). The register file has the setting, so TSSV writes its binding .regs(bus)
// as one connection per member, to the members of `bus`.
module MemTop (
  input  logic        clk,
  input  logic        rst_n,
  output logic [31:0] rdata
);
  memory_bidi_32_16 bus ();
  MemMaster u_master (
    .clk   (clk),
    .rst_n (rst_n),
    .mem   (bus),
    .rdata (rdata)
  );
  RegFile u_regs (                 // without the setting: .regs(bus)
    .clk          (clk),
    .regs_ADDR    (bus.ADDR),
    .regs_DATA_WR (bus.DATA_WR),
    .regs_DATA_RD (bus.DATA_RD),
    .regs_WE      (bus.WE),
    .regs_RE      (bus.RE),
    .regs_READY   (bus.READY),
    .regs_WSTRB   (bus.WSTRB)
  );
endmodule
