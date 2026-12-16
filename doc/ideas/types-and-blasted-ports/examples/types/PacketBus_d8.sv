// Feature 1: the TSSV interface PacketBus, with dataWidth 8, as TSSV would write it. One file, as
// for an interface today, inside today's include guard. First the interface's parameter values, in
// the format of a module's Parameters block. Then the package, named with the interface's expanded
// name. It holds the interface's parameters as localparams, inside a waiver because a module may
// use none of them, and the interface's types: an enum, two structs and their union (TSSV pads
// beat_t to the width of head_t). Then, because PacketBus declares signals, its SV interface,
// named with _intf, whose `word` signal has one of those types.

`ifndef DEF__PacketBus_d8__
`define DEF__PacketBus_d8__
// ------------------------------------------------------------------
// Parameters
// ------------------------------------------------------------------
// dataWidth = 8
// ------------------------------------------------------------------
package PacketBus_d8;
  /* verilator lint_off UNUSEDPARAM */  // constants that this file's users may not all name (LINT-3)
  localparam int unsigned dataWidth = 8;
  /* verilator lint_on UNUSEDPARAM */

  typedef enum logic [1:0] {
    READ  = 2'd0,
    WRITE = 2'd1,
    DATA  = 2'd2
  } kind_e;

  typedef struct packed {
    kind_e      kind;
    logic [3:0] dest;
    logic [5:0] len;
  } head_t;              // 12 bits

  typedef struct packed {
    logic [3:0] pad;     // padding written by TSSV
    logic [7:0] data;
  } beat_t;              // 12 bits

  typedef union packed {
    head_t head;
    beat_t beat;
  } word_t;              // 12 bits
endpackage

/* verilator lint_off DECLFILENAME */  // the file is named after the package (LINT-3)
interface PacketBus_d8_intf;
  PacketBus_d8::word_t word;
  logic                is_head;
  logic                valid;
  modport source (output word, is_head, valid);
  modport sink   (input word, is_head, valid);
endinterface
/* verilator lint_on DECLFILENAME */
`endif // DEF__PacketBus_d8__
