// Expected to fail: SystemVerilog allows no interface (or module) inside a package.
package interface_in_package;
  typedef struct packed { logic [7:0] data; logic valid; } word_t;
  interface bus_if;                 // an interface declared inside a package
    word_t word;
    logic  ready;
  endinterface
endpackage
