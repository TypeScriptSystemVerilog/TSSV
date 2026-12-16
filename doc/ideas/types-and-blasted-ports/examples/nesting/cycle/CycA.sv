// Two packages whose types use each other's: TSSV refuses this.
package CycA;
  typedef struct packed { logic [3:0] a; } a_t;
  typedef struct packed { CycB::b_t b; logic x; } ab_t;
endpackage
