// Variant: Outer imports Inner inside the package (never in a module header).
package Outer_d16;
  import Inner_d16::*;
  typedef struct packed { frame_t frame; logic [1:0] tag; } tagged_t;
  typedef union  packed { head_t head; beat_t beat; } word2_t;
endpackage
