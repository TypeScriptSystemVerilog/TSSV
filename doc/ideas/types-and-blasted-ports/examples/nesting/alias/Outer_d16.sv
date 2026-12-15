// Variant: Outer aliases Inner's types with typedefs first, then uses its own names.
package Outer_d16;
  typedef Inner_d16::frame_t frame_t;
  typedef Inner_d16::head_t head_t;
  typedef Inner_d16::beat_t beat_t;
  typedef struct packed { frame_t frame; logic [1:0] tag; } tagged_t;
  typedef union  packed { head_t head; beat_t beat; } word2_t;
endpackage
