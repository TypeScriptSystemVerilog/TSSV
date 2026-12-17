`ifndef DEF__Wires__
`define DEF__Wires__
// An interface with no constants and no types writes no package. Its file holds only its SV
// interface, still named with _intf.
/* verilator lint_off DECLFILENAME */  // the file has the interface's name, without _intf (LINT-3)
interface Wires_intf;
  logic [7:0] data;
  logic       valid;
  modport source (output data, valid);
  modport sink   (input data, valid);
endinterface
/* verilator lint_on DECLFILENAME */
`endif // DEF__Wires__
