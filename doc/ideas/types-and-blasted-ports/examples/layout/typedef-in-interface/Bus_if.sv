// A typedef inside an interface, used for the interface's own signals.
interface Bus_if;
  typedef struct packed { logic [7:0] data; logic valid; } word_t;
  word_t word;
  logic  ready;
  modport source (output word, input ready);
  modport sink   (input word, output ready);
endinterface
