`ifndef DEF__Stream_d8__
`define DEF__Stream_d8__
// One file per TSSV interface: its package, only if it has constants or types, named as the TSSV
// interface; then its SV interface, only if it declares signals, named with _intf.
package Stream_d8;
  typedef struct packed { logic [7:0] data; logic head; logic tail; logic valid; } beat_t;
  typedef logic ready_t;
endpackage

/* verilator lint_off DECLFILENAME */  // the file is named after the package (LINT-3)
interface Stream_d8_intf;
  Stream_d8::beat_t  beat;
  Stream_d8::ready_t ready;
  modport source (output beat, input ready);
  modport sink   (input beat, output ready);
endinterface
/* verilator lint_on DECLFILENAME */
`endif // DEF__Stream_d8__
