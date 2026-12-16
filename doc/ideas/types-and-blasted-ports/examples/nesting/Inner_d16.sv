`ifndef DEF__Inner_d16__
`define DEF__Inner_d16__
// Type nesting inside one package: an enum in a struct, a struct in a struct, two structs in a
// union, and the union in a struct.
package Inner_d16;
  typedef enum logic [1:0] { RD = 2'd0, WR = 2'd1 } kind_e;
  typedef struct packed { logic [3:0] x; logic [3:0] y; } coord_t;
  typedef struct packed { kind_e kind; coord_t dest; logic [5:0] len; } head_t;   // 16 bits
  typedef struct packed { logic [15:0] data; } beat_t;                             // 16 bits
  typedef union  packed { head_t head; beat_t beat; } word_t;                      // 16 bits
  typedef struct packed { logic valid; word_t word; } frame_t;                      // 17 bits
endpackage
`endif // DEF__Inner_d16__
