# How a TSSV module is elaborated and emitted

This guide explains how the core works as a system: what happens between `new MyModule(...)`
and the SystemVerilog files that `writeSystemVerilogFiles()` writes. It is for engineers and agents
new to TSSV, and for anyone reviewing a change to `ts/src/core/`.

It doesn't list signatures. For those, follow the links into the generated reference in
[`doc/reference/`](../reference/README.md). For a worked module, read the
[FIR tutorial](../tutorials/fir.md); for register blocks, [registers.md](registers.md); for
signal bundles, [adding-an-interface.md](../interfaces/adding-an-interface.md).

Statements below describe the code on `main`. Where the code doesn't check something you might
expect it to, the guide says so.

## 1. The lifecycle: describe, then emit

A TSSV module is a TypeScript object that describes one SystemVerilog module. Building one has
two phases.

1. **Elaboration.** The constructor calls `super(params, ...)` and then `this.add*()` methods.
   Each call checks its arguments against what the module already holds and records the result
   in the module's tables. No SystemVerilog file is written.
2. **Emission.** `writeSystemVerilogFiles(outDir)` walks those tables, the module's own and its
   submodules', and writes the design one guarded file per module and interface (§7).

```typescript
import { Module, Expr, type TSSVParameters } from 'tssv/lib/core/TSSV'

interface Accum_Parameters extends TSSVParameters {
  width: number
}

class Accum extends Module {
  declare params: Accum_Parameters
  constructor (params: Accum_Parameters) {
    super(params)                                    // fixes this.name: Accum_8
    this.IOs = {
      clk: { direction: 'input', isClock: 'posedge' },
      rst_b: { direction: 'input', isReset: 'lowasync' },
      in: { direction: 'input', width: params.width },
      sum: { direction: 'output', width: params.width }
    }
    this.addRegister({                               // recorded, not yet emitted
      d: new Expr('sum + in'), clk: 'clk', reset: 'rst_b', q: 'sum'
    })
  }
}

new Accum({ width: 8 }).writeSystemVerilogFiles('build/rtl')   // emission happens here
```

`tssv/lib/core/TSSV` is the import for module code: it re-exports the core's `Base.ts`
(`Module`, `Sig`, `Expr`, the signal types), `Registers.ts` (`RegisterBlock`), `Paths.ts` and
the `APB_to_Memory` module. Interface classes are imported from their own files (§4).

What each table holds, and which calls fill it:

| Table | Holds | Filled by |
|---|---|---|
| `IOs` | Ports: name → direction, width and metadata | Assigned in the constructor; `RegisterBlock` also adds to it |
| `signals` | Internal signals, by name | `addSignal`, `addConstSignal`, and calls that create a signal for you |
| `interfaces` | Interface instances, ports and local bundles alike | `addInterface` |
| `submodules` | Child instances with their port bindings | `addSubmodule`, `addSystemVerilogSubmodule` |
| `registerBlocks` | Flops, grouped by clock, reset and enable | `addRegister` |
| `body` | Raw SystemVerilog text, appended in call order | `addAssign`, `add*Always`, `addMux`, the arithmetic helpers, `addBody`, `addBodyLine` |

What follows from this design:

- **Most errors surface at elaboration.** An unbound input, a width mismatch, a missing clock
  flag: the `add*()` call that causes it throws, with the constructor on the stack. Emission
  itself can still fail. An array port, a role with no matching modport, or a Verible
  formatting failure (§7) throws there.
- **Order inside the constructor matters for lookups, not for output position.** A call can
  only refer to signals that already exist when it runs. Where the result lands in the emitted
  module is fixed by the table it goes into, not by call order (§7).
- **A module can also be built without a subclass.** `new Module(params, IOs, signals, body)`
  is enough for a testbench or a wrapper. `ts/test/test_import.ts` builds its testbench this
  way.

## 2. Parameters and the module name

The first constructor argument is a parameter bag that extends `TSSVParameters`: any keys you
like. Parameters are TypeScript values that the constructor uses to decide what to build. They
don't become SystemVerilog `parameter`s: every distinct set of values produces its own SV module.

The SV module name is fixed in `super()`:

- If `params.name` is a string, it is the module name. Only a class that takes a name may set
  it ("Opting in to `name`", below).
- Otherwise the name is derived: `<ClassName>_`, then one segment per parameter, joined by `_`.

A derived name follows these rules:

- **Order.** Parameters are sorted by *key* with plain string comparison (UTF-16 code units, so
  upper case sorts before lower case), not by insertion order and not by locale. The same values
  in a different key order give the same name.
- **Which keys.** Every key in the parameter object gets a segment, except `name`. A key that is
  present with the value `undefined` gets the segment `X`, so it keeps its place: `{ a: 1, b:
  undefined }` and `{ a: undefined, b: 1 }` are `M_1_X` and `M_X_1`. A key missing from the
  object gets no segment.
- **Segments.** Each value gives one segment:

  | Value | Segment |
  |---|---|
  | Integer, number or bigint, 0 or above | Its decimal value: `8` and `8n` both give `8` |
  | Negative integer | `m` and its magnitude: `-1` gives `m1` |
  | Boolean | `true` or `false` |
  | `undefined` | `X` |
  | String of 1 to 16 characters from `[A-Za-z0-9_$]` | The string as is. It may start with a digit (`'1rw'`): a segment always follows `<ClassName>_` |
  | Anything else: a longer string or one with other characters, a non-integer number, an array, an object, a file's contents | A hash, 8 characters of `0-9a-z` |

- **The hash** is 41 bits of the SHA-256 of the value's canonical JSON, written in base 36
  (`Module.nameHash`). In canonical JSON, object keys are sorted the same way, and bigints are
  written as integers. Text that refers to a module's hash, such as `ROM`'s parameter comment,
  uses the same function, so it matches the name.

| Parameters | Module name |
|---|---|
| `{ width: 8, mode: 'fast', flag: true, big: 5n, skip: undefined }` on class `Adder` | `Adder_5_true_fast_X_8` |
| `{ width: 8, taps: [1n, 2n] }` on class `Adder` | `Adder_82ms8xij_8` |
| `{ width: 8, mode: 'fast-path', offset: -1 }` on class `Adder` | `Adder_i5tu60yu_m1_8` |
| `{ width: 8, ports: '1r_1w' }` on class `Adder` | `Adder_1r_1w_8` |
| `{ name: 'my_add', width: 8 }` on a class that takes a name | `my_add` |

A derived name is always a legal SV identifier. It carries the parameter values but can't be
parsed back into them, and a few different parameter sets give the same name:

- an appended string keeps its `_`, so `{ p: 'a_b', q: 'c' }` and `{ p: 'a', q: 'b_c' }` are both
  `M_a_b_c`;
- `undefined` and the string `'X'` give the same segment;
- a number and a string with the same text give the same segment: `8` and `'8'`, `-1` and `'m1'`.

These are rare: a module parameter holds one type, so the last needs a parameter typed as both
a number and a string. Two such modules in one design throw ("One name, one definition", below).

Either way, `this.name` is then written back into `this.params.name`, so after `super()` it is
always set. Every parameter except `name` is also listed in a comment block at the top of the
emitted module.

**To build a module again from another's `params`, clear the name:**
`new SFIFO({ ...fifo.params, name: undefined })`, or
`new SFIFO({ ...fifo.params, depth: 8n, name: undefined })` to change a value. The name is then
derived from the new values. Without `name: undefined`, the copy holds `fifo`'s name, so a class
that takes no name throws ("Opting in to `name`", below). One that takes a name would use `fifo`'s
for the new values too, so give it a name of its own.

### Opting in to `name`

**A class takes a `name` only if it opts in** (#179). Every other class always gets its derived
name, so that one name means one set of parameter values. A class opts in with two declarations:

```ts
export interface Bridge_Parameters extends NamedParameters { // not TSSVParameters
  width: IntRange<1, 64>
}

export class Bridge extends Module {
  static takesName = true
  declare params: Bridge_Parameters
  constructor (params: Bridge_Parameters) {
    super({ name: params.name, width: params.width })
  }
}
```

- **`static takesName = true`** tells the constructor to use a `name`. A subclass inherits it.
- **Parameters that extend `NamedParameters`**, which declares `name?: string`, let a caller pass
  one. `TSSVParameters` declares `name?: never`, so a class whose parameters extend it fails to
  compile when given a `name`.
- **The constructor throws** on a `name` that reaches `super()` from a class without
  `takesName`, which catches one given past the type, from JavaScript or through a cast:

  ```text
  AFIFO: got name "x", but the class takes no name: its module name is derived from its parameters. A class opts in to name with static takesName = true (doc/framework/concepts.md §2)
  ```

  A class therefore passes its caller's `name` on to `super()`, as `name: params.name`, whether
  it takes one or not (TSSV guide PARAM-1). The compiler doesn't check a class's own `super()`
  call, since `Module`'s parameters accept a name for the classes that take one; the
  constructor does.

`Module` used directly takes a `name`, since a testbench top or a hand-built module has no
parameters to derive one from. So does `Interface` (§4).

Opt in for one of two reasons:

- **Something outside TSSV refers to the class by name**: a testbench top, a Makefile's top
  module, a hand-written instantiation, software that reads a register map. A derived name
  changes whenever a parameter is added.
- **The class builds a short name itself, because the derived one is unwieldy**: a generator
  that names a module `<prefix>_Router_edge` from a design-wide prefix, rather than a dozen
  segments.

Either way, the class must make its name differ for each set of parameter values that its
instances in one design take. A name the class sets doesn't show the values, so the check below
is the only thing that catches one name given to two parameter sets.

In TSSV, these classes take a name: `RegisterBlock`, `FIR`, `IpXactComponent` and `AXI4XBar`, and
the testbench's `Harness`, `SimTop`, `FPGATop`, `FPGASimTop`, `VectorPlayer`, `VectorChecker`,
`RecordInjector` and `RecordChecker`. The other modules and testbench components, and every interface class, take
none.

### One name, one definition

**Two modules in one design may share a name only if they are the same class with the same
parameter values** (#122). Emission writes one definition per name (§7), so a name is a promise
that every module carrying it is the same module. TSSV checks the promise during elaboration:

- **When.** Each module keeps a record of the module and interface names in its subtree, itself
  included, with the first object found under each. `addSubmodule()` checks the child's names
  against the parent's record, and against the record of every module above the parent, then
  adds them. `addInterface()` does the same for the interface. So the call that joins two
  different definitions of one name throws, however far apart they sit, and so does a call made
  below a module that already has a parent.
- **What is compared.** The class, the constructor itself and not only its name, and the
  parameter values other than `name`, as canonical JSON: the encoding that a derived name hashes
  (above). Key order doesn't matter, and `8n` and `8` match while `'8'` doesn't. A type in the
  parameters is written as its full name, such as `PacketBus_d8::word_t`, and an interface as its
  expanded name, so a module may take either, as a register for any payload takes the payload's
  type; its derived name then holds a hash, and its parameter comment says
  `payload = PacketBus_d8::word_t`. Two objects of one module must also agree on
  `noInterfacePorts` (§4), which isn't part of the name; two that don't throw
  `two modules named <name> differ in noInterfacePorts`, with where each sits.
- **The error** names both classes, both parameter sets and where each sits, as a path of
  instance names from the module where the two meet. A parameter value longer than 60
  characters is cut to its first 40, with its length and its hash. When two classes share a class
  name, it also gives each one's source file. When the two also share a file, it says that they
  are two classes: two declarations of one name, or one class declared inside a function or a
  loop, which is a new class each time it runs. For example:

  ```text
  two different modules are named leaf: Leaf8 {} at top2.u8, and Leaf4 {} at top2.u4. Two modules in one design may share a name only if they are the same class with the same parameter values (doc/framework/concepts.md §2)
  ```

- **Interfaces** follow the same rule, by the expanded name from `interfaceName()` (§4), so
  two interface classes that both call their interface `bus_8` can't meet in one design. A local
  bundle that `createMissing` makes (§5) is a copy of the child's port, of its class and with its
  parameter values, so it is the same definition. Two interfaces with one name must also use the
  same types, their own and the other packages' types that those use, compared by full name and
  definition, since TSSV writes one package per name. A class that takes a type from an argument
  outside its parameters, as `Outer` takes `Inner`'s, could otherwise give two packages one name.
- **Imported SV modules** (§8) are one definition when one file declares them, by its real path,
  whatever their `#(...)` overrides: two instances of one SV module with different widths share
  its file. An imported module can't share its name with another file's module, or with a TSSV
  module, in any view (§9).
- **A `Module` or `Interface` built directly,** not through a class of its own, has parameters
  that say nothing about its ports or body: a `Module`'s are only `{ name }`. Such an object is
  also often filled in after its constructor returns, so elaboration can't compare what it
  holds. So `writeSystemVerilogFiles()` checks it where it would drop it: two such objects with
  one name must write the same SV, apart from the comment that lists their parameters, or emission
  throws. It compares what each of the two holds too, its submodules and interfaces, though it
  writes only the first: two plain `wrap` modules write the same SV, but may hold different `leaf`
  modules. A module in `omit` is compared the same way, with everything below it, since its folder
  is compiled with this one.

What the check can't see:

- **Something that shapes the module but isn't a parameter.** Two modules of one class with the
  same parameter values are the same module to the check, and share one definition, whatever
  else differs. That is why everything that shapes a module goes into its parameters (below).
- **Separate designs.** The check covers the modules and interfaces that one top reaches. Two
  `writeSystemVerilogFiles()` calls into one folder aren't compared with each other: a file the
  second call writes replaces the first's (§7).

The derived name keeps the promise as long as the parameters hold everything that shapes the
module. So:

- **Put everything that shapes the module into the parameters passed to `super()`**, including
  a constructor argument outside `params`. `RegisterBlock` passes its register map and the bus
  that its third argument picks. A module that reads a file passes the file's contents, not its
  path, as `ROM` and `IpXactComponent` do: the same file at two paths then gives one name, and a
  changed file gives a new one. If something outside the parameters still shapes the module,
  such as a global, the class opts in to `name` and builds a name that covers it.
- **Refer to a module that takes no name by its derived name**, such as a testbench that
  instantiates a FIFO, and have the module's test assert that name. Adding a parameter then
  breaks a test, not a Makefile.

### SystemVerilog parameters

TSSV modules don't declare SV `parameter`s. A module's own parameters are resolved during
elaboration, so the emitted module has none: TSSV makes a module once per set of values, and
its SV isn't meant to be configured. It writes its parameters as `localparam`s instead, at the
top of its body, below the parameter comment, so that its own body text can name one, as
`depth`, and a testbench can read one through the hierarchy, as `u_fifo.depth`:

- Each parameter whose value is a whole number, a bigint, a `Bits` or a boolean is written, with
  its TypeScript name. Every whole number and bigint is a `longint`, whatever its value, so its
  sign never follows its value; one outside `longint`'s range throws. A bit pattern is a
  [`Bits`](../reference/Base.md#bits), which holds a width and a value, `new Bits(16, 0xace1n)` or
  `Bits.from(0xace1n)` for the narrowest, and is written as `logic [width-1:0]`, or
  `logic signed [width-1:0]`. A class's parameters interface declares such a parameter as `Bits`,
  as `LFSR`'s `seed` is. A boolean is a `bit`. Text that uses a constant narrower casts it, as in
  `5'(depth)`. A `longint` outside −2^31+1 to 2^31−1 is written as a sized literal, such as
  `64'sd2147483648`, so that no literal overflows 32 bits.
- A string or an array of whole numbers is written only if the class asks, and an object never
  is. A number that isn't whole throws, since no localparam is `real`, unless the class leaves it
  out. `name` is never written. A class names the parameters to add or leave out once, as
  `static localparams = { add: ['mode'], omit: ['type'] }`
  ([`Module.localparams`](../reference/Base.md#localparams-1)).
- The localparams sit inside a `lint_off UNUSEDPARAM` waiver, since the module may name only
  some of them (LINT-3).
- Writing the module throws on a parameter whose name is a port's, a signal's, an interface or
  submodule instance's, one of the module's own types or enum members (§4), or an SV keyword.
  Rename the parameter, or leave it out with `omit`. A clash with a name that only body text
  declares shows up in lint.
- The module's own types, which only its own logic uses, come after the localparams, as
  `typedef`s ([§4](#a-modules-own-types)). A constant that only the module's text names is a
  signal, `addConstSignal('LAST', 7n, false, 8)`, never a `localparam` in the text.

A module imported with `addSystemVerilogSubmodule()` (§8) is copied unchanged, with its own SV
`parameter`s.
[`setVerilogParameter()`](../reference/Base.md#setverilogparameter) marks a parameter to be
passed as an override (`#(.P(value))`) wherever the module is *instantiated*. That only makes
sense for an imported SV module, which does declare it (§8). The parameter must be an own key
of the parameter bag, and its value must be a string, number or bigint. Values such as `0`,
`0n` and `''` are accepted; booleans and other unsupported types are rejected.

## 3. Signals: `Sig`, `Expr` and signal metadata

The core resolves every signal by name. A [`Sig`](../reference/Base.md#sig) holds only a name.
It doesn't carry width or type, and two `Sig`s with the same name are the same signal. Most
methods accept a plain string wherever they accept a `Sig`. They return `Sig`s so the result
can be passed to the next call.

To resolve a name, the core looks in `IOs` first, then in `signals`, then, for a name of the
form `inst.SIG`, in the signals of the interface instance `inst`. A name that goes on through a
signal of an interface's type (§4) is a member select, such as `word.head.kind` or
`bus.word.head.kind`: it resolves to the field, with the field's width, and its type if it has one,
so a builder sizes it as it sizes a signal. A method that needs the signal throws if none of these
has it; for a member select that names no field, the message says why.

The metadata lives in those tables, as the `IOSignal` (ports) and `Signal` (internal) entries:

| Field | Meaning | Used by |
|---|---|---|
| `width` | Bit width; `undefined` means 1. A signal of an interface's type takes its type's, and sets none | Declarations, binding checks, auto-sized results |
| `isSigned` | Declared `signed` | Binding checks, arithmetic sign handling |
| `isClock` | `'posedge'` or `'negedge'`; the edge flops on this clock use | `addRegister`, `addSequentialAlways` (both reject an unflagged clock) |
| `isReset` | `'lowasync'`, `'highasync'`, `'lowsync'` or `'highsync'`; polarity, and whether the reset joins the sensitivity list | `addRegister`, `addSequentialAlways` (both reject an unflagged reset) |
| `type` | `'logic'` (the default), `'wire'`, `'reg'` or `'const logic'`; or a type (§4): an interface's, such as `bus.types.word_t`, or, for a signal, the module's own | Declarations, binding rules; `add*Always`, `addMux` and `addRegister` promote `wire`/unset outputs to `logic`. `add*Always`, `addAssign`, `addMux` and `addRegister` drive a typed signal as it is (§4) |
| `isArray` | Unpacked array depth (a bigint); internal signals only | Declarations. A port can't be an array, and most methods refuse an array signal |
| `value` | The constant of a `'const logic'` signal | `addConstSignal` |
| `attributes` | SystemVerilog attributes, emitted in front of the declaration as `(* ram_style = "distributed" *)`. A string value is quoted, a number or bigint is bare, and `true` emits the name alone. Not supported on interface signals | Declarations of ports and internal signals |

An [`Expr`](../reference/Base.md#expr) is a right-hand side: SystemVerilog text, or a function
of a parameter record that returns the text. The core doesn't parse it. An `Expr` is converted
to text as soon as an `add*()` call receives it, so changing its `params` afterwards changes
nothing.

Some methods name the signals they create. You'll see these names in emitted SV:

| Name | Created by |
|---|---|
| `<d>_q` | `addRegister` when `q` is omitted (copies `d`'s metadata, except `attributes`) |
| `sum_<a>x<b>`, `diff_…`, `prod_…` | `addAdder`, `addSubtractor`, `addMultiplier` when `result` is omitted |
| `const_w<width><s\|u><value>` (`m` prefix for negative) | A bigint submodule binding (§5). The arithmetic helpers write bigint operands as literals instead |
| `ext_w<bits><s\|u>_<signal>` | `addSubmodule` with `autoWidthExtension` (§5) |

In a name made from a member select or an interface member, each `.` is written `_`: the register
of `word.head.dest` is `word_head_dest_q`. Two signals whose made names would be the same, such as
`bus.valid` and `bus_valid`, can't both have one, so the second call throws.

## 4. Interfaces

An [`Interface`](../reference/Base.md#interface) is a bundle of signals plus a set of modports,
each giving every signal a direction. It has a name and its own parameters. Its expanded name,
from `interfaceName()`, is the name followed by the parameter values: `memory_bidi_32_32`, or
`AXI4_32_32_4_0_withQOS_noREGION`. Two instances are the same type only if those strings are
equal. The expanded name names the interface's file and the package in it, if it has one. The SV
interface in that file is named by `svInterfaceName()`: the expanded name followed by `_intf`, such
as `memory_bidi_32_32_intf`, with or without a package. No module and no other interface in a
design may have that name: `writeSystemVerilogFiles()` throws, since Verilator rejects two
definitions of one name (`MODDUP`).

An interface gives a design more than a bundle of wires. Its file holds a package beside the SV
interface, if the interface has constants or types, and a module can use the package with no
instance of the interface:

- **The file and its package** (end of [Binding checks](#binding-checks)): `<interfaceName()>.sv`
  holds the package `<interfaceName()>`, if the interface has constants or types, and, if it
  declares signals, the SV interface `<svInterfaceName()>`.
- **Constants** ([below](#constants-and-types-in-an-interfaces-package)): the interface's
  parameters, as localparams in its package, by the rules of a module's own localparams (§2).
- **Types** (the same section): enums, packed structs and packed unions, which may use another
  interface's types.
- **Typed signals and ports** ([below](#typed-signals-and-ports)): a module's ports and signals,
  and an interface's signals, take one of those types, with or without an instance.
- **A module's own types** ([below](#a-modules-own-types)): a type that only one module's logic
  uses, such as a state machine's state enum, belongs to that module, which writes it as a
  `typedef` and names it bare.
- **`usePackage()`** (with the constants): a module whose own text names a constant, a type or
  an enum member declares the package, and writes the name with `ref()`.
- **`noInterfacePorts`** ([below](#interface-ports-as-plain-ports-nointerfaceports)): a module
  writes its interface ports as plain ports, for a flow that can't take an interface port at a
  boundary. Its own text and its parents' TypeScript don't change.

The design, with the tool results it was checked against, is the
[types-and-blasted-ports spec](../ideas/types-and-blasted-ports/types-and-blasted-ports-spec.md).
A design with types may need Yosys's slang front end
([below](#which-yosys-front-end-a-design-needs)). The style rules are PARAM-6 and MOD-7 to MOD-9
of the [TSSV guide](../rtl-style/tssv-style/tssv-coding-style.md), and PKG-1 to PKG-4 of the
[SV guide](../rtl-style/sv-style/sv-coding-style.md#9-packages-and-interfaces).

The interface classes live in `tssv/lib/interfaces/`: `Memory`, `TileLink`, and the AMBA 2 to 5
families (AHB, APB, AXI, ACE, ATB and their variants) under `AMBA/`. How to write a new interface
class, its types and its constants included, is in
[adding-an-interface.md](../interfaces/adding-an-interface.md).

An interface class opts in to a `name` in its parameters as a module class does (§2): with
`static takesName = true` and parameters that extend `NamedParameters`. Its `name` is then the
expanded name as given, so a class can build a short one, such as `PacketBus_d8` for a
`dataWidth` of 8. Without a `name`, the name is the base name and the other values, as above. A
class that hasn't opted in fails to compile when given a `name`, and its constructor throws on one
that reaches `super()`. `Interface` used directly takes a `name`, and no interface class in TSSV opts
in.

`addInterface(instanceName, intf)` adds an instance to the module. Whether it is a port depends
on its **role**:

- **With a role** (`new Memory({}, 'inward')`), the instance is a port. The module header gets
  `memory_bidi_32_32_intf.inward regs`, and the role must name one of the interface's modports. The
  bundled interfaces use `inward` (responder) and `outward` (initiator), except the generated
  AMBA5 classes (`*_rtl.ts`), which use `master` and `slave`.
- **Without a role** (`new Memory({})`), it is a local bundle declared inside the module
  (`memory_bidi_32_32_intf w ();`). Use it to connect two child instances to each other.

An interface that declares no signals has no SV interface, so `addInterface()` throws on it, with
a role or without. A module uses its constants and types through `usePackage()` (below).

Logic inside the module refers to a member as `inst.SIGNAL`, both in `Expr` text and as a
binding (`{ addr: 'regs.ADDR' }`).

### Binding checks

When `addSubmodule` binds a child's interface port to one of the parent's instances, it checks
three things. Each failure throws:

| Check | Error |
|---|---|
| The bound name is an interface instance in the parent | `<port>: interface '<name>' not found in <parent>` |
| Parent instance and child port are the same SV type: their `interfaceName()` strings are equal, so a different class, or the same class with a different parameter value, fails | `<port> interface type mismatch on <child>: <parent type> vs <child type>` |
| If the parent's instance has a role (it is itself a port), the roles are equal. A role-less local bundle binds to a child port of any role | `<port> interface role mismatch on <child>` |

The second row means a `Memory` with `DATA_WIDTH: 64` can't be bound to a child port declared
with `DATA_WIDTH: 32`. The third means a parent passing its own `inward` port down to a child
can only bind it to an `inward` child port.

Before these checks, `addSubmodule` checks that one name is one definition (§2): two interfaces
with one SV name are the same class with the same parameter values. So two classes that give
their SV interfaces the same name can't be bound to each other, or meet anywhere in one design,
even though their names match.

An interface's file, `<interfaceName()>.sv`, holds under its include guard a comment with the
interface's parameter values, in the format of a module's, then the package `<interfaceName()>`
with the interface's constants and types (below), then, if the interface declares signals, its SV
interface `<svInterfaceName()>`. The package is written only when it holds something: an interface
with no constants and no types writes none, and its SV interface keeps the `_intf` name. Verilator
wants each declaration named as its file, so the SV interface sits inside a
`DECLFILENAME` waiver. The package always sits inside a `TIMESCALEMOD` waiver too: it has no
timescale, and Verilator flags one compiled before a file that sets one. A port, signal or
instance named like a package that the run writes throws, since it would hide the package's name
in every module compiled after it.

`writeSystemVerilogFiles()` writes an interface's file once, for every module that uses the
interface: through a port, a local bundle, a type on a port or signal, `usePackage()`, or a typed
input it ties off on a blasted child's unbound port (below). Each such module's file includes it.
It also writes the file of an interface whose types another interface uses, and that interface's
file includes it: `Outer_d16.sv` includes `Inner_d16.sv`, even if no module names `Inner_d16`.

### Constants and types in an interface's package

The package holds the interface's parameters as constants, by the rules of a module's localparams
(§2): each whole number, bigint and boolean, in an `UNUSEDPARAM` waiver, and a string or an array
only if the class asks with `static localparams = { add, omit }`
([`Interface.localparams`](../reference/Base.md#localparams)). A constant names a value for
text, such as `PacketBus_d8::dataWidth`; TSSV still sizes every signal and port with numbers.

After the constants come the package's types, which the constructor adds one at a time, each
after the types of this interface that it uses, as `const kind = this.addType(new Enum(...))`
([`Interface.addType`](../reference/Base.md#addtype)). The interface's `types` then holds them by
name, in the order added, as `bus.types.word_t`.
The descriptions are in [`Types.ts`](../reference/Types.md): `Enum(name, width, members)`,
`PackedStruct(name, fields)` and `PackedUnion(name, members)`. Every type is packed, a struct's
or union's name ends in `_t` and an enum's in `_e`, and a struct's first field is its most
significant. A field is `{ name, width }` or `{ name, type }`. A union pads a narrower struct
member with a `pad` field at its top, and reports it in `padding`. Each type gives the bit range of
a field, `word.range('head.dest')`, and packs and unpacks values for tests.

- **`addType()` links the type to the interface,** so TSSV writes it in this package and names it
  `<package>::<type>` everywhere else. A type belongs to one interface or module. Adding a type
  that uses one that belongs to no interface yet throws: add that one first. A type of another
  interface needs no adding. A subclass adds its own types after its base class's constructor
  has added the inherited ones, and they may use them. A union pads a narrower struct member when
  it is built, so build the union before adding the struct.
- **Types nest, across packages too.** A field may have another interface's type, such as
  `Inner_d16::frame_t`, always named in full: TSSV writes no `import`. That interface's file then
  comes first in the returned file list, and this one's includes it. Two packages whose types use
  each other's have no file order, so writing them throws.
- **Names in a package are unique.** Two types or enum members of one name throw, and so does a
  constant named as a type, an enum member or an SV keyword: rename it or `omit` it.

A module's own text names a package through
[`usePackage(intf)`](../reference/Base.md#usepackage), which includes the interface's file and
returns a helper. Its `ref(name)` writes `<package>::<name>` for a constant, type or enum member,
and throws on a name the package doesn't hold:

```typescript
const p = this.usePackage(bus)                                      // includes PacketBus_d8.sv
this.addBody(`assign last = (count == ${p.ref('dataWidth')} - 1);`) // PacketBus_d8::dataWidth
```

`usePackage()` throws on an interface that writes no package, since there is nothing to name.
`writeSystemVerilogFiles()` scans each module's SV, without its comments and strings, for
`<package>::`. It throws if a package it writes is named by a module that neither has an instance
of the interface, uses one of its types on a port or signal (below), nor declared the package with
`usePackage()`, and if a module names the package of an interface that writes none. A package that
the call doesn't write isn't checked; lint finds it.

### Typed signals and ports

A port or signal of a module, or a signal of an interface, takes a type of an interface's package
as its `type`. The interface object may be one the module has no instance of, made just for its
types:

```typescript
const bus = new PacketBus({ dataWidth: 8 })                        // no addInterface(): no instance
super({ name: 'PacketParse' }, {
  word: { direction: 'input', type: bus.types.word_t },            // input PacketBus_d8::word_t word
  kind_q: { direction: 'output', type: bus.types.kind_e }, ...
})
```

- **The type sets the declaration and the width.** TSSV writes the type's full name, with no
  range, and a typed signal that also sets `width` or `isSigned` throws when it is written.
- **The module's file includes the type's package,** found through the type's link, with no
  `usePackage()`. An interface's file includes the packages of its signals' types, as it does
  those of its types' fields, so an interface can type its signals with another interface's types.
- **A member select through a typed signal has the field's width** (§3).
- **Binding checks the type** (§5). A typed port takes only a signal of its type. A plain,
  unsigned port takes a typed signal of its width, as its bits, except that a plain output can't
  drive an enum.
- **The arithmetic builders don't drive an enum.** `addAdder()`, `addSubtractor()`,
  `addMultiplier()`, `addRound()` and `addSaturate()` throw for an enum output, since SV assigns an
  enum only from its own type. Use a plain signal, and cast it with `addAssign()`. A struct or
  union output takes the result as its bits.
- **A value TSSV writes into a typed signal is one its type takes.** An enum takes the full name
  of the member whose value it is, such as `PacketBus_d8::READ`, or for a module's own type its
  bare name (below), since Verilator and slang reject `'0` or `2'd1` there; a value no member has throws, listing the members. A struct or union takes
  only 0, written `'0`, and any other value throws. Values stay bigints in TypeScript. This holds
  for every value TSSV writes:
  - a register's reset: `addRegister()` takes a typed `q`, whose signal `d` must have its type
    (§6);
  - a constant: `addConstSignal(name, value, false, bus.types.kind_e)` declares
    `const PacketBus_d8::kind_e <name> = PacketBus_d8::WRITE;`, and a bigint bound to a typed
    port becomes one (§5). Nothing can drive a typed constant or a field of one;
  - a null view's tie (§9);
  - a mux's default: `addMux()` with a typed `out` casts its X default to the type,
    `PacketBus_d8::kind_e'('x)`, and each signal input must have the type.

  A plain `q` or `out` still takes a typed signal as its bits.

### A module's own types

A type that only one module's logic uses, such as a state machine's state enum, isn't part of any
interface. The module adds it with its own
[`addType()`](../reference/Base.md#addtype-1), as an interface does (TSSV guide MOD-7):

```typescript
const state = this.addType(new Enum('state_e', 2, { IDLE: 0, RUN: 1, DRAIN: 2 }))
this.addConstSignal('LAST', BigInt(depth) - 1n, false, 8)   // const logic [7:0] LAST = 8'd7;
this.addSignal('state_q', { type: state })                   // state_e state_q;
this.addRegister({ d: 'state_nxt', q: 'state_q', clk: 'clk', reset: 'rst_n' })  // state_q <= IDLE;
```

- **It is written in the module** as a `typedef`, after the localparams (§2) and before the
  signals, in the order added, each after the types of the module's own that it uses. The
  generated example is
  [`doc/examples/core/addType/TypeExample.sv`](../examples/core/addType/TypeExample.sv).
- **It is named bare,** `state_e`, and so are an enum's members, `IDLE`, in every value TSSV
  writes and in the module's text. A type of the module's own may use an interface's type, which
  it names in full; the module's file then includes that interface's.
- **Only the module's own signals, constants and text use it.** No other module can name it, so a
  port, an interface's signal or another module's signal or type with it throws, naming MOD-7.
  Declare such a type with an interface's `addType()` instead.
- **Its names are the module's.** A type or an enum member named as a port, a signal, an
  interface or submodule instance, or a localparam throws when the module is written.
- **Everything TSSV does with an interface's type works on it:** signals, registers and their
  resets by member name, a mux's cast X default, typed constants (`addConstSignal()` with the
  type writes `const state_e START = RUN;`), the reset checks, and `pack()` and `unpack()` in
  tests.

A constant that only the module's text names is a constant signal,
`addConstSignal('LAST', 7n, false, 8)`, not a localparam. A `const` isn't an elaboration-time
constant, so it can't size a declaration or appear in a `generate`, but TSSV sizes everything
with numbers anyway (PARAM-4). Never write a `typedef` or a `localparam` in the module's text:
TSSV's checks and builders don't see either.

### Interface ports as plain ports: `noInterfacePorts`

Some flows can't take an interface port at a module's boundary: a module synthesized on its own,
a Verilator top, or a tool that reads only plain ports. `setNoInterfacePorts()` writes every
interface port of a module as plain ports, while the module's own text keeps using the interface
(types-and-blasted-ports spec §7). A class calls it in its constructor, for every object of the
class, or the code that builds an object calls it for that one object; the `noInterfacePorts`
getter says whether it is on.

```typescript
this.addInterface('regs', new Memory({ DATA_WIDTH: 32, ADDR_WIDTH: 16 }, 'inward'))
this.addBody('assign regs.READY = regs.RE || regs.WE;')   // the module's text, as without the setting
this.setNoInterfacePorts()
// module RegFile (input logic clk, input logic [15:0] regs_ADDR, ..., output logic regs_READY, ...);
//    memory_bidi_32_16_intf regs ();
//    assign regs.ADDR = regs_ADDR;     // an input member, into the local instance
//    assign regs_READY = regs.READY;   // an output member, out of it
```

- **Each interface port `<port>` becomes one plain port `<port>_<member>`** per member that its
  role's modport lists, in the modport's order and direction, with the member's type. A member
  of a type of an interface's package stays one port, of that type. Inside, a local instance of
  the interface named `<port>` takes the port's place, with one assign per member, so the
  module's text, its bindings, its reset waivers and its port contracts keep naming
  `<port>.<member>`. `ports()` gives the plain ports, and its `blasted` says which interface port
  each came from.
- **It is set before anything reads the module's ports:** `addSubmodule()` adding the module to
  a parent, `ports()`, or `writeSystemVerilogFiles()`. A later call throws, and it can't be
  turned off. `addNoCombinationalPathContract()` doesn't fix the ports, so a class may declare its
  contracts first.
- **A plain port's name may not clash** with a port, a signal, an interface or submodule
  instance, or another plain port of the module: that throws.
- **A port contract** that names `<port>.<member>` keeps that name in the module's comment and in
  `check-port-contracts`' messages; its wrappers connect the plain port.
- **A clock or reset inside an interface** keeps its `isClock` or `isReset`, and the AMBA classes
  mark theirs: each `*CLK` is `posedge`, and each `*RESETn` is `lowasync`. So
  `addRegister({ ..., clk: 'apb.PCLK', reset: 'apb.PRESETn' })` works, and the reset checks
  (§7) treat `apb.PRESETn` as a reset, with or without the setting. RST-4 takes a member of an
  interface as a signal of its own: a member generated in logic fails, and logic that drives
  another member of the interface doesn't count against it. A reset tied to a literal of 0s and
  1s, `assign bus.PRESETn = 1'b1;`, is a tie-off, not logic, and passes, as a reset bound to a
  bigint does. One tied to X or Z, such as `1'bx`, fails.
- **A parent binds such a port as it binds any interface port,** `{ regs: 'bus' }`, and its
  instance writes the binding one connection per member, to the members of its interface `bus`,
  a local instance or its own interface port: `.regs_ADDR(bus.ADDR)`, `.regs_READY(bus.READY)`.
  The parent's own text, and its bindings to modules without the setting, don't change. A reset
  member, such as an APB port's `PRESETn`, is a reset binding to the reset checks.
- **A parent that leaves such a port unbound,** with `autoBind` off, ties each input member to 0
  (a typed one to its type's 0 value) and leaves each output member open, both written in the
  instance: `.regs_ADDR('0)`, `.regs_READY()`. Verilator's `-Wall` reports each open output as
  `PINCONNECTEMPTY`, as it reports an output left out of an instance as `PINMISSING`.
- **One module name has one setting.** TSSV writes a module once per name, and the setting is
  not part of the name, so two objects of one module that differ in it throw, at the
  `addSubmodule()` that joins them (§2's name check).
- **A null view** of such a module writes the same plain ports, and a tie names
  `<port>.<member>` (§9).
- **`signalWidth()` takes a plain port's name,** such as `regs_ADDR`, as it takes any port's.
- **A blasted slave of `ACE5`, `ACE5-Lite`, `ACE5-LiteACP`, `ACE5-LiteDVM`, `AXI5` or `AXI5-Lite`
  doesn't lint clean under `-Wall`.** Its local instance holds the `BROADCAST*` signals, which the
  `slave` modport leaves out, so Verilator reports each one as `UNUSEDSIGNAL`: `Signal is not
  driven, nor used: 'BROADCASTATOMIC'`. The module's text can't drive or read them through its
  port, so waive these warnings where the module is linted, in a design-specific waivers file
  (SV guide LINT-3).

### Which Yosys front end a design needs

Yosys reads SystemVerilog with its own reader, `read_verilog -sv`, or with the slang plugin,
`read_slang`. `read_slang` takes every design with these features that the spec's examples and
TSSV's tests hold, as Verilator and Verible do. Yosys's own reader fails on three things
(types-and-blasted-ports spec §9):

- **A type that uses another interface's type,** such as a field of type `Inner_d16::frame_t`. It
  stops: `Unknown identifier '\Inner_d16::frame_t' used as type name`.
- **A field selected through an interface member of a struct or union type,** such as
  `in.frame.valid`. Yosys either stops (`Failed to resolve identifier \in.frame.valid`), or reads
  the field as an undriven wire and only warns, which gives a wrong netlist. A blasted module does
  this when its text reads a field of a typed member: `TagSink`'s `tag_q` becomes a constant 0.
  Look for `Wire ... is used but has no driver`. `Identifier ... is implicitly declared` alone is
  harmless.
- **A string or array constant,** which a class writes only on request (§2): a syntax error.

So a design with types needs `read_slang`, unless its types use only plain fields and their own
package's types, and its text selects no field through an interface member. A typed port, with
fields selected through it, and a typed interface member read or written whole, pass both
readers. A blasted module's plain ports are the same to both, but its text reads its interface
ports through the local instance, so the rule above applies to it as to any module.

## 5. Submodules

[`addSubmodule(instanceName, submodule, bindings, autoBind, createMissing, autoWidthExtension)`](../reference/Base.md#addsubmodule)
records a child instance. `bindings` maps a child port name to what it connects to in the
parent:

- a parent signal or port, as a string or `Sig` (including `inst.SIGNAL` members);
- a bigint constant, which becomes a `const logic` signal of the port's width;
- for an interface port, the name of a parent interface instance (§4).

### `autoBind` (default `true`)

For each child port the bindings leave unbound, autoBind tries these in order:

1. A parent port or signal with the same name is bound to it.
2. Otherwise, with `createMissing`, a new **internal** signal with the port's metadata (except
   `attributes`) is added to the parent and bound.
3. Otherwise an unbound **input** throws `unbound input on <child>: <port>`. Unbound outputs
   and inouts are left out of the instance, which leaves them unconnected.

Interface ports with a role go through the same steps. Step 1 looks for a parent interface with
the same name. Step 2 creates a local bundle, a copy of the port of the port's interface class
without its role, so it keeps the class's interface name. Step 3 throws for any direction.

With `autoBind` off, only the bindings you pass are made, and nothing is checked for missing
inputs.

**`createMissing` doesn't add ports to the parent.** It creates local signals and bundles, so
anything the child exposes through them is reachable only from inside the parent. To expose a
child's port or bus, declare the parent's own port (in `IOs`, or `addInterface` with a role)
and bind to it. FIR does this for its coefficient `RegisterBlock`: it adds its own inward
`Memory` port `regs` and binds the block's `regs` bus to it. Until
[#83](https://github.com/TypeScriptSystemVerilog/TSSV/issues/83) it relied on `createMissing`,
which made the bus an internal `memory_bidi_32_32 regs ();`, so nothing outside FIR could write a
coefficient.

### Checks on every binding

Each binding, explicit or automatic, is checked:

- The port exists on the child, or `<port> not found on module <child>`.
- The signal isn't an array.
- **Sign.** A signed signal can only drive a signed port. An unsigned signal driving a signed
  port needs a spare bit: it must be strictly narrower than the port.
- **Width.** The signal may not be wider than the port. It must be exactly as wide, unless
  `autoWidthExtension` is set and the port is an input. In that case a narrower signal is
  extended through a new `ext_w<bits><s|u>_<signal>` signal: sign-extended if the signal is
  signed, otherwise zero-extended. Bindings of the same signal that need the same extension
  share one extension signal.
- **Type.** This checks the parent signal's `type`, with unset counting as `logic`. A child
  input can be driven by a signal of any type. A child output can't drive a `reg` or
  `const logic` signal. A child inout needs a signal declared with `type: 'wire'`.
- **A type of an interface's package** (§4). These two rules replace the width and sign checks if
  the port or the signal has one, and a binding that breaks them throws `<port> type mismatch on
  <child>: ...`:
  - **A typed port takes only a signal of its type:** their package and type names are equal, as an
    interface binding compares `interfaceName()`. So `.word(bus.word)` binds a
    `PacketBus_d8::word_t` port to the bundle's `word` of that type, even from another `PacketBus`
    object of the same parameters, and a member select of the port's type binds too. A plain signal
    or a plain constant of the same width doesn't. A bigint becomes a constant of the port's type
    (§4), named `const_<package>_<member>` for an enum, and a value the type doesn't take throws.
  - **A plain, unsigned port takes a typed signal of its width,** as its bits. So a module can pass
    a typed word through an `SFIFO`: `{ push_data: 'in_word', pop_data: 'out_word' }`. The widths
    must be equal: `autoWidthExtension` doesn't extend a typed signal. A plain output can't drive an
    enum, which SV assigns only from its own type; bind a plain signal, and cast it with
    `addAssign()`.

  `createMissing` declares the signal with the port's type.

### Things `addSubmodule` doesn't check

- **Shared bindings objects.** The `bindings` object is stored and then mutated, as autoBind
  and constant/extension handling add or rewrite entries. Pass a fresh object to each call.

## 6. Registers: how `addRegister` builds `always_ff` blocks

[`addRegister({ d, clk, reset?, resetVal?, en?, q? })`](../reference/Base.md#addregister) adds
one flop (any width). It doesn't write an always block. It files the flop under three keys, and
emission writes one `always_ff` per distinct combination:

1. **Sensitivity**: the clock's edge and name, plus the reset's edge if the reset is
   asynchronous;
2. **Reset condition**: `rst` or `!rst_b` by polarity, or none if `reset` is omitted;
3. **Enable**: the `en` text, or none.

Flops that share all three end up in the same block, in the order they were added. The blocks
come out in the order each combination was first seen.

A `q` of a type of an interface's package keeps it (§4): an enum `q` resets to the member whose
value `resetVal` is, `kind_q <= PacketBus_d8::READ;`, a struct or union `q` resets only to 0, and
a reset value the type doesn't take throws from `addRegister()`. Without `q`, the register
`<d>_q` has a typed `d`'s type.

```typescript
this.addRegister({ d: 'a', clk: 'clk', reset: 'rst_b', en: 'en' })                  // a_q
this.addRegister({ d: 'b', clk: 'clk', reset: 'rst_b', en: 'en', resetVal: 3n })    // b_q, same block
this.addRegister({ d: new Expr('a + b'), clk: 'clk', reset: 'rst_b', q: 's' })       // no enable: new block
this.addRegister({ d: 'a', clk: 'clk', q: 'a_noreset' })                            // no reset: new block
```

```systemverilog
always_ff @(posedge clk or negedge rst_b)
  if (!rst_b) begin
    a_q <= 'd0;
    b_q <= 'd3;
  end else if (en) begin
    a_q <= a;
    b_q <= b;
  end

always_ff @(posedge clk or negedge rst_b)
  if (!rst_b) begin
    s <= 'd0;
  end else begin
    s <= a + b;
  end

always_ff @(posedge clk) begin
  a_noreset <= a;
end
```

Further rules:

- `clk` must carry `isClock`, and `reset` must carry `isReset`. The reset kind decides both the
  sensitivity list and the polarity of the condition:

  | `isReset` | Added to sensitivity | Reset condition |
  |---|---|---|
  | `'lowasync'` | `or negedge rst_b` | `!rst_b` |
  | `'highasync'` | `or posedge rst` | `rst` |
  | `'lowsync'` | nothing | `!rst_b` |
  | `'highsync'` | nothing | `rst` |

- `resetVal` defaults to `0n` and is written as an unsized literal (`'d3`, `-'d3`).
- A flop with no `reset`, or with a sync one, needs a reset waiver
  ([`addResetWaiver`](../reference/Base.md#addresetwaiver)), or emission throws (SV guide RST-5;
  "Reset waivers" below).
- If `q` is omitted, `d` must be a plain signal; the flop is named `<d>_q` and copies `d`'s
  metadata. With an `Expr` as `d`, pass `q`.
- `addSequentialAlways` is the hand-written alternative: you write the body and it adds (or
  checks) the `always_ff @(...)` header from the same clock and reset metadata. Use it when the
  next-state logic doesn't fit `d`/`en`.

`RegisterBlock` is a different thing: a generated memory-mapped register file. See
[registers.md](registers.md).

## 7. Emission

[`writeSystemVerilogFiles(outDir)`](../reference/Base.md#writesystemverilogfiles) writes the
module and everything it reaches to `<outDir>/<name>.sv`, one file for each module and each
interface (#172). It returns the paths, each one after every file it includes, so the top's is
last. It is the only way to emit SV.

### What a file contains, in order

Each file starts with its file header, comment lines that trace it back to the code that built
it (below). Then it sits inside an include guard, `DEF__<name>__` for what it defines. A module's
file also includes the files of the interfaces it uses, ports, local bundles, the packages of the
types on its ports and signals and of those its own types use, and packages it declares with
`usePackage()` (§4), and of the modules it instantiates directly. An interface's file includes the files of the other interfaces
whose types its types or its signals use:

```systemverilog
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Mid, tssv ts/src/modules/Mid/Mid.ts
// Spec: doc/modules/Mid/Mid-spec.md
`ifndef DEF__mid__
`define DEF__mid__
`ifdef USE_INCLUDES
`include "memory_rd_only_32_32.sv"
`include "leaf.sv"
`endif //USE_INCLUDES

module mid
   ...
endmodule

`endif //!DEF__mid__
```

Inside the guard and the include block, the module itself:

- the header: ports from `IOs`, then interface ports (`type.role name`);
- a comment block listing the parameters;
- the parameters as `localparam`s (§2);
- the module's own types, as `typedef`s (§4);
- signal declarations, including local interface bundles;
- `body`, in call order: `addAssign`, `add*Always`, `addMux`, the arithmetic helpers,
  `addBody`/`addBodyLine`;
- the `always_ff` blocks built from `addRegister` (§6);
- the submodule instances, in the order they were added.

A module's file with no interfaces and no submodules, and an interface's whose types use no other
interface's, have the file header and the guard only. Verible formats each file's definition on its own, before the guard and the
file header are added.

### The file header

Every generated file starts with the same lines, so a file found anywhere leads back to its
source (#242):

- **"Generated by TSSV. Don't edit this file"** marks it as generated.
- **Generator** names three things:
  - the class that built the module or interface;
  - the repo its source is in, which is the `name` in the `package.json` nearest the source file:
    `tssv`, or a project's own package;
  - the source file, relative to that repo. For a class compiled from `ts/` to `out/`, that is the
    TypeScript file.

  TSSV finds the source on the stack when the class is constructed, so a class declares nothing
  for this line. A `Module` or `Interface` built directly, not through a subclass, names the file
  that called its constructor.
- **Spec** appears when the class names its spec, once, relative to its repo:
  `static spec = 'doc/modules/AFIFO/AFIFO-spec.md'`. Only the class's own spec counts: a subclass
  that doesn't set one gets no Spec line. A spec that doesn't exist throws, so the next generation
  catches a spec that was moved or renamed.

The file header holds no commit hash, date or absolute path. Every machine and every run writes
the same file, so generated files compare byte for byte, as the `rtl/main` branch needs (#238).
The constructor's parameters are in the module's Parameters comment block, inside the module.

Nothing is wrapped in a Verilator waiver. A module that needs one writes it into its own body,
as narrow as it can be and with a comment saying why (SV guide LINT-3): FIR's `ignoreInputs()`
waives `UNUSEDSIGNAL` on one signal.

### One definition per name

Definitions are deduplicated **by name**: the first instance with a given module name, or
interface type name, writes the file, and later ones are only instantiated and included. That
is safe because a name is one definition: elaboration has checked that every module with the
name is the same class with the same parameter values, and every interface too (§2, "One name,
one definition"). Where emission drops a later object, it checks it against the first again:

- a `Module` or `Interface` built directly, not through a class, must write the same SV as the
  first, since its parameters don't describe it;
- any other must still be the same class with the same parameter values, in case they changed
  after elaboration's check.

Either failure throws `writeSystemVerilogFiles: two different modules are named <name>: ...` (or
`interfaces`), naming where each sits.

The check covers one call: the design that one top reaches. Separate calls into one directory
aren't compared with each other. Emit a DUT and then a testbench that instantiates it, and the
second call writes the DUT's files again with the same text. But two designs that each have a
different module of one name, written by two calls into one directory, leave the second's file
in place of the first's. Files already in `outDir` that a call doesn't write are left in place.

Names become file names and macro names, so emission throws, naming the modules involved, when a
generated name isn't a legal SystemVerilog identifier, or when two files' names differ only in
case (one file on macOS and Windows). It generates every file before it writes any, so a call
that throws writes nothing.

### Building the files: `USE_INCLUDES`

The guard lets a file be reached more than once, from two parents or from the command line as
well, and still define its module once. `USE_INCLUDES` picks how a build finds the files:

- **With it**, name only the top file and let the includes find the rest:
  `verilator --lint-only +define+USE_INCLUDES +incdir+<outDir> <outDir>/top.sv`. This is how
  TSSV's own tests, lint scripts and `verilatorTB/` targets build generated SV.
- **Without it**, name every file, on the command line or in a filelist, using the returned
  paths.

SV written by hand that instantiates a generated design, such as a test's lint wrapper or
testbench, uses the same layout: its file includes the design's top file under `USE_INCLUDES`
(`ts/test/models/guardSV.ts`), so it is built the same way. `scripts/lint-sv.sh` and
`npm run check:generated-sv` lint each file under `sv-examples/` that no other file includes,
with `USE_INCLUDES` defined, and again with each set of views it reaches (§9). `ts/test/test_perModuleFiles.ts` lints the files with Verilator
both ways, and with both at once so that every file is reached twice.

**Imported SV** (§8) isn't a generated file, so it never gets a `DEF__` guard. Each file an
import reads is written once, untouched, under its own name, inside its `SVIMPORT__` guard and
nothing else. A module that instantiates an imported one includes all of that import's files, in
order.

### Checking each module against the SV guide

Before a module's SV joins the output, it's checked against the SV guide's rules on always blocks
(`ts/src/core/ModuleCheck.ts`). `verible-verilog-syntax` parses the module once, and
`ts/src/core/ModuleBody.ts` reads its syntax tree: each always block's kind, event control,
assignments and locals, and the module's continuous assignments and declarations. Every always
block is checked the same way, whether a builder or raw SV wrote it, so the builders don't check
their own blocks. A syntax error, or any broken rule, throws. The error lists every violation in
the module, each with the block's header, such as `always_ff @(posedge clk) begin : q_reg`. A
syntax error gives the line and column in the module's unformatted SV, and quotes the line. The
check isn't part of formatting, so it throws even under `failOnFormatError: false` or with the
formatter off.

The SV alone can't tell a sync reset from an enable, or an async reset from a second clock, so the
check also reads the module's signal table: which signals are resets (`isReset`), of which kind,
and which are constants, and which submodule ports are resets, and the module's reset waivers
("Reset waivers", below). The rules it enforces, COMB-2, COMB-3, SEQ-1, SEQ-4, SEQ-5, SEQ-6,
RST-2, RST-4 and RST-5, are listed in the JSDoc of
[`writeSystemVerilogFiles()`](../reference/Base.md#writesystemverilogfiles). What it can't see, review still covers
(each rule's `reason` in `doc/rtl-style/sv-style/rules.json`): a reset not marked `isReset`, a
reset branch under a `case`, and resets generated in imported SV or carried in an interface.

RST-5 follows the members of a signal of an interface's type (§4), of the module or of one of its
interfaces. A flop that is a member of a reset register is reset, as before. A register is also
reset when the reset branch writes members of the same signal that together take every bit of it,
by its type: every field of a struct, or one member of a union, since each member takes all of a
union's bits. So a struct register reset field by field, to give an enum field a member's name,
and written whole after that, passes, and so does a union reset through one member and written
through another. Reset waivers that name members cover a register the same way, and together with
the resets: a struct passes if each of its fields is reset or waived. A waiver that names only bits
that a reset covers is refused, as one that names no unreset flop is.

Each module is checked as it's emitted, submodules first, and SV imported with
`addSystemVerilogSubmodule()` isn't checked: TSSV didn't generate it.

### Port contracts

A module can promise that it has no combinational path from one of its inputs to one of its
outputs: every path between them goes through a flop. A skid buffer, for example, promises that
its `in.ready` doesn't follow `out.ready` within a cycle. The module declares the promise once its
ports exist:

```typescript
this.addNoCombinationalPathContract('out.ready', 'in.ready')
```

Each end names one bit: a one-bit port (`in_ready`), a one-bit signal of an interface port
(`in.ready`), or one bit of a wider one (`ready_bus[2]`, `out.ready_bus[2]`). A promise about a
whole vector is one contract per bit. The call throws, naming the module and the contract, if
`from` isn't one bit of an input or `to` one bit of an output. The module's SV names its contracts
in a `// Port contracts` comment block after the `// Parameters` block, one line per contract, as
`// no combinational path from out.ready to in.ready`.

**How it's checked.** Verilator doesn't report a path from an input to an output, but it does
report a combinational loop (`UNOPTFLAT`). So for a module with contracts, emission also writes
`<outDir>/<name>.contracts.json`, which holds wrappers that instantiate the module:

- the open wrapper, with every port brought out, as a lint wrapper does;
- one per contract, which ties `to` back into `from`, so any path through the module becomes a
  loop.

`scripts/check-port-contracts.mjs` (`npm run check:port-contracts`) finds every such file under
the directories it's given, `sv-examples/` by default, and lints each wrapper with
`verilator --lint-only -Wall`. A contract fails when its wrapper has a loop and the open wrapper
has none, and the failure names it:

```text
FAIL: ReadyPaths_false_true: no combinational path from a_out_ready to a_in_ready: broken: tying the output back into the input makes a combinational loop (ReadyPaths_false_true__contract_0)
```

Only loops count. Other warnings are the business of the module's own lint.

- **A loop inside the module isn't blamed on a contract.** Comparing with the open wrapper, rather
  than reading the loop's path, is what makes this safe: Verilator merges a module's ports into
  the wrapper's nets, so the path it prints can name wrapper lines for a loop that never leaves
  the module. If the open wrapper already has a loop, a contract's loop can't be told apart from
  it, so each contract is reported "not checked", which also fails.
- **One bit of a vector is checked alone.** Verilator 5.052 tracks a vector's bits apart, so
  closing one bit finds a path to that bit only.

The check reads the generated SV, so it covers every configuration a test writes, and a module's
tests need no code of their own for it. A project runs it through its link to TSSV:
`node node_modules/tssv/scripts/check-port-contracts.mjs sv-examples`. Its evidence is
`ts/test/test_checkPortContracts.ts`, on `ts/test/models/ReadyPaths.ts`, a module with registered
and combinational ready paths:
- a contract on each kind;
- the registered path mutated to combinational;
- one bit of a vector;
- a loop inside the module.

The JSON file isn't SV, so it isn't among the paths `writeSystemVerilogFiles()` returns, and a
module without contracts writes nothing new.

A port or interface signal of a type of an interface's package (§4) keeps its type in the
wrappers: `ports()` gives the type's full name, and the wrapper port is declared with it. A
contract names a bit of a typed port as of any other, `kind[1]`. Where the wrapper closes a loop
into a typed input, it casts the bits to the type, `PacketBus_d8::kind_e'({kind_q[0], kind[0]})`,
since an enum takes no plain bits. The tests' lint wrapper (`ts/test/models/lintWrapper.ts`) is
built the same way. `ts/test/test_typedValues.ts` checks contracts on typed ports, kept and
broken.

### Reset waivers

Every flop needs an async reset (SV guide RST-5). The check on each module finds every register
a sequential block assigns, and fails on one that no async reset's branch assigns. A sync reset
doesn't count. A flop that needs no reset, such as a memory or a datapath register (RST-3), gets a
waiver, declared next to the register:

```typescript
this.addRegister({ d: 'd', clk: 'clk', en: 'vld_in', q: 'data_q' })
this.addResetWaiver('data_q', 'RST-3: datapath, read only while vld_q is high')
```

- **What a waiver names.** The register as the SV writes it: a variable, or a member of an
  interface or struct (`bus.DATA_RD`). Index and part selects don't count: `mem` covers
  `mem[addr]`. A waiver for a variable covers its members.
- **The SV lists the waivers.** A `// Reset waivers` comment block after the port contracts gives
  one line per waiver, `// data_q: RST-3: datapath, read only while vld_q is high`. So the SV a PR
  shows lists every waiver for review.
- **A waiver must name an unreset flop.** A waiver that names no flop without an async reset
  fails too, so the waivers can't go stale. A module that creates a register only in some
  configurations declares its waiver only in those, for instance in the loop that builds it.
- **Testbenches are exempt.** A module marked with `markTestbench()` (`ts/src/tb/testbench.ts`) is
  simulation-only, so its flops need no reset and it takes no waivers. The check reads the marker,
  a line in the module's SV. A synthesizable harness part, such as `PatternMemory`, is checked.

The check is part of emission, so it runs on every module a test or a project writes. It needs no
command of its own. Its evidence is `ts/test/test_moduleCheck.ts` and the RST-5 checks in
`ts/test/rtl_style/test_rtl_style_builders.ts`.

### Formatting with Verible

Each file's definition is passed through `verible-verilog-format` before its guard is added.
The configuration is a static setting shared by every module:

```typescript
Module.setFormatterConfig({
  engine: 'verible',          // 'verible' | 'internal' | 'off'
  failOnFormatError: true,    // throw on a formatter failure; otherwise warn and return unformatted text
  veriblePath: '/opt/verible/bin/verible-verilog-format',   // default: found on PATH
  veribleFlags: ['--indentation_spaces=2'],
  formatTimeoutMs: 60000      // the default; raise it for very large designs
})
```

- The default is `{ engine: 'verible', failOnFormatError: true }`, so generation fails if
  Verible isn't installed, times out, crashes or finds a syntax error. The thrown message
  carries its diagnostic.
- **A syntax error is a formatter failure.** Left to its defaults, `verible-verilog-format`
  exits 0 on a syntax error and returns its input unformatted. The core passes
  `--failsafe_success=false`, after any `veribleFlags`, so it exits 1 instead. The diagnostic's
  `stderr:` line has Verible's line, column and token, such as
  `<stdin>:12:9: syntax error at token ";"`. The line counts from the start of the top-level
  call's unformatted output, which is the text returned under `failOnFormatError: false`. For
  `writeSystemVerilogFiles()`, it counts from the start of that file's definition, before the
  guard is added. ([#87](https://github.com/TypeScriptSystemVerilog/TSSV/issues/87))
  Few syntax errors get that far, though. The module check above parses each module's SV first,
  and a syntax error there throws whatever `failOnFormatError` says. `addSystemVerilogSubmodule()`
  parses imported SV when it reads the file, and throws on a syntax error there too. That leaves
  the formatter to catch one in an interface definition.
- `setFormatterConfig` **replaces** the whole configuration. Fields you leave out are unset,
  not kept from the default. Leave out `failOnFormatError` and failures become warnings.
- `'internal'` is accepted, but today it does nothing: it skips formatting, as `'off'` does.

## 8. Importing existing SystemVerilog

[`addSystemVerilogSubmodule(instanceName, path, params, bindings, autoBind, options)`](../reference/Base.md#addsystemverilogsubmodule)
instantiates a module from existing SV files. `path` is a path or an array of paths, each an
`.sv` file or a `.f` filelist:

```typescript
this.addSystemVerilogSubmodule('u_ip', '$MY_IP/rtl/my_ip.f', {}, bindings, false, { moduleName: 'my_ip' })
this.addSystemVerilogSubmodule('u_leaf', ['$TSSV_ROOT/rtl/pkg.sv', '$TSSV_ROOT/rtl/leaf.sv'], {}, bindings, false,
  { moduleName: 'leaf' })
```

1. It lists the files (`expandSVFileList()` in [`SVFileList.ts`](../reference/SVFileList.md)).
   Each path's environment variables are expanded, and it must then be absolute (below). A `.f`
   is replaced by the files it names:
   - one path per line, relative to the `.f` file's directory unless it's absolute after its
     variables are expanded; blank lines are skipped
   - `//` and `#` start a comment, on a line of their own or after whitespace
   - a path ending in `.f` is read the same way, recursively; a `.f` that reads itself throws
   - a line starting with `+` or `-` (`+incdir+`, `+define+`, `-v`) throws, naming the file and
     line: the filelist names files, not simulator options

   A file named more than once is read once, where it first appears.
2. It reads each file and runs `verible-verilog-syntax` on it. The parser in
   [`SVModuleHeader.ts`](../reference/SVModuleHeader.md) reads each module's name and port
   directions from the syntax tree. It handles ANSI headers (`input logic [7:0] a,`), where a
   port without a direction inherits the previous one, and non-ANSI headers (`input a;` in the
   module body). A syntax error throws with the file, line and column.
3. It picks the module `options.moduleName` names, from any of the files. `moduleName` is
   required, even when the files declare one module: TSSV never infers it. A name the files
   don't declare throws, listing the modules they do.
4. It builds a stand-in `Module` named after the SV module, with one port for each **bound**
   port. Its direction comes from the module's header. Its width and sign are copied from the
   parent signal bound to it.
5. Each entry in `params` is marked with `setVerilogParameter` and appears as `#(.P(value))` on
   the instance. The overrides aren't part of the module's definition: two imports of one module
   share it if one file declares the module, and any other module of that name in the design
   throws (§2, "One name, one definition").
6. The files are emitted untouched. `writeSystemVerilogFiles()` (§7) writes each file once,
   under its own name, inside one include guard and nothing else:

   ```systemverilog
   `ifndef SVIMPORT__pkg__
   `define SVIMPORT__pkg__
   // pkg.sv, unchanged
   `endif //!SVIMPORT__pkg__
   ```

   The macro is the file's name without its extension, with each character that can't be in a
   macro name made `_`. Two imports often share a file, such as a package, and the files of two
   emissions compiled together can both carry it: the guard defines what it holds once. Two
   different files with the same name and different contents would share a guard, and the
   preprocessor would drop the second, so writing them throws, naming both. The stand-in has no
   SV of its own, so calling `writeSystemVerilogFiles()` on it throws: write the module that
   instantiates it.

What this means in practice:

- **Width and sign aren't checked against the file.** The stand-in's ports are copied from the
  parent signals, so they always match. A mismatch shows up in your simulator or linter, not
  in TSSV.
- **Only bound ports exist.** Ports you don't bind are left unconnected, and `autoBind` has
  nothing to bind. List every port you need.
- **Interface and `ref` ports can't be bound.** Binding one throws. A name that isn't a port of
  the module throws too.
- **Parameter values must be strings, numbers or bigints** (§2): `0`, `0n` and `''` are valid
  overrides; booleans and other types throw.

`IpXactComponent` (`doc/modules/IpXactComponent/IpXactComponent-spec.md`) builds on the same
header parser to wrap an SV module described by an IP-XACT component file. It does check widths:
against the port widths the IP-XACT file gives, not against the SV file.

### Paths: `TSSV_ROOT` and environment variables (#181)

TSSV never resolves a path you give it against the cwd, so what a path names doesn't depend on
where `node` was started. A path to `addSystemVerilogSubmodule()`, and `IpXactComponent`'s
`svFilePath` and `xmlDataPath`, must be absolute once its environment variables are expanded. A
relative one throws. Only a path inside a `.f` may be relative, to the `.f` file's directory.

Node's `fs` doesn't expand variables: `readFileSync('$TSSV_ROOT/x.sv')` looks for a directory
named `$TSSV_ROOT`. TSSV expands them itself, with
[`expandPath()`](../reference/Paths.md#expandpath): `$NAME` and `${NAME}` become the variable's
value, and an unset or empty variable throws. `~`, `$(cmd)`, `${NAME:-default}` and globs aren't
expanded. Call it, or [`absolutePath()`](../reference/Paths.md#absolutepath), on a path with
variables before your own `fs` calls.

[`TSSV_ROOT`](../reference/Paths.md#tssv_root) is the root of the TSSV checkout whose code is
running, and loading TSSV sets `$TSSV_ROOT` to it, for paths, `.f` files and the processes TSSV
starts. [`projectRoot(envVar, import.meta.url)`](../reference/Paths.md#projectroot) gives a
project built on TSSV the same for its own root:

```typescript
export const NOC_ROOT = projectRoot('TSSV_NOC_ROOT', import.meta.url)
```

- **The root follows the code, not the cwd or the environment.** `import.meta.url` is the
  location of the compiled `.js` file that is running. `projectRoot()` walks up from it to the
  nearest `package.json`, so each git worktree, even one nested inside another checkout, finds
  itself. Node resolves symlinks when it loads a module, so TSSV reached through
  `node_modules/tssv` finds its real checkout.
- **A value already in the environment is replaced**, with a warning naming both. An `export
  TSSV_ROOT=...` in a shell profile would otherwise send every worktree, and both sides of
  `scripts/gen-sv --base`, to one checkout. Don't set these variables in a shell profile.
- **Only Node sees them.** They are set in each `node` process, and the processes it starts
  inherit them. The shell that ran `node`, or a Makefile run on its own, doesn't.
- **Record the variable, not its value.** A path that ends up in emitted SV, such as
  `IpXactComponent`'s parameters, which are printed as comments, should be written
  `'$TSSV_ROOT/...'`. An absolute path there differs on every machine.

## 9. Views: RTL that only some builds compile

A module can emit RTL under `` `ifdef ``, so that a build compiles it only when the build defines
a macro: a *view* (#109, #247). A simulation-only check, a vendor's primitive and a
low-latency register path are views. The `add*` calls don't change: a call made inside a view's
scope is in that view, and a module with no view is emitted as §7 says. The reference's
[Views](../reference/Base.md#views) group has an example of each member, with the SV it emits.
The design, and the alternatives that were considered, are in
[`doc/ideas/scoped-views-spike.md`](../ideas/scoped-views-spike.md).

### The API

| Member | What it does |
|---|---|
| [`inView(views, build)`](../reference/Base.md#inview) | Runs `build`; each `add*` call in it is in a scope that any one of `views` selects. Emits `` `ifdef A ``, or `` `ifdef A `` / `` `elsif B `` with the RTL repeated |
| [`views({ A, B, default })`](../reference/Base.md#views-1) | One scope per key, one of which is compiled: `` `ifdef A `` / `` `elsif B `` / `` `else ``. `default` is compiled when no other key is defined, and usually ties off what the others drive |
| [`activeViews`](../reference/Base.md#activeviews) | The conditions of the current scope, outermost first, for framework code such as a harness's `check()` |
| [`Module.defineView(name, { lint })`](../reference/Base.md#defineview) | Declares how a view is checked. A view never declared is linted |
| [`Module.defineBuild(name, views)`](../reference/Base.md#definebuild) | Declares a named build: views that a project defines together |
| [`setNullView({ ties })`](../reference/Base.md#setnullview) | Opts a module into a null view, which `writeSystemVerilogFiles(dir, { nullViewDir })` writes |

A view's name is its macro, so it must be a legal macro name. Ports can't be declared in a view,
since a module's ports are the same in every build: an interface port in a view throws.

### How a view is emitted

- **Layout.** The module's top-level RTL comes first, laid out as §7 says. Then, before
  `endmodule`, comes one region for each `inView()` or `views()` call, in call order. Each branch
  holds its scope's declarations, then its body, its `always_ff` blocks, its instances, and the
  regions of the calls nested in it.
- **Nesting.** A call made inside a view's scope opens its region inside that view's branch, so
  its RTL needs both macros.
- **A list of views** repeats the RTL under `` `ifdef A `` / `` `elsif B ``. SV-2023's
  `` `ifdef (A || B) `` would be shorter, but `verible-verilog-syntax` rejects it.
- **`views()` compiles one branch.** A build that defines two of its keys gets the first. Two
  separate `inView()` calls compile both.
- **Registers.** Each scope keeps its own `always_ff` blocks (§6), so registers from different
  views never share one.

### What a view can see

- **A name declared in a view is used only there**, or in the views nested in it. A use anywhere
  else throws, naming where the name was declared:
  `Leak: signal x is declared in view TSSV_XILINX, so it can't be used outside it (addRegister())`.
  `Expr` and `addBody()` text isn't resolved, so a name in raw text is caught by the lint of each
  view instead (below).
- **Names are unique across a module's views**, even in sibling branches that are never compiled
  together. The module has one table of names, and freeing a name in its sibling branches would
  need a table per scope. So `u_ram` in both branches of one `views()` throws:
  `submodule with instance name u_ram already exists: a name is unique across a module's views,
  even in branches that are never compiled together (doc/framework/concepts.md §9)`. Name each
  branch's instance for its view, such as `u_ram_xilinx` and `u_ram`. A testbench that probes it
  then needs the path of the build it runs.
- **One module name is one definition across views too** (§2). So two files that declare one SV
  module, such as a vendor's `ram` and a behavioral `ram`, can't be imported in two branches of one
  `views()` call, although no build compiles both: the second throws
  `two different modules are named ram: ...`. TSSV writes one file per module name, and the name
  check doesn't follow views. Give the two modules different names, such as `ram_xilinx` and
  `ram`.
- **Constants** (`addConstSignal()`, and a `bigint` bound to a submodule port) are shared:
  - A constant declared in a view moves out to the enclosing scope when that scope uses it too.
  - A sibling view gets a copy of its own, `<name>_v2`: one shared at the top level would be
    unused in a build with neither view, and `-Wall` would fail.
  - A named constant used beside the view that declared it throws.
- **A port that only views use** is unused in a build without them, and `-Wall` fails. Generation
  doesn't catch it; the lint of each view does. Gather the port into an `unused_*` net in the
  `default` branch, as SV-guide code does with any unused input.

### Includes: build with `USE_INCLUDES`

A file that only views reach is included under those views' conditions, and a file that the top
level reaches is included unconditionally. A build that leaves a view's macro undefined never
reads the view's files, so a synthesizable build never reads a simulation-only check.

**A module with views must be built with `USE_INCLUDES`** (§7). Without it, a build names every
file, and `writeSystemVerilogFiles()` returns every path, including the files only a view needs.

### Checks for each view

- **The SV-guide check** (§7) parses the module with `verible-verilog-syntax`, which reads an
  `` `ifdef `` with every macro undefined. So a module with views is checked once with no macro
  defined, then once per set of macros with `` `define `` lines before its text:
  - each branch's set, such as `TSSV_XILINX`, then `TSSV_XILINX` with `TSSV_ULTRASCALE` for a
    nested branch;
  - each named build that defines a view the module uses.

  Two sets that compile the same RTL in the module run once. An error names its set:
  `... (with TSSV_XILINX defined)`, or `... (in build fpga_low_latency: TSSV_XILINX,
  TSSV_LOW_LATENCY defined)`.
- **Unlinted views.** `Module.defineView('TSSV_SIM', { lint: false })` leaves a view out of the
  checks: a set that defines it, a build included, isn't checked or linted. A module that only
  unlinted views reach is written without the SV-guide check, and its file header gets one more
  line, `// tssv: unchecked: only views that aren't linted reach this module`.
  `npm run check:generated-sv` leaves such a file out, as it does an imported file. The same
  module reached from linted RTL is checked. A test harness's simulation-only checks are built on
  this ([testbench.md](testbench.md#simulation-only-checks)).
- **A linted view must pass the SV guide**, SYN-1 included: no `$display` or `initial` in it.
- **Named builds.** `Module.defineBuild('fpga_low_latency', ['TSSV_XILINX',
  'TSSV_LOW_LATENCY'])` declares views that a project builds together, so their combination is
  checked too. Builds are declared for every module, as views are.

### `<name>.views.json` and CI

`writeSystemVerilogFiles()` writes `<outDir>/<name>.views.json` beside each linted module with
views. It lists the sets of macros that the module is checked with, besides none, each named
build's with its name:

```json
{
  "module": "DefineBuildExample",
  "lint": [
    { "defines": ["TSSV_XILINX"] },
    { "defines": ["TSSV_LOW_LATENCY"] },
    { "defines": ["TSSV_XILINX", "TSSV_LOW_LATENCY"], "build": "fpga_low_latency" }
  ]
}
```

(The file itself puts each macro on a line of its own.) `npm run check:generated-sv` and
`npm run lint:sv` lint each unit with no view defined, then once with each set listed by a
module that the unit reaches through its includes (`viewSets()` in
`doc/rtl-style/tools/verilator.mjs`). A finding from a set's run names the set. A project's own
lint scripts need the same reading of `views.json`.

To lint one set by hand:

1. Generate the SV: `node out/test/test_<Name>.js`.
2. Read the module's sets: `cat sv-examples/<dir>/<Module>.views.json`.
3. Lint the top with one set, here `TSSV_XILINX`:

   ```bash
   verilator --lint-only -Wall doc/rtl-style/sv-style/common_waivers.vlt \
     --top-module <Top> +define+USE_INCLUDES +define+TSSV_XILINX \
     +incdir+sv-examples/<dir> sv-examples/<dir>/<Top>.sv
   ```

### The null view

A *null view* is a stub of a whole module: the same ports and `DEF__<name>__` guard, each output
tied to a constant and the inputs gathered into `unused_inputs`, and nothing below it. A module
opts in with `setNullView({ ties })`. `writeSystemVerilogFiles(dir, { nullViewDir })` writes the
stub of each opted-in module it reaches to `<nullViewDir>/<name>.sv`, beside the generated files
in `dir`. The stub has the file header of §7.

- **Interface ports.** The stub declares an interface port as the module does, and treats its
  signals by its modport: outputs are tied, inputs and inouts gathered. A tie names an interface
  output as `<port>.<signal>`. The stub includes its interfaces' files under `USE_INCLUDES`, and
  they are in `dir`. So such a stub can't be linted on its own: lint it through a build that
  reads it, with `dir` on the include path. `ts/test/test_views.ts` writes a filelist for CI
  that does (`writeLintFilelist()`, `ts/test/models/lintFilelist.ts`).
- **No parameters.** The stub has no parameter comment and no localparams (§2): it stands for a
  module that isn't there.
- **Typed outputs.** A tie on an output of a type of an interface's package is a value its type
  takes (§4): an enum output is tied to a member's full name, and a struct or union output only
  to `'0`. Another tie throws, from `setNullView()` for a port and when the stub is written for
  an interface signal.
- **How a build picks the stub up**, in place of the module and everything below it:
  - **The include path:** `+define+USE_INCLUDES +incdir+<nullViewDir> +incdir+<dir> <dir>/<top>.sv`.
    The parent's `` `include "<name>.sv" `` finds the stub first. The reverse order picks the real
    module, so the order is what selects.
  - **Reading it first:** name `<nullViewDir>/<name>.sv` before the other files, with or without
    `USE_INCLUDES`. Its guard makes the real file's definition empty. Without `USE_INCLUDES` the
    build still reads the files below the module, but nothing instantiates them.
- **Tools.** `ts/test/test_views.ts` checks both routes with Verilator 5.052, for plain and
  interface ports. Vivado is unchecked: its `` `include `` search order decides whether the
  include path route works there (#252).

## Where to go next

| To | Read |
|---|---|
| Look up a method's signature and parameters | [`doc/reference/`](../reference/README.md) |
| Follow one module from TypeScript to simulation | [`doc/tutorials/fir.md`](../tutorials/fir.md) |
| Generate a memory-mapped register block | [registers.md](registers.md) |
| Add an interface class | [adding-an-interface.md](../interfaces/adding-an-interface.md) |
| Write the SV text that `add*Always()` and `addBody()` take | [`doc/rtl-style/sv-style/sv-coding-style.md`](../rtl-style/sv-style/sv-coding-style.md) |
| Simulate the output | [simulation.md](simulation.md) |
| Emit RTL that only some builds compile | §9 above, and the reference's [Views](../reference/Base.md#views) group |
