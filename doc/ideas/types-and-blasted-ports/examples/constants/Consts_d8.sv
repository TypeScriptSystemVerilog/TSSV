`ifndef DEF__Consts_d8__
`define DEF__Consts_d8__
// An interface's parameters as localparams in its package, one per parameter, with the values TSSV
// computed: two numbers, a boolean and a bigint wider than 32 bits. They sit inside a waiver,
// because a module may use none of them. Beside them is an enum type, the better form for a
// choice among a few names.
package Consts_d8;
  /* verilator lint_off UNUSEDPARAM */  // constants that this file's users may not all name (LINT-3)
  localparam int unsigned     dataWidth = 8;
  localparam int unsigned     depth = 16;
  localparam bit              bypass = 1'b1;
  localparam longint unsigned seed = 64'h123456789abcdef;
  /* verilator lint_on UNUSEDPARAM */
  typedef enum logic [1:0] { IDLE = 2'd0, READ = 2'd1, WRITE = 2'd2 } mode_e;
endpackage
`endif // DEF__Consts_d8__
