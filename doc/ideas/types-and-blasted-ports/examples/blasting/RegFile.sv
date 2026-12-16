// Feature 2 only: a register file with a Memory port named `regs`, role inward, and the setting
// noInterfacePorts. In TypeScript it declares the port as it does today:
//   this.addInterface('regs', new Memory({ DATA_WIDTH: 32, ADDR_WIDTH: 16 }, 'inward'))
// Without the setting TSSV would write the port as `memory_bidi_32_16.inward regs`. With it, TSSV
// writes one plain port per member, named regs_<member>, in the member's direction in `inward`.
module RegFile (
  input  logic        clk,
  input  logic [15:0] regs_ADDR,
  input  logic [31:0] regs_DATA_WR,
  output logic [31:0] regs_DATA_RD,
  input  logic        regs_WE,
  input  logic        regs_RE,
  output logic        regs_READY,
  input  logic [3:0]  regs_WSTRB
);
  // Written by TSSV: a local instance of the interface named `regs`, and one assign per member,
  // in its direction in the port's modport.
  memory_bidi_32_16 regs ();
  assign regs.ADDR     = regs_ADDR;
  assign regs.DATA_WR  = regs_DATA_WR;
  assign regs_DATA_RD  = regs.DATA_RD;
  assign regs.WE       = regs_WE;
  assign regs.RE       = regs_RE;
  assign regs_READY    = regs.READY;
  assign regs.WSTRB    = regs_WSTRB;

  // The module's own text, exactly as it is without the setting: it names regs.<member>.
  logic [31:0] word [0:3];
  logic        unused_addr;
  assign unused_addr = ^{regs.ADDR[15:4], regs.ADDR[1:0]};
  always_ff @(posedge clk) begin : word_write
    if (regs.WE) begin
      for (int b = 0; b < 4; b++) begin
        if (regs.WSTRB[b]) word[regs.ADDR[3:2]][8*b +: 8] <= regs.DATA_WR[8*b +: 8];
      end
    end
  end
  assign regs.DATA_RD = word[regs.ADDR[3:2]];
  assign regs.READY   = regs.RE || regs.WE;
endmodule
