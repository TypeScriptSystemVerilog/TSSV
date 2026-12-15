`ifndef DEF__Outer_d16__
`define DEF__Outer_d16__
`ifdef USE_INCLUDES
`include "Inner_d16.sv"
`endif
// Type nesting across packages, as TSSV would write it: each field names the other package's
// type in full.
package Outer_d16;
  typedef struct packed { Inner_d16::frame_t frame; logic [1:0] tag; } tagged_t;            // a struct of Inner's struct
  typedef union  packed { Inner_d16::head_t head; Inner_d16::beat_t beat; } word2_t;    // a union of Inner's structs
endpackage
`endif // DEF__Outer_d16__
