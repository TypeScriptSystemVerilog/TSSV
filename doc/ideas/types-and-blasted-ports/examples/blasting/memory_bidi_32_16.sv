// TSSV's Memory interface with DATA_WIDTH 32 and ADDR_WIDTH 16, as TSSV writes it today. Every
// signal is plain logic. `outward` is a master's port, `inward` a slave's.
interface memory_bidi_32_16;
  logic [15:0] ADDR;
  logic [31:0] DATA_WR;
  logic [31:0] DATA_RD;
  logic        WE;
  logic        RE;
  logic        READY;
  logic [3:0]  WSTRB;
  modport outward (output ADDR, DATA_WR, input DATA_RD, output WE, RE, input READY, output WSTRB);
  modport inward  (input ADDR, DATA_WR, output DATA_RD, input WE, RE, output READY, input WSTRB);
endinterface
