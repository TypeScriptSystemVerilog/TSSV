# TSSV: packages for interfaces, typed ports, and blasted interface ports

**Status:** implemented by epic #257, "Packages for interfaces, typed ports, and blasted interface
ports", through its sub-issues #258, #122, #179, #259, #260 to #267 and #290.
[`doc/framework/concepts.md`](../../framework/concepts.md) describes the code: §2 the opt-in
`name`, the name check and a module's localparams, and §4 an interface's file and package, its
constants and types, typed signals and ports, `usePackage()` and `noInterfacePorts`. This spec
describes the design as built. Where the epic differs from spike #255's proposal:

- a class opts in to `name` with `static takesName = true` and a parameters type that extends
  `NamedParameters` (#179, §3.1);
- the name check runs during elaboration, at the call that joins two definitions, and again at
  emission (§3.2);
- an interface with no constants and no types writes no package, where the proposal wrote an
  empty one (#290, §4.1);
- a number that isn't whole is written as a `real` constant, if the class asks (§4.3);
- the emission check also accepts a package whose interface the module has an instance of (§5.2);
- the details §7.5 left to the spike are settled, and the AMBA interface classes mark their
  clocks and resets (§7.5);
- Yosys's own reader also fails on two of the epic's typed designs (§9).

Spike #255 built the proposal at prototype quality on
[`spike/255-interface-packages-and-blasted-ports-prototype`](https://github.com/TypeScriptSystemVerilog/TSSV/tree/spike/255-interface-packages-and-blasted-ports-prototype),
which is not for merge, and §12 has what it found. The hand-written examples are in
[examples/](examples/), each with a `check.sh` that runs it through the tools of §9. TSSV's tests
build the same examples: `test_interfacePackages.ts`, `test_typedSignals.ts` and
`test_noInterfacePorts.ts` compare what TSSV writes with them.

## 1. Summary

TSSV gains five things. The first three build on each other; the last two stand alone:

1. **Names** (§3). An interface class can set its whole SystemVerilog name with `name`, if it opts
   in, as a module class can. TSSV checks that one name never stands for two parameter sets, for
   modules and interfaces alike. `createMissing` keeps the class of the interface it creates.
2. **An interface's file holds a package** (§4). Every TSSV interface writes one file, as before.
   The file holds an SV package, named with the interface's expanded name, with the interface's
   parameters as localparams and its types: packed structs, packed unions and enums. An interface
   with neither writes no package. Types nest, also across packages. If the interface declares
   signals, the file also holds its SV interface, now named `{NAME}_intf`, with or without a
   package.
3. **Types and constants in use** (§5). A module uses an interface's types on its signals and
   ports, and its constants and types in its own text, without an instance of the interface. An
   interface types its signals with its own types or another interface's. A module may also have
   types of its own, which only its own logic uses (§5.4).
4. **A module's parameters as localparams** (§6), under the rules of a package's constants.
5. **`noInterfacePorts`** (§7). A module with this setting has its interface ports written as one
   plain port per member, and every binding to it is written member by member. Inside, the module
   keeps a local interface instance with the port's name, so its own text doesn't change.

What changed in the SV that TSSV writes: every SV interface is renamed `{NAME}_intf`, the file of
every interface with constants or types gained a package, and every module gained its localparams.
`noInterfacePorts` and the types change nothing until a design uses them.

## 2. Terms

- **TSSV interface:** an object of a class that extends TSSV's `Interface`. It writes one file.
- **SV interface:** the `interface ... endinterface` that a TSSV interface with signals writes.
- **Package:** the `package ... endpackage` that every TSSV interface writes, with its constants
  and types.
- **`{NAME}`:** a TSSV interface's expanded name, from `interfaceName()`, such as `PacketBus_d8`.
  It names the file and the package. The SV interface is `{NAME}_intf`.
- **Constant:** a localparam that TSSV writes from a parameter's value (§4.3, §6).
- **Blasted:** written as one plain port per member of an interface port, or as one connection per
  member of a binding (§7).

## 3. Names

### 3.1 An opt-in name for interfaces

By default, `interfaceName()` joins the interface's base name and its parameter values, which gives
`PacketBus_8` for `PacketBus` with `dataWidth` 8. An interface class that opts in can set its whole
name instead, with a `name` in its parameters, as TSSV #179, "Make name an opt-in module
parameter", lets a module class do. No class takes `name` unless it opts in, and modules and
interfaces opt in the same way:

- **`static takesName = true`** tells the constructor to use a `name`. A subclass inherits it.
- **A parameters type that extends `NamedParameters`**, which declares `name?: string`, lets a
  caller pass one. `TSSVParameters` declares `name?: never`, so a class whose parameters extend
  it fails to compile when given a `name`. A class that builds its own name, as `PacketBus`
  does, needs only `takesName`.
- **A `name` given past the type**, from JavaScript or through a cast, throws if it reaches
  `super()` of a class that hasn't opted in. TSSV's interface classes don't pass a `name` on to
  `super()`, so for them such a name has no effect.

`Interface` used directly takes a `name`. `PacketBus` opts in, so that its name, `PacketBus_d8`,
shows what the 8 is (§5.2). No interface class in TSSV opts in, so no name that TSSV writes
changed.

### 3.2 One name, one parameter set

TSSV compares interfaces and types by name (§5.1), so a class that sets `name` must give a
different one to each set of parameters that changes its signals, constants or types. The check of
TSSV #122, "Different modules with the same name are emitted as one, silently", covers modules and
interfaces alike: two objects in one design may share a name only if they are the same class with
the same parameter values. Otherwise elaboration throws, and the message names both classes, both
parameter sets, and where each sits, as a path of instance names.

- **When.** Each module keeps a record of the module and interface names in its subtree.
  `addSubmodule()`, `addInterface()` and `usePackage()` check the names they add against it, and
  against the records of the modules above, so the call that joins two definitions of one name
  throws. `writeSystemVerilogFiles()` checks again where it would drop a repeated name.
- **What is compared.** The class, and the parameter values other than `name`, as canonical
  JSON. An `Interface` or `Module` built directly, not through a class of its own, is compared
  at emission instead, by the SV it writes.
- **What isn't.** Two `writeSystemVerilogFiles()` calls aren't compared with each other.

[`concepts.md` §2](../../framework/concepts.md#one-name-one-definition) has the details.

### 3.3 `createMissing` keeps the child's class

`addSubmodule()` with `createMissing` makes a missing bundle as a copy of the child's interface
port: of its class, with its parameter values and its types, and with no role. So it keeps the
class's name, and a class that sets its own name, as `PacketBus` does, binds. A plain `Interface`,
which TSSV made before #259, gave the derived name instead, and a correct binding threw
`interface type mismatch`, such as `PacketBus_8 vs PacketBus_d8`.

## 4. An interface's file

### 4.1 What TSSV writes

Each TSSV interface writes one file, `{NAME}.sv`. The file has the generated header and the
include guard, `DEF__{NAME}__`, which covers the package and the SV interface together. Every module
that uses the interface includes it, whether it uses an instance, a port, or only the types or
constants. The file holds, in order:

- **A comment block with the interface's parameter values,** in the format of the Parameters
  block at the top of a module's body: one `<parameter> = <value>` line per parameter, sorted. As in
  a module, `name` is left out, and there is no block if there are no other parameters.
- **If the interface has constants or types, a package named `{NAME}`,** with its constants
  (§4.3), then its types (§4.4). An interface with neither writes no package.
- **If the interface declares signals, its SV interface, named `{NAME}_intf`,** with its signals
  and modports. A signal can have one of the package's types, or another interface's. The name
  keeps `_intf` when there is no package, so it doesn't change when a later parameter or type
  adds one.

An interface that declares no signals has no SV interface, so `addInterface()` throws on it, as a
port or as a local bundle: there is no `{NAME}_intf` to declare. A module uses its constants and
types through `usePackage()` (§5.2). An interface with no signals, no constants and no types can't
be used at all.

Each waiver carries its justification, as the SV guide's LINT-3 asks. Without a package, the
`DECLFILENAME` waiver's justification says that the file has the interface's name without `_intf`.
The package also sits inside a `TIMESCALEMOD` waiver, always: a package has no timescale, and
Verilator flags one compiled before a file that sets a `` `timescale ``, where it didn't flag an
interface. Which files a build compiles, and in what order, isn't known when TSSV writes the file:
one may come from a module that a run omits, from an `` `include ``, or from another run that
writes into the same folder (#297 item 14). A file with no package has no such waiver.

```systemverilog
`ifndef DEF__PacketBus_d8__                        // the guard, after the generated header
`define DEF__PacketBus_d8__
// ------------------------------------------------------------------
// Parameters
// ------------------------------------------------------------------
// dataWidth = 8
// ------------------------------------------------------------------
/* verilator lint_off TIMESCALEMOD */  // a package has no timescale; Verilator flags one compiled before a file that sets one (LINT-3)
package PacketBus_d8;                              // only if the interface has constants or types
  /* verilator lint_off UNUSEDPARAM */  // constants that this file's users may not all name (LINT-3)
  localparam longint dataWidth = 8;
  /* verilator lint_on UNUSEDPARAM */
  typedef enum logic [1:0] { READ = 2'd0, WRITE = 2'd1, DATA = 2'd2 } kind_e;
  typedef struct packed { kind_e kind; logic [3:0] dest; logic [5:0] len; } head_t;  // 12 bits
  typedef struct packed { logic [3:0] pad; logic [7:0] data; } beat_t;           // padded by TSSV
  typedef union packed { head_t head; beat_t beat; } word_t;                     // 12 bits
endpackage
/* verilator lint_on TIMESCALEMOD */

/* verilator lint_off DECLFILENAME */  // the file is named after the package (LINT-3)
interface PacketBus_d8_intf;                         // only if the interface declares signals
  PacketBus_d8::word_t word;
  logic                is_head;
  logic                valid;
  modport source (output word, is_head, valid);
  modport sink   (input word, is_head, valid);
endinterface
/* verilator lint_on DECLFILENAME */
`endif // DEF__PacketBus_d8__
```

A package's name is seen by every module compiled after it, so a module's port, signal or
instance with the same name hides it: Verilator's `-Wall` reports `VARHIDDEN`, and a port of that
name doesn't compile at all. `writeSystemVerilogFiles()` throws on one, naming the module, the name
and the interface. Rename it, or give the interface another name (#297 item 17).

### 4.2 Why this layout

[examples/layout/check.sh](examples/layout/check.sh) tests each point:

- **The types need a package.** SystemVerilog allows no interface inside a package; Verible,
  Verilator and slang all reject one. A typedef inside an SV interface is fine for that
  interface's own signals, but no module can name it from outside. `Bus_if::word_t` fails in
  every tool, and so does `i.word_t` in a port list. `typedef i.word_t word_t;` in a module's
  body works only through an interface port, and Yosys's own reader rejects it.
- **The package and the interface need different names.** Verilator stops on a package and an
  interface that share one (`MODDUP`). The package keeps the expanded name, so types read
  `{NAME}::type_t`, and the interface takes `_intf`.
- **One file keeps the includes as they are.** Verilator wants each declaration's name to match
  its file's name (`DECLFILENAME`). The package matches, so TSSV wraps the interface in that one
  waiver. A file with no package keeps its name and the waiver.
- **No package when it would be empty.** An empty package carries nothing, and a reviewer reads it
  as a mistake, so an interface with no constants and no types writes none. Its file then holds
  its parameter comment and its SV interface, and passes every tool beside a module that
  instances the SV interface.

With this layout, the file of `PacketBus_d8` passes every tool. So does a module that uses its
types without an instance, and a module that instances `PacketBus_d8_intf`. In every check, the
module includes only that one file.

### 4.3 Constants

- **Each parameter that is a whole number, a bigint, a `Bits` or a boolean becomes a localparam,**
  with the parameter's name as it is in TypeScript, such as `dataWidth`, and the value TSSV
  computed. Every other parameter stays in the parameter comment only, unless the class asks for
  it. `name` is never written:

  | Parameter value | Localparam |
  | --- | --- |
  | A whole number or a bigint | `localparam longint dataWidth = 8;`, whatever its value, from −2^63 to 2^63−1 |
  | A `Bits`, a bit pattern of a fixed width | `localparam logic [15:0] seed = 16'hace1;`, or `logic signed [15:0]` |
  | A boolean | `localparam bit bypass = 1'b1;` |
  | A string, if the class asks | `localparam string mode = "fast";` |
  | An array of whole numbers or bigints, if the class asks | `localparam longint depths [3] = '{4, 8, 16};` |
  | A number that isn't whole | None, and writing it throws unless the class leaves it out: no localparam is `real` |
  | A whole number or bigint outside `longint` | None, and writing it throws: the class declares it as a `Bits` |
  | An object | None: an object parameter is never written as constants |

- **A constant's type never follows its value.** Every whole number and bigint is a `longint`, so
  `threshold: 3` and `threshold: -3` are both signed, and text such as `a < 8'(threshold)`
  compares signed for both. A `longint` holds every whole number a TypeScript `number` can hold,
  up to 2^53.
- **A bit pattern is a `Bits`,** a class that holds a width and a value: `new Bits(16, 0xace1n)`,
  or `Bits.from(0xace1n)` for the narrowest width that holds it, or
  `new Bits(8, -5n, { signed: true })`. A class's parameters interface declares such a parameter
  as `Bits`, so the caller makes one, and a class may rewrite it at another width, as `LFSR` writes
  its seed at the state's width. Use it for a value wider than `longint`, or one whose width is
  part of what it means. A derived module name holds its value, as it would a bigint's.
- **Literals don't overflow.** A `longint` from −2^31+1 to 2^31−1 is written in plain decimal, `8`
  or `-3`, and any other is sized, `64'sd81985529216486895` or `-64'sd2147483648`, since an unsized
  literal is 32 bits and slang warns when one overflows (#297 item 19). A `Bits` is written in hex,
  `16'hace1`, and a negative signed one as `-16'sd5`.
- **Strings and arrays only on request,** for two reasons. Yosys's own reader rejects a string or
  array localparam. And some such parameters are whole data sets: a ROM's contents, or the files
  an `IpXactComponent` reads. `ROM`, `IpXactComponent` and `RegisterBlock` shorten their
  parameter comment for that reason. A class names the parameters it wants written, or left out,
  with `static localparams = { add: ['mode'], omit: ['type'] }`, which a subclass inherits. An
  added value that SV can't hold throws: a string with a quote, a backslash or a newline, an
  empty array, or an array of anything but whole numbers and bigints in `longint`'s range.
- **Text that uses a constant in a narrower context casts it,** as in `5'(depth)`, since a
  `longint` is 64 bits wide.
- **A constant names a value; it sizes nothing.** TSSV still sizes every signal, port and type
  field with numbers (PARAM-4 of the TSSV coding style). The localparam gives the same value a
  name, for a module's own text (§5.2) and for hand-written SV, such as a testbench or an
  assertion.
- **The localparams sit inside a `lint_off UNUSEDPARAM` waiver,** with its justification,
  because Verilator's `-Wall` flags a localparam, in a package or a module, that nothing uses.
- **Names must not clash.** TSSV throws on a parameter it writes whose name is one of the
  package's types or enum members, or an SV keyword. The class renames the parameter, or leaves
  it out with `omit`. A parameter that isn't written isn't checked.
- **A choice among a few names is better declared as an enum type** than as a string parameter.

### 4.4 Types

- **Each use names a type in full,** such as `PacketBus_d8::word_t`. TSSV writes no `import`,
  because Yosys's own reader rejects an `import` in a module header, and in a package.
- **Every type is packed.** TSSV pads a union's members to the widest one with named pad fields,
  and reports the padding.
- **Struct and union type names end in `_t`, and enum type names in `_e`.**
- **Types nest.** A struct or union field can have any of the package's own types, such as
  `word_t`'s `head_t` above, or a type from another interface's package, named in full, such as
  `Inner_d16::frame_t` (§5.1). TSSV refuses a cycle, where two packages' types use each other's
  (§4.5).
- **`addType()` checks each type at once.** A type belongs to one interface or module, and is
  added after the types of the same interface that it uses; a type of another interface needs no
  adding. No name is used twice among the types and enum members, field and member names are
  legal SV identifiers and not keywords, and an enum's values are unique.
- **Values written into an enum signal are member names.** That covers every value TSSV writes:
  a register's reset, a constant, such as `PacketBus_d8::READ`, a null view's tie, and a mux's
  default, which is cast, `PacketBus_d8::kind_e'('x)`. TSSV refuses a value that no member has.
  Verilator and slang both reject `'0` or `2'd1` there. A struct or union takes only 0, written
  `'0`.

### 4.5 Includes and file order

- **An interface's file includes the files it depends on:** the file of every other package that
  its types or signals use, in the same `` `ifdef USE_INCLUDES `` block that a module's file has,
  inside the guard. An interface whose types and signals use no other package's has no
  includes.
- **A module's file includes the file of every package it uses:** through an instance or a port,
  through a type on a signal or port, or through `usePackage()` (§5.2).
- **The file order.** Without `USE_INCLUDES`, the list `writeSystemVerilogFiles()` returns is the
  compile order, each file after everything it includes. A package comes after the packages its
  types use. TSSV throws on a cycle: Verilator
  and slang read one ([examples/nesting/cycle/](examples/nesting/cycle/)), but a cycle has no order
  for a file list or for includes.

## 5. Using types and constants

### 5.1 Where a type or constant can be used

- **Any module's signals and ports,** with no instance of the interface. This is `PacketParse` in
  §5.3.
- **The interface's own signals.** This is `word` in `PacketBus_d8_intf`.
- **Another interface's signals.** An interface can type its signals with another interface's
  types. The other interface's file comes first among the includes.
- **A field of another interface's type.** A struct or union field can have a type from another
  interface's package, named in full. In [examples/nesting/](examples/nesting/),
  `Outer_d16::tagged_t` has a field of type `Inner_d16::frame_t`, and a module reads five levels
  down, `in.frame.word.head.dest.x`. `Outer_d16`'s file includes `Inner_d16`'s.
- **A module's own text,** through the package's name: a constant, such as
  `PacketBus_d8::dataWidth`, a type, such as a cast to `PacketBus_d8::kind_e`, or an enum member.
  The module declares the package it uses (§5.2), because TSSV can't read the text it passes on.
- **Not a module's own type** (§5.4). Only that module's own signals, constants and text use it.
- **Binding a typed signal to a port of the same type,** as TSSV binds plain
  ports to interface members (`inst.SIG`). TSSV checks that the two types are the same: their
  package names and type names are equal, as it checks an interface binding by comparing
  `interfaceName()`. A plain signal or a plain constant doesn't bind a typed port, whatever its
  width. A bigint bound to a typed port becomes a constant of its type.
- **Binding a typed signal to a plain, unsigned port of its width,** which takes it as its bits. A
  plain output can't drive an enum signal, which SV assigns only from its own type.

### 5.2 In TypeScript

The API:

- **`Enum(name, width, members)`, `PackedStruct(name, fields)` and `PackedUnion(name, members)`**,
  in `ts/src/core/Types.ts`. A field or member is `{ name, width }` for plain `logic`, or
  `{ name, type }` for another type, from this interface or another one. The first field is the
  most significant. A union pads a narrower struct member with a `pad` field at its top.
- **`this.addType(type)`** in the interface's constructor, once per type, each after the types of
  this interface that it uses. It links the type to the interface object and returns it. The
  object's `types` then holds the types by name, in the order added.
- **`type` on a signal or port** takes a type object as well as the strings `'logic'`, `'wire'`,
  `'reg'` and `'const logic'`: `{ type: word }`. Its width comes from the type, and a typed
  signal takes no `width` or `isSigned`.
- **`static takesName = true`**, with a parameters type that extends `NamedParameters` for a class
  whose callers pass a name, opts an interface or module class in to `name` (§3.1).
- **`static localparams = { add, omit }`** on an interface or module class names the parameters
  written as constants beyond the default, and the ones left out.
- **`svInterfaceName()`** returns `{NAME}_intf`; `interfaceName()` stays the package's and the
  file's name.

```ts
class PacketBus extends Interface {
  static takesName = true                                // opts in to name (§3.1)
  constructor (params: PacketBusParameters, role?: PacketBusRole) {
    const dataWidth = params.dataWidth ?? 8
    super('PacketBus', { name: `PacketBus_d${dataWidth}`, dataWidth }, role)   // PacketBus_8 without name

    const kind = new Enum('kind_e', 2, { READ: 0, WRITE: 1, DATA: 2 })
    const head = new PackedStruct('head_t', [            // the first field is the most significant
      { name: 'kind', type: kind },
      { name: 'dest', width: 4 },
      { name: 'len',  width: 6 }
    ])
    const beat = new PackedStruct('beat_t', [{ name: 'data', width: dataWidth }])
    const word = new PackedUnion('word_t', [{ name: 'head', type: head }, { name: 'beat', type: beat }])  // pads beat_t

    for (const t of [kind, head, beat, word]) this.addType(t)   // the package's types, linked here, in order
    this.signals = { word: { type: word }, is_head: { width: 1 }, valid: { width: 1 } }
    this.modports = { source: { ... }, sink: { ... } }
  }
}
```

A module makes one interface object and uses it for both the wires and the types. `PacketTop` of
§5.3 wires its two submodules together with it, and types its own port from it:

```ts
// In PacketTop's constructor:
const bus = new PacketBus({ dataWidth: 8 })              // no role, so a local bundle
this.addInterface('bus', bus)                            // PacketBus_d8_intf bus ();
this.IOs = { ..., kind_q: { direction: 'output', type: bus.types.kind_e }, ... }   // width from the type

this.addSubmodule('u_gen', new PacketGen(), { out: 'bus' })   // its interface port
this.addSubmodule('u_parse', new PacketParse(),               // its plain ports, word a word_t
  { word: 'bus.word', valid: 'bus.valid', is_head: 'bus.is_head' })
```

Only `addInterface()` puts an instance in the module's SV. A module that needs just the types, such
as `PacketParse`, makes the object the same way and doesn't add it.

Each type is linked to the interface object it belongs to: `addType()` links it. The union pads
`beat_t` when it is built, so it is built before `beat_t` is added. From `bus.types.kind_e` alone, TSSV can
then write `PacketBus_d8::kind_e` and include the interface's file. Two `PacketBus` objects with the
same parameters each have their own type objects, so TSSV compares types by name (§3.2).

A field takes another interface's type the same way, through that interface's object, and the
link tells TSSV which file to include:

```ts
const inner = new Inner({ dataWidth: 16 })
const tagged = new PackedStruct('tagged_t', [{ name: 'frame', type: inner.types.frame_t }, { name: 'tag', width: 2 }])
```

A module's own text is a string that TSSV passes on without reading it. So a module that names a
package's constants, types or enum members in its text, in `addBody()` or an `Expr`, declares that
it uses the package. The declaration returns a helper whose `ref()` writes the full name of
anything the package holds:

```ts
const p = this.usePackage(bus)                                      // includes PacketBus_d8.sv
this.addBody(`assign last = (count == ${p.ref('dataWidth')} - 1);`) // PacketBus_d8::dataWidth
this.addBody(`assign k = ${p.ref('kind_e')}'(raw);`)                // PacketBus_d8::kind_e'(raw)
```

- **`ref()` throws on a name the package doesn't hold,** so a misspelt name fails when the module
  is built. `usePackage()` throws on an interface that writes no package (§4.1), naming it.
- **A type used on a signal or port needs no declaration:** TSSV finds it through the type's link.
- **At emission, TSSV scans each module's SV for `<package>::`,** without its comments and
  strings, for every package it writes in the run. It throws if the module neither has an
  instance of the interface, used one of its types on a signal or port, nor declared the package.
  It also throws on the package of an interface in the run that writes none, whatever the module
  declares. That catches a name typed by hand.

A type description also gives TypeScript the bit range of each field, as
`word.range('head.dest')`, and `pack()` and `unpack()` for tests.

### 5.3 The example

[examples/types/](examples/types/) holds the SV that TSSV would write for the interface
`PacketBus` of §4.1, and for three modules that use it.

**Types on plain ports, with no instance.** `PacketParse` takes a `word_t` on a plain port, reads
its fields through the union, and keeps a `kind_e` register whose reset is a member's name:

```systemverilog
module PacketParse (
  input  PacketBus_d8::word_t word,
  output PacketBus_d8::kind_e kind_q,
  ...
);
  always_ff @(posedge clk or negedge rst_n) begin : head_reg
    if (!rst_n)                  kind_q <= PacketBus_d8::READ;   // a member's name, never '0
    else if (valid && is_head)   kind_q <= word.head.kind;
  ...
```

**An instance of the interface.** `PacketGen` has a `PacketBus_d8_intf.source` port and drives its
typed signal. `PacketTop` holds a bundle of the interface, connected as any bundle is, and binds its typed
signal straight to `PacketParse`'s plain port:

```systemverilog
  PacketBus_d8_intf bus ();
  PacketGen   u_gen   (.clk(clk), .rst_n(rst_n), .out(bus));
  PacketParse u_parse (..., .word(bus.word), ...);
```

### 5.4 A module's own types

A type that only one module's logic uses, such as a state machine's state enum, isn't part of any
interface, so it doesn't sit in one. The module adds it with `this.addType(type)`, as an interface
does, and TSSV writes it in the module:

```ts
// In Pacer's constructor, after super():
const state = this.addType(new Enum('state_e', 2, { IDLE: 0, RUN: 1, DRAIN: 2 }))
this.addConstSignal('LAST', BigInt(depth) - 1n, false, 8)
this.addSignal('state_q', { type: state })
this.addSignal('state_nxt', { type: state })
this.addRegister({ d: 'state_nxt', clk: 'clk', reset: 'rst_n', q: 'state_q' })
this.addCombAlways({ outputs: ['state_nxt'] }, `... if (count_q == LAST) state_nxt = DRAIN; ...`)
```

```systemverilog
module Pacer_8 (...);
  /* verilator lint_off UNUSEDPARAM */  // the parameters, for text that may name only some (LINT-3)
  localparam longint depth = 8;
  /* verilator lint_on UNUSEDPARAM */
  typedef enum logic [1:0] {IDLE = 2'd0, RUN = 2'd1, DRAIN = 2'd2} state_e;
  const logic [7:0] LAST = 8'd7;
  state_e state_q;
  state_e state_nxt;
  ...
      state_q <= IDLE;   // the reset, by member name, as for an interface's enum
```

- **It is written as a `typedef` in the module,** after the localparams and before the signals, in
  the order added, and named bare: `state_e`, and an enum's members as `IDLE`. It may use an
  interface's type, which it names in full, and the module's file then includes that interface's.
- **Only the module's own signals, constants and text use it.** No other module can name it, so a
  port, an interface's signal, or another module's signal or type with it throws, naming the TSSV
  guide's MOD-7, which says to declare such a type on an interface.
- **Its names are the module's.** A type or an enum member may not take the name of a port, a
  signal, an interface or submodule instance, or a localparam (§6).
- **Everything TSSV does with an interface's type works on it:** registers and their resets by
  member name, a mux's cast X default, typed constants, the reset checks, and `pack()` and
  `unpack()` in tests.
- **A constant that only the module's text names is a constant signal,** `addConstSignal()`, as
  above, not a localparam. A `const` isn't an elaboration-time constant, so it can't size a
  declaration or appear in a `generate`; TSSV sizes everything with numbers anyway. The module's
  text declares no `typedef` or `localparam` of its own, since TSSV's checks and builders don't
  see one.

## 6. A module's parameters as localparams

A TSSV module writes its own parameters as localparams too, at the top of its body, below the
parameter comment, under the rules of §4.3. It never writes an SV `parameter`: TSSV makes a module
once per set of values, and its SV is not meant to be configured. This part needs nothing else in
this spec. For a module with the parameters `{ dataWidth: 32, depth: 16, bypass: false,
macroConfig: 'sram_1rw' }`:

```systemverilog
  // ------------------------------------------------------------------
  // Parameters
  // ------------------------------------------------------------------
  // bypass = false
  // dataWidth = 32
  // depth = 16
  // macroConfig = sram_1rw
  // ------------------------------------------------------------------
  /* verilator lint_off UNUSEDPARAM */
  localparam bit     bypass = 1'b0;
  localparam longint dataWidth = 32;
  localparam longint depth = 16;                   // macroConfig, a string, is not written
  /* verilator lint_on UNUSEDPARAM */
  ...
  assign full = (count == 5'(depth));             // the module's own text names it directly
```

- **Body text names a localparam directly,** as `depth`, with no package name, and a testbench can
  read it through the hierarchy, as `u_fifo.depth`.
- **Names must not clash.** Writing the module throws on a parameter it writes whose name is a
  port's, a signal's, an interface or submodule instance's, one of the module's own types or enum
  members (§5.4), or an SV keyword. A clash with a name that only body text declares shows up in
  lint.
- **A module imported with `addSystemVerilogSubmodule()` is unchanged.** It declares real SV
  parameters.
- **A null view's stub has no localparams,** as it has no parameter comment: it stands for a
  module that isn't there (concepts.md §9).

## 7. `noInterfacePorts`

Some flows can't take an interface port at a module's boundary: a module synthesized on its own,
whose netlist ports must be plain; a Verilator top module; a tool that reads only plain ports.
`noInterfacePorts` writes such a module with plain ports, while its own text, and its parents'
TypeScript, keep using the interface.

### 7.1 Turning it on

The setting belongs to a module object, not to its parameters, so it never changes the module's
name (§7.4). A module class turns it on in its own constructor, for every object of the class.
Code that builds a module object can also turn it on for that one object. The API is
`setNoInterfacePorts()`, with a `noInterfacePorts` getter:

```ts
class RegFile extends Module {
  constructor (params: RegFileParameters) {
    super(params)
    this.addInterface('regs', new Memory({ DATA_WIDTH: 32, ADDR_WIDTH: 16 }, 'inward'))
    // ... the module's logic, as without the setting
    this.setNoInterfacePorts()     // every interface port of every RegFile is written as plain ports
  }
}

// Or, for one object, by the code that builds it:
const regFile = new PlainRegFile(p)  // a class that doesn't turn it on itself
regFile.setNoInterfacePorts()      // before addSubmodule() or writeSystemVerilogFiles()
top.addSubmodule('u_regs', regFile, { regs: 'bus' })   // the parent's TypeScript is unchanged
```

- **It covers every interface port of the module.** A module whose boundary must have no
  interface port has none left, so there is no choice per port.
- **It is set before anything reads the module's ports:** `addSubmodule()` adding the module to a
  parent, `ports()`, or `writeSystemVerilogFiles()`. Turning it on later throws, and it can't be
  turned off. `addNoCombinationalPathContract()` doesn't read the ports, so a class may declare
  its contracts before the setting.
- **The parent's TypeScript doesn't change.** Its binding is written member by member (§7.3).

### 7.2 In the marked module

Each interface port `<port>`, with role `r`, becomes one plain port per member that `r`'s modport
lists. The port is named `<port>_<member>`, has the member's type, and takes the member's direction
in that modport. Inside, TSSV declares a local instance of the interface named `<port>`, and
writes one assign per member: into the instance for an input, out of it for an output. The
direction comes from the port's own modport, never from the bindings.

The module's own text, its submodule bindings, its reset waivers and its contracts all name
`<port>.<member>`, as they do without the setting. That names a member of the local instance.
`ports()` gives the plain ports, and its `blasted` field says which interface port each came
from.

[examples/blasting/](examples/blasting/) shows it with TSSV's `Memory` interface, whose members are
all plain `logic`. `RegFile`, above, is a slave with a `Memory` port named `regs`, role `inward`.
Without the setting, TSSV writes the port as `memory_bidi_32_16_intf.inward regs`. With it, TSSV
writes:

```systemverilog
module RegFile (
  input  logic        clk,
  input  logic [15:0] regs_ADDR,
  input  logic [31:0] regs_DATA_WR,
  output logic [31:0] regs_DATA_RD,
  input  logic        regs_WE,
  input  logic        regs_RE,
  output logic        regs_READY,
  input  logic [3:0]  regs_WSTRB
);
  memory_bidi_32_16_intf regs ();               // written by TSSV
  assign regs.ADDR    = regs_ADDR;
  assign regs.DATA_WR = regs_DATA_WR;
  assign regs_DATA_RD = regs.DATA_RD;
  assign regs.WE      = regs_WE;
  assign regs.RE      = regs_RE;
  assign regs_READY   = regs.READY;
  assign regs.WSTRB   = regs_WSTRB;

  // The module's own text, exactly as without the setting.
  assign regs.DATA_RD = word[regs.ADDR[3:2]];
  assign regs.READY   = regs.RE || regs.WE;
  ...
```

The interface's file, `memory_bidi_32_16.sv`, also holds the package `memory_bidi_32_16`. The
hand-written files in [examples/blasting/](examples/blasting/) predate §4 and keep the old
interface name, `memory_bidi_32_16`; `test_noInterfacePorts.ts` builds the same modules in TSSV
and runs the example's `tb_blasting.sv` on them.

### 7.3 In every parent

A binding that reads `.regs(bus)` without the setting becomes one connection per member, to the members of the
parent's interface. That interface can be a local instance or the parent's own interface port.
The parent's own text, and its bindings to modules without the setting, don't change:

```systemverilog
  memory_bidi_32_16_intf bus ();                  // in MemTop
  MemMaster u_master (.clk(clk), .rst_n(rst_n), .mem(bus), .rdata(rdata));   // no setting: unchanged
  RegFile u_regs (                                // the setting: .regs(bus), member by member
    .clk          (clk),
    .regs_ADDR    (bus.ADDR),
    .regs_DATA_WR (bus.DATA_WR),
    .regs_DATA_RD (bus.DATA_RD),
    .regs_WE      (bus.WE),
    .regs_RE      (bus.RE),
    .regs_READY   (bus.READY),
    .regs_WSTRB   (bus.WSTRB)
  );
```

### 7.4 One setting per module name

TSSV writes a module once per name. When two module objects with one name differ in this setting,
TSSV throws, so a module is either blasted everywhere or nowhere. The check is part of #122's name
check (§3.2): `addSubmodule()` throws when it joins two such objects, and emission checks again.
The setting is not part of the derived name, so a module keeps one stable name.

### 7.5 The details

The spike left these to settle; the epic settled them as follows.

- **An unbound interface port.** An interface port without the setting is left out of the
  instance, as before. A blasted one that a parent leaves unbound, with `autoBind` off, is
  written in the instance explicitly: each input member tied to 0, a typed one to its type's 0
  value, and each output member open, as `.regs_ADDR('0)` and `.regs_READY()`. Verilator's `-Wall`
  reports each open output as `PINCONNECTEMPTY`, as it reports an output left out of an instance
  as `PINMISSING`, so a design that must lint clean binds the port.
- **Contracts at the boundary.** A port contract that names `<port>.<member>` keeps that name in
  the module's comment and in `check-port-contracts`' messages, and its wrappers connect the
  plain port. Contracts are checked against the module's boundary without fixing its ports.
- **Name clashes.** TSSV throws on a plain port's name that is also the name of a port, a signal,
  an interface or submodule instance, or another plain port of the module.
- **Clocks and resets in an interface.** An interface's signals carry `isClock` and `isReset`,
  and blasting keeps them. TSSV's AMBA interface classes mark theirs: each `*CLK` is `posedge`,
  and each `*RESETn` is `lowasync`. The builders take a member as a clock or reset, as
  `apb.PCLK`, and the reset checks treat `apb.PRESETn` as a reset, blasted or not. RST-4 takes a
  member of an interface as a signal of its own, and a reset member of a blasted child's bound
  port is a reset binding, whatever its direction.
- **One port per member.** A member with a packed struct type is one port, of that type. TSSV
  doesn't blast a member into its fields.
- **A null view** of a blasted module writes the same plain ports, and a tie names
  `<port>.<member>`.

## 8. What changed in TSSV

- **Names** (§3): #122's check, for modules and interfaces; #179's opt-in `name`, for modules and
  interfaces; `createMissing` making the child's interface class.
- **`Interface`** gained its types, each added with `addType()` and linked to the interface object
  it belongs to, and writes its parameters as localparams (§4.3).
- **The file layout** (§4.1). `interfaceName()` stays the expanded name, used for the package, if
  there is one, and the file. `svInterfaceName()` returns `{NAME}_intf` for every place that writes
  the SV interface's name. The parameter comment comes from the code that writes a module's, which
  became plain functions in `Base.ts`; `Module.formatParametersForComment()` stays as the hook that
  `RegisterBlock`, `ROM` and `IpXactComponent` override.
- **The rename to `{NAME}_intf`.** TSSV's core writes the name, and outside it little did:
  - `PortContract.ts` (one call, in the contract wrapper);
  - four test files, `MemoryModels.ts`, `RegisterBlockTestbench.ts`,
    `test_RegisterBlock_types.ts` and `test_FIR.ts` (six calls);
  - the hand-written `verilatorTB/tb_APB_to_Memory.sv`;
  - text checks in `test_perModuleFiles.ts` and `test_addSubmodule.ts` (the file names they check
    don't change);
  - the golden examples under `doc/examples/core/addInterface/`, the TSSV coding style's quoted
    output, `concepts.md` and `adding-an-interface.md`.

  A project whose code names no SV interface by hand sees only a regeneration.
- **`writeSystemVerilogFiles()`** collects interfaces from the types a module uses, through each
  type's link, and from the packages it declares with `usePackage()`, not only from its instances
  and ports, and writes each one's file. It writes an interface's includes and orders the files
  (§4.5).
- **`Module`** gained `usePackage()` and its check at emission (§5.2), its own types with
  `addType()` (§5.4), its localparams (§6), written by the same code as a package's, and the
  `noInterfacePorts` setting (§7).
- **The parts that types touch:**
  - declarations, with widths from the type;
  - width lookups through member selects;
  - the reset checks;
  - the values TSSV writes, such as enum member names;
  - the type check for bindings (§5.1);
  - contracts with typed signals;
  - tests and the style guides.
- **The `'enum'` stub.** `type: 'enum'` wrote illegal SV. TSSV refuses it with a clear error.
- **Imported SV with typed ports** is left for a task after the epic (§10.3).

## 9. Tool support

The examples run through Verible, Verilator lint with `-Wall`, a short Verilator simulation where
the example has a testbench, and Yosys with both of its front ends: its own reader
(`read_verilog -sv`) and the slang plugin (`read_slang`). These tools are the ones this spec is
checked against; other lint and synthesis tools aren't required.

| Example | What it shows | Yosys's own reader | Every other tool |
| --- | --- | --- | --- |
| [examples/layout/](examples/layout/) | The points of §4.2 | as listed in §4.2 | as listed in §4.2 |
| [examples/types/](examples/types/) | `PacketBus_d8` with its guard and constant, used with and without an instance; `PacketTop` and `PacketParse` as tops; a simulation | pass | pass |
| [examples/nesting/](examples/nesting/) | Nesting inside one package | pass | pass |
| | Nesting across packages, named in full, with a file list and with `USE_INCLUDES` naming only the top file | **fail:** "Unknown identifier `\Inner_d16::frame_t' used as type name" | pass |
| | The same, aliased by a typedef first, or with `import` inside the package | **fail** | pass |
| | A cycle between two packages | not run | Verilator and `read_slang` read it; TSSV refuses it (§4.5) |
| [examples/constants/](examples/constants/) | Package constants that are numbers, a boolean and a 64-bit value, named from a module's text | pass | pass |
| | A string or an array constant | **fail:** syntax error | pass |
| | A module's own localparams, in the waiver | pass | pass; without the waiver, Verilator's `-Wall` flags the unused ones |
| [examples/blasting/](examples/blasting/) | `RegFile` blasted, as its own top and inside `MemTop`; a simulation | pass, with warnings that the local instance's members are implicitly declared; the same 39 cells as `read_slang` | pass. In `read_slang`'s netlist, `RegFile`'s ports are `regs_ADDR[15:0]`, `regs_DATA_WR[31:0]`, `regs_DATA_RD[31:0]`, `regs_WE`, `regs_RE`, `regs_READY` and `regs_WSTRB[3:0]`, plus `clk` |
| The prototype's `ParseTile` | A blasted module whose interface member has a struct type, reading one field through the local instance (`in.word.head.kind`) | **wrong netlist, with warnings only:** the field reads as an undriven 1-bit wire, so `kind_q` is a constant 0 | pass. The port is `input [11:0] in_word`, whole, though the module reads 2 of its bits |
| TSSV's `PacketTop`, `PacketParse` and `InnerUse` (`test_typedSignals.ts`) | The `types` example, and nesting inside one package, as TSSV writes them | pass; for `PacketTop`, with warnings that the interface members, such as `bus.word`, are implicitly declared | pass |
| TSSV's `TagSink` (`test_noInterfacePorts.ts`) | A blasted module whose text reads a field of its typed interface member, `in.word.tag`, as PKG-4 and MOD-9 tell a blasted module to name a member | **wrong netlist, with warnings only:** `tag_q` is a constant 0. `Wire ... is used but has no driver` shows it | pass |
| TSSV's `NestTop` (`test_typedSignals.ts`) | Nesting across packages, as TSSV writes it | **fail:** "Unknown identifier `\Inner_d16::frame_t' used as type name" | pass |
| TSSV's `FrameTop` (`test_typedSignals.ts`) | A bundle whose member has another interface's struct type, read field by field in `FrameSink` (`in.frame.valid`, `in.frame.word.head.dest.x`) | **fail:** "Failed to resolve identifier \in.frame.valid for width detection!": the field select through a typed interface member is an error here, where `ParseTile`'s was a silent wrong netlist | pass |

So Yosys's own reader rejects three things: a type in one package that names another package's
type, a string localparam and an array localparam. A field selected through a typed interface
member, such as `in.word.head.kind`, is worse: the reader either stops with an error, as on
`FrameTop`, or reads the field as an undriven wire and warns only, as on `ParseTile` and TSSV's
`TagSink`. The warning that shows it is `Wire ... is used but has no driver`. `Identifier ... is
implicitly declared` alone is harmless: `PacketTop` gives it too, and its netlist is the same as
`read_slang`'s. The slang front end handles all four. So:

- **A design with typed signals or ports needs `read_slang`,** unless it keeps to what Yosys's
  own reader takes: types whose fields are plain or the package's own types, never another
  package's, and no field selected through an interface member. A typed plain port, as in
  `PacketParse`, and a typed member read whole are fine.
- **A design whose classes add string or array constants needs `read_slang`.** TSSV's default
  writes only numbers, bigints and booleans (§4.3), which both readers take.
- **A blasted module follows the same rule.** Both readers read its plain ports, but its text
  reads its interface ports through the local instance, so a field of a typed member that its text
  selects needs `read_slang`, as `TagSink` shows.

One more limit of Yosys's own reader: an `always_comb` that writes a union's fields inside an
interface's signal makes it infer a latch. The same writes to a plain variable are fine, so
`PacketGen` builds the word in a local variable and assigns the signal whole, which reads better
anyway.

Each `check.sh` needs `verible-verilog-syntax` and `verilator` on `PATH`, and Docker with the
OpenROAD flow scripts image named in the script, for Yosys and its slang plugin.

## 10. Plan

### 10.1 The spike

**Spike: packages for interfaces, typed ports, and blasted interface ports.** It builds §3 to §7 at
prototype quality on a TSSV branch, on the examples of §9 written in TSSV, and runs TSSV's tests,
and those of a project built on TSSV, on the result. It settles the API of §5.2 and §7.1, answers the open points of §11, and ends with the epic's
task list. Spike #255 did this; §12 has its findings.

### 10.2 The epic

Task 2 is two existing TSSV issues, #122 and #179, which the epic takes in as sub-issues instead
of filing new ones, and a new bug issue for `createMissing` (§3.3). Task 4 needs nothing else in
the epic; it is part of it because it shares the localparam rules and code with task 5.

| Task | What it delivers | Spec |
| --- | --- | --- |
| 1. Refuse the enum stub | `type: 'enum'` throws with a clear error, and `concepts.md` drops it | §8 |
| 2. Names: TSSV #122, "Different modules with the same name are emitted as one, silently", TSSV #179, "Make name an opt-in module parameter", and a bug issue for `createMissing` | #122's check and #179's opt-in `name`, each for modules and interfaces, #122 first; `createMissing` makes the child's interface class | §3 |
| 3. The file layout | The parameter comment, the package and `{NAME}_intf` in each interface's file, `svInterfaceName()`, the rename outside the core | §4.1, §4.2, §8 |
| 4. A module's parameters as localparams | The localparams at the top of each module's body, with the rules of §4.3 and the waiver, and the name checks | §6 |
| 5. Types and constants in interfaces | Type descriptions, an interface object's `types` and each type's link to it, nesting, the package's localparams and types, names, padding, includes and file order, `usePackage()` and its check at emission | §4.3–§4.5, §5 |
| 6. Typed signals and ports | Declarations, widths through member selects, typed interface signals, bindings with the type check | §5.1 |
| 7. Checks and written values | Reset checks through members, enum values as member names, contracts with typed signals | §4.4, §8 |
| 8. `noInterfacePorts`, module side | The setting on a module object and when it may be set, blasted ports, the local instance and its assigns, tie-offs, contracts at the boundary | §7.1, §7.2, §7.5 |
| 9. `noInterfacePorts`, parent side | Blasted bindings and the one-setting-per-name check | §7.3, §7.4 |
| 10. Docs, style rules and tests | `concepts.md`, `adding-an-interface.md`, both coding styles, the doc examples | all |

Epic #257 carried out these tasks as its sub-issues: task 1 is #258, task 2 is #122, #179 and
#259, and tasks 3 to 10 are #260 to #267, in that order.

### 10.3 The landing order

Task 3 renames every SV interface TSSV writes, and task 4 adds localparams to every module. Each
regenerates TSSV's `rtl/main`, and the generated RTL of every project built on TSSV, in one
mechanical diff. So each lands on its own, to keep its diff free of anything else. The other
tasks are additions: a design sees them only when it uses them. The order:

1. Task 1, small, can go first.
2. Task 2: #122, then #179, with the `createMissing` fix. None of the three changed a name TSSV
   wrote.
3. Task 3, alone.
4. Task 4, alone. It needs nothing else, so it can also go before task 3.
5. Tasks 5 to 7. Task 5 needs task 2, because types are compared by name.
6. Tasks 8 and 9. They can go alongside 3 to 7.
7. Task 10, with each task's own docs landing with it.

**After the epic, a separate task:** imported SV with typed ports. `SVModuleHeader.ts` reads ports
typed `{NAME}::type_t`, so that `addSystemVerilogSubmodule()` can import a hand-written module whose
ports have a package's types. Nothing in the epic needs it, so it is filed once the epic lands.

## 11. Open points

None. The spike answered the two this spec had (§12):

- **Synthesis keeps a struct-typed port whole.** Both of Yosys's front ends keep every bit of a
  struct-typed port at a synthesized top, used or not: `ParseTile`'s `input [11:0] in_word`, of
  which it reads 2 bits, and `NestTop`'s `input [18:0] in`.
- **A blasted top's interface instances inside are accepted** by Verilator, as its lint top, and
  by `read_slang`. Yosys's own reader accepts them for plain members, and rejects a field select
  through a typed member or gets it wrong (§9).

## 12. What the spike found

- **The existing tests and CI's checks.** On the prototype, `npx tsc`, `npx eslint .` and
  `runAllTests.sh` pass: 77 test scripts, then 78 with the spike's own. So do `npm run lint:sv`
  (289 lint units), `check:generated-sv` (0 findings), `check:rtl-style` and
  `check:port-contracts`. Of the 708 SV files the existing tests write, every
  change is the `{NAME}_intf` rename, the packages with their constants, the localparams in
  modules, or the parameter comment at the top of an interface's file. The code and tests that §8
  lists as naming an SV interface by hand follow the rename, and so does `FIR`'s spec table. The
  docs that §8 lists are left to the epic's task 10.
- **No existing parameter needed leaving out.** No parameter of TSSV's modules or interfaces has a
  name that clashes with a port, a signal or an SV keyword, so every number and boolean is written.
  `Memory`'s `type` parameter would clash with the keyword `type`, but it is a string, which isn't
  written by default.
- **No two different modules share a name in TSSV's tests,** by the check of #122 run as a report.
  #122's reproducer still shows the problem it describes.
- **The prototype on today's `main`.** `main` gained scoped views (#247) after the prototype
  branched, so the prototype merged it (`f4e20fe`). Three places meet:
  - a module's interface files come first among its includes, unconditionally, ahead of
    submodule files that a view may include conditionally;
  - a local bundle that a view declares takes `{NAME}_intf`, as any other does;
  - a null view's interface port takes `{NAME}_intf`, while its stub includes the package's file.

  After the merge, `runAllTests.sh` passes 79 scripts, `test_views` among them, and `lint:sv`
  (310 lint runs, with each set of views), `check:generated-sv`, `check:rtl-style` and
  `check:port-contracts` pass.
- **CI's checks found three things,** each fixed on the prototype: LINT-3 wants a justification on
  each new waiver; the hand-written APB testbench and the TSSV guide's quoted interface port
  needed the rename; and a package compiled before an imported file that sets a `` `timescale ``
  trips Verilator's `TIMESCALEMOD`, where an interface didn't (§4.1). `IpXactComponent`'s
  examples import such files.
- **A constant has no width of its own** (§4.3). The first prototype wrote a 64-bit seed as 57
  bits, its value's width, and Verilator flagged its use on a 64-bit port. A whole number is now
  a `longint`, and a bit pattern a `Bits`, which carries its own width.
- **The emission check sees only the packages the run writes** (§5.2). A module that names a
  package no module of the run uses, without declaring it, passes the check, and lint then fails
  on the unknown package.
- **Yosys's own reader gets a field select through a typed interface member wrong** (§9). This
  holds for any interface instance, blasted or not.
- **A typed register's reset is a member name.** `addRegister()` takes a typed `q`; an enum resets
  to the member with the reset value's number, and a struct or union only to 0.
- **Not built in the prototype,** and left to the epic: the module side of #122 and #179, the
  unbound blasted port's tie-offs, contracts at a blasted boundary, clocks and resets inside an
  interface, width lookups through member selects in the builders, and imported SV with typed
  ports.
- **The epic's tasks stand as §10.2 lists them.** The prototype's changes fall along those lines:
  the names, the file layout, the module localparams, the types and constants, typed signals and
  bindings, written values, and the two sides of `noInterfacePorts`.

## Sources

- Spike #255's prototype, [`spike/255-interface-packages-and-blasted-ports-prototype`](https://github.com/TypeScriptSystemVerilog/TSSV/tree/spike/255-interface-packages-and-blasted-ports-prototype):
  `ts/src/core/Types.ts`, the changes to `ts/src/core/Base.ts`, `ts/test/test_spike255.ts` and
  `ts/test/spike255/yosys.sh`, run on 2026-12-15 with Verilator 5.052 and Yosys 0.68.

- The examples in [examples/](examples/) and their `check.sh` scripts, run on 2026-12-14 and
  2026-12-15; `examples/constants/check.sh` again on 2026-12-16, after #267 changed `seed`'s
  type in `Consts_d8.sv`, with the same results.
- Epic #257's PRs, #268 to #283, and #267's: the decisions each made, in the epic's run report.
  #263's PR #280 ran Yosys on the designs of `ts/test/test_typedSignals.ts`, in
  `openroad/orfs:26Q4-639-g0a50d3f18`, on 2026-12-16 (§9).
- TSSV `main` at `2f544bd`, surveyed on 2026-12-14 for §8: the places that write an interface's
  name, `createMissing`, and the parameter comment.
- TSSV #122, "Different modules with the same name are emitted as one, silently", and TSSV #179,
  "Make name an opt-in module parameter", with the comments of 2026-12-15 that extend each to
  interfaces.
- TSSV's coding style, PARAM-4, for localparams in a TSSV module.
