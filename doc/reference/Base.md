[**tssv**](README.md)

***

[tssv](README.md) / Base

# Base

## Classes

### Bits

A bit pattern of a fixed width: a parameter whose localparam is `logic [width-1:0]`, or
`logic signed [width-1:0]` (types-and-blasted-ports spec §4.3). For a value wider than a
`longint`, the type of every other whole number and bigint, or one whose width is part of what it
means, such as an LFSR's seed. A class's parameters interface declares such a parameter as `Bits`,
so the caller makes one: `new Bits(16, 0xace1n)`, or `Bits.from(0xace1n)` for the narrowest.
A derived module name holds its value, as it would a bigint's.

#### Constructors

##### Constructor

```ts
new Bits(
   width, 
   value, 
   opts?
): Bits;
```

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `width` | `number` \| `bigint` | the width in bits, a whole number from 1 up |
| `value` | `number` \| `bigint` | the value, which fits in `width` bits, as two's complement if `opts.signed` |
| `opts?` | \{ `signed?`: `boolean`; \} | - |
| `opts.signed?` | `boolean` | write it as `logic signed [width-1:0]`; default false |

###### Returns

[`Bits`](#bits)

###### Throws

`Bits: ...` for a width that isn't a whole number from 1 up, or a value that isn't
whole or doesn't fit

#### Properties

| Property | Modifier | Type | Description |
| ------ | ------ | ------ | ------ |
| <a id="width"></a> `width` | `readonly` | `number` | the width in bits, 1 or more |
| <a id="value"></a> `value` | `readonly` | `bigint` | the value: 0 to 2^width − 1, or −2^(width−1) to 2^(width−1) − 1 if [Bits.signed](#signed) |
| <a id="signed"></a> `signed` | `readonly` | `boolean` | whether the localparam is `logic signed [width-1:0]` |

#### Methods

##### from()

```ts
static from(value, opts?): Bits;
```

The narrowest `Bits` that holds `value`: its bit length, plus a sign bit if `opts.signed`, and
at least 1. `Bits.from(0xace1n)` is 16 bits wide, and `Bits.from(-5n, { signed: true })` 4.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `value` | `number` \| `bigint` |
| `opts?` | \{ `signed?`: `boolean`; \} |
| `opts.signed?` | `boolean` |

###### Returns

[`Bits`](#bits)

###### Throws

`Bits: ...` for a value that isn't whole, or a negative one without `opts.signed`

##### literal()

```ts
literal(): string;
```

The value as an SV literal of its width: hex for an unsigned one, `16'hace1`, and for a signed
one `16'sh7`, or `-16'sd5` if it is negative. The most negative signed value is written in hex,
`16'sh8000`, since its magnitude doesn't fit the width.

###### Returns

`string`

***

### Sig

container class of a TSSV signal used to pass signals
among add* primtives and submodules to define interconnections

#### Remarks

A `Sig` holds only a name: width and metadata live in the module's `IOs` and `signals`
tables, and two `Sig`s with the same name are the same signal. A builder takes a plain string
wherever it takes a `Sig`, and most return one, to pass to the next call
(`doc/framework/concepts.md` §3).

#### Constructors

##### Constructor

```ts
new Sig(name): Sig;
```

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | `string` | the signal's name in the module |

###### Returns

[`Sig`](#sig)

#### Properties

| Property | Modifier | Type | Description |
| ------ | ------ | ------ | ------ |
| <a id="type-2"></a> `type` | `readonly` | `"Sig"` | always `'Sig'`: tells a `Sig` from an `Expr` |

#### Methods

##### toString()

```ts
toString(): string;
```

###### Returns

`string`

the signal's name, so a `Sig` can go in a template string

***

### Expr

container class of a TSSV expression, or a RHS assignment in the
generated output

#### Constructors

##### Constructor

```ts
new Expr(def, params?): Expr;
```

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `def` | `string` \| ((`p`) => `string`) | the expression's SystemVerilog text, or a function that returns it from `params` |
| `params?` | [`ExprParams`](#exprparams) | the argument `def` is called with, when `def` is a function; default `{}` |

###### Returns

[`Expr`](#expr)

###### Throws

if `params` is given with a string `def`

#### Properties

| Property | Modifier | Type | Description |
| ------ | ------ | ------ | ------ |
| <a id="params"></a> `params` | `public` | [`ExprParams`](#exprparams) \| `null` | the argument a function `def` is called with; `null` for a string `def` |
| <a id="type-3"></a> `type` | `readonly` | `"Expr"` | always `'Expr'`: tells an `Expr` from a `Sig` |

#### Methods

##### toString()

```ts
toString(): string;
```

###### Returns

`string`

the expression's SystemVerilog text: `def`, or `def(params)`

***

### Interface

Interface is a class to define a signal bundle for a standardized
interface.  It wraps the modport functionality of an SV interface
allowing different port views of the signal bundle as well as
just a bundle of wires.   Interfaces simpilfy interface signal binding
by combining all signals into a single bundled bind.

#### Extended by

- [`Memory`](Memory.md#memory)

#### Constructors

##### Constructor

```ts
new Interface(
   name, 
   params?, 
   role?, 
   signals?
): Interface;
```

###### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `name` | `string` | `undefined` | the base name of the SV interface type |
| `params` | [`NamedParameters`](#namedparameters) | `{}` | the parameters, whose values are appended to `name` to name the type. A class that takes a name ([Interface.takesName](#takesname)) may set the whole name with `params.name` |
| `role` | `string` \| `undefined` | `undefined` | the modport the module sees; omit it for a local bundle |
| `signals` | [`Signals`](#signals) | `{}` | the bundle's signals |

###### Returns

[`Interface`](#interface)

###### Throws

`<Class>: got name <name>, but the class takes no name` for a `name` given to a class
that hasn't opted in to one

#### Properties

| Property | Modifier | Type | Description |
| ------ | ------ | ------ | ------ |
| <a id="name-2"></a> `name` | `public` | `string` | the interface's base name; [Interface.interfaceName](#interfacename-1) appends the parameter values |
| <a id="params-1"></a> `params` | `public` | [`NamedParameters`](#namedparameters) | the parameters; their values, or a `name` among them, name the SV interface type |
| <a id="signals-1"></a> `signals` | `public` | [`Signals`](#signals) | the bundle's signals, by name |
| <a id="role"></a> `role?` | `public` | `string` | the modport a module sees, which makes the instance a port of that module. An instance without a role is a local bundle: a signal of the module, not a port |
| <a id="modports"></a> `modports?` | `public` | `Record`\<`string`, `Record`\<`string`, [`PortDirection`](#portdirection)\>\> | each modport's signals and their directions, by modport name |
| <a id="spec"></a> `spec?` | `static` | `string` | The path of this class's spec, relative to its repo, for the Spec line in its generated file's file header. Set it as on a module class ([Module.spec](#spec-1)). |
| <a id="takesname"></a> `takesName?` | `static` | `boolean` | Opts the class in to a `name` in its parameters, which is then the SV interface's name as given ([Interface.interfaceName](#interfacename-1)). Set it as on a module class ([Module.takesName](#takesname-1)), with parameters that extend [NamedParameters](#namedparameters). A subclass inherits it. `Interface` used directly takes a `name` too. |
| <a id="localparams"></a> `localparams?` | `static` | [`LocalparamRequest`](#localparamrequest) | The parameters the class writes as constants in its package beyond the default, and those it leaves out, as [Module.localparams](#localparams-1) does for a module's localparams (types-and-blasted-ports spec §4.3). By default each parameter whose value is a whole number or a bigint is written as a `longint`, a [Bits](#bits) as `logic [width-1:0]`, and a boolean as `bit`, and no other; `name` never is. A subclass inherits it. |

#### Accessors

##### types

###### Get Signature

```ts
get types(): Readonly<Record<string, SVType>>;
```

The types of the interface's package, by name, in the order [Interface.addType](#addtype) added
them (types-and-blasted-ports spec §4.4). A module types a port or signal with one, as
`{ type: bus.types.word_t }`.

The types are kept outside the object, so a copy of it made with `Object.assign()` has none.

###### Returns

`Readonly`\<`Record`\<`string`, [`SVType`](Types.md#abstract-svtype)\>\>

#### Methods

##### interfaceName()

```ts
interfaceName(): string;
```

The interface's expanded name: `params.name` if it is set, which only a class that takes a
name allows ([Interface.takesName](#takesname)); otherwise `name`, then each other parameter value,
joined with `_`. It names the interface's file, `<name>.sv`, and the package in it, if the
interface has constants or types to put there ([Interface.packageNames](#packagenames)); the SV
interface in that file is [Interface.svInterfaceName](#svinterfacename). Two instances bind only if their
names match, so two `Memory` instances with different `DATA_WIDTH`s are different types. Two
interfaces in one design may share a name only if they are the same class with the same
parameter values ([Module.addInterface](#addinterface)).

###### Returns

`string`

the expanded name, e.g. `memory_bidi_32_32`

##### svInterfaceName()

```ts
svInterfaceName(): string;
```

The SV interface's name, [Interface.interfaceName](#interfacename-1) followed by `_intf`. Every place
TSSV writes the SV interface uses it: an interface port (`memory_bidi_32_32_intf.inward regs`),
a local bundle (`memory_bidi_32_32_intf w ();`) and the interface's definition. The package
in the same file, if there is one, keeps the expanded name, so the two names differ, as
Verilator requires. An interface with no package keeps the `_intf` name too, so the name
doesn't change when a later parameter or type adds a package.

###### Returns

`string`

the SV interface's name, e.g. `memory_bidi_32_32_intf`

##### addType()

```ts
addType<T>(type): T;
```

Adds a type to the interface's package: an enum, a packed struct or a packed union
(types-and-blasted-ports spec §4.4). The constructor adds each, after `super()` and after the
types of this interface that it uses, as `const kind = this.addType(new Enum(...))`. The type
is then linked to this interface: TSSV writes it in this interface's package, after the
constants and in the order added, names it `<package>::<type>` everywhere else, and includes
this interface's file wherever it is used. A type may use a type of another interface's
package, which needs no adding here; that package's file comes first, and this one's includes
it. A subclass adds its own types after its base class's constructor has added the inherited
ones, and its types may use them.

A `PackedUnion` pads a narrower struct member when it is built, so build such a union before
you add the struct.

###### Type Parameters

| Type Parameter |
| ------ |
| `T` *extends* [`SVType`](Types.md#abstract-svtype) |

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `type` | `T` | the type |

###### Returns

`T`

the type, for the types and signals that use it

###### Throws

`<interface>: addType(<type>): ...` for a value that isn't an `Enum`, a `PackedStruct`
or a `PackedUnion`, a type already added here or that belongs to another interface or a module,
a type that uses one that belongs to no interface yet or that belongs to a module, or a name
that the package already declares, as a type or an enum member

###### Example

**A package with two types, the second using the first**

```ts
// A packet bus. Its package, PacketBus_d<dataWidth>, holds dataWidth as a constant, and the types
// kind_e and head_t
class PacketBus extends Interface {
  static takesName = true // it builds its own name, PacketBus_d8, not PacketBus_8
  constructor (params: PacketBus_Parameters = {}, role: 'source' | 'sink' | undefined = undefined) {
    const dataWidth = params.dataWidth ?? 8
    super('PacketBus', { name: `PacketBus_d${dataWidth}`, dataWidth }, role)
    // each type is added after the types it uses
    const kind = this.addType(new Enum('kind_e', 2, { READ: 0, WRITE: 1 }))
    const head = this.addType(new PackedStruct('head_t', [
      { name: 'kind', type: kind }, // the first field is the most significant
      { name: 'dest', width: 4 },
      { name: 'len', width: 6 }
    ]))
    this.signals = { head: { type: head }, data: { width: dataWidth }, valid: {} }
    this.modports = {
      source: { head: 'output', data: 'output', valid: 'output' },
      sink: { head: 'input', data: 'input', valid: 'input' }
    }
  }
}
```

##### packageDependencies()

```ts
packageDependencies(): Interface[];
```

The other interfaces whose packages this one's types and signals use, each once: the files
this interface's file includes, which come before it in the compile order

###### Returns

[`Interface`](#interface)[]

the interfaces, in the order their types are first used

##### packageNames()

```ts
packageNames(): Set<string>;
```

The names the interface's package declares: its constants, its types, and their enum members.
None if the interface has no constants and no types, and then it writes no package
(types-and-blasted-ports spec §4.1).

###### Returns

`Set`\<`string`\>

###### Throws

`<interface>: parameter <name> ...` for a constant that can't be written
([Interface.localparams](#localparams))

***

### Module

The Module class is the base class for all TSSV modules.

#### Remarks

A module class extends `Module`, calls `super(params, IOs?, signals?, body?)` in its
constructor, then describes its logic with the `add*()` builders below. Each builder checks
its arguments and records the result; [Module.writeSystemVerilogFiles](#writesystemverilogfiles) emits the SV
(`doc/framework/concepts.md` §1).

`P` is the class's parameters type: one that extends [TSSVParameters](#tssvparameters), or
[NamedParameters](#namedparameters) for a class that takes a name ([Module.takesName](#takesname-1)).

#### Extended by

- [`RegisterBlock`](Registers.md#registerblock)

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| `P` *extends* [`NamedParameters`](#namedparameters) | [`NamedParameters`](#namedparameters) |
| `IO` *extends* [`IOSignals`](#iosignals) | [`IOSignals`](#iosignals) |

#### Signals and ports

##### addInterface()

```ts
addInterface(instanceName, _interface): Interface;
```

adds an interface signal bundle

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `instanceName` | `string` | the name for this instance of the signal bundle |
| `_interface` | [`Interface`](#interface) | the type of interface to add |

###### Returns

[`Interface`](#interface)

the resulting interface for connecting to modules and add* primitives

###### Remarks

An instance with a role is an interface port: the module header gets
`<svInterfaceName()>.<role> <instanceName>`. One without a role is a local bundle, declared
in the module as `<svInterfaceName()> <instanceName> ()`, for connecting two submodules
(`doc/framework/concepts.md` §4). Logic refers to a member as `<instanceName>.<SIGNAL>`.

###### Throws

`<instanceName> interface already exists` if the module already has an interface of that name

###### Throws

`<module>.<instanceName>: interface <name> declares no signals, so it has no SV
interface ...` for an interface with no signals, with a role or without: its file holds no
`<svInterfaceName()>` to declare (types-and-blasted-ports spec §4.1). A module uses such an
interface's types and constants through [usePackage](#usepackage)

###### Throws

`two different interfaces are named <name>: ...` if the module, or a module above or
below it, already has an interface of that SV name that is another class or has other
parameter values, or uses other types. One name is one definition, so two interfaces in one
design may share a name only if they are the same class with the same parameter values, and
use the same types (`doc/framework/concepts.md` §2). The message names both classes, both
parameter sets, or the first type that differs, and where each sits, as a path of instance
names from the module where they meet

###### Example

**An inward Memory port**

```ts
// With a role ('inward'), the instance is a port of the module
m.addInterface('regs', new Memory({ DATA_WIDTH: 32, ADDR_WIDTH: 32 }, 'inward'))
// Logic names a member as <instance>.<SIGNAL>
m.addAssign({ in: new Expr('regs.ADDR'), out: 'addr' })
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addInterface.ts
`ifndef DEF__InterfaceExample__
`define DEF__InterfaceExample__
`ifdef USE_INCLUDES
`include "memory_bidi_32_32.sv"
`endif //USE_INCLUDES

module InterfaceExample (
    output logic [31:0] addr,
    memory_bidi_32_32_intf.inward regs
);

  assign addr = regs.ADDR;

endmodule

`endif //!DEF__InterfaceExample__
```

##### usePackage()

```ts
usePackage(intf): PackageRef;
```

Declares that this module's own text, in [addBody](#addbody) or an [Expr](#expr), names the package
of `intf`: one of its constants, types or enum members (types-and-blasted-ports spec §5.2).
TSSV can't read the text it passes on, so the module says which packages it names. Its file
then includes the interface's file, whether or not the module has an instance of it.

The helper's `ref(name)` writes a name in full, `<package>::<name>`, and throws on a name the
package doesn't hold, so a misspelt name fails when the module is built. A module that names a
package without declaring it, or without an instance of it, fails at
[writeSystemVerilogFiles](#writesystemverilogfiles).
An interface with no constants and no types writes no package
([Interface.packageNames](#packagenames)), so there is nothing to name, and the call throws.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `intf` | [`Interface`](#interface) | an object of the interface whose package the text names |

###### Returns

[`PackageRef`](#packageref)

the helper, whose `ref(name)` returns `<package>::<name>`

###### Throws

`<module>: usePackage(<name>): interface <name> has no constants or types, so it writes
no package` for an interface that writes none

###### Throws

from `ref(name)`: `<module>: package <package> holds no <name>; ...` for a name that
isn't one of the package's constants, types or enum members

###### Throws

`two different interfaces are named <name>: ...` as [addInterface](#addinterface) does

###### Example

**An interface's package, used with no instance**

The interface, whose package holds a constant and two types:

```ts
// A packet bus. Its package, PacketBus_d<dataWidth>, holds dataWidth as a constant, and the types
// kind_e and head_t
class PacketBus extends Interface {
  static takesName = true // it builds its own name, PacketBus_d8, not PacketBus_8
  constructor (params: PacketBus_Parameters = {}, role: 'source' | 'sink' | undefined = undefined) {
    const dataWidth = params.dataWidth ?? 8
    super('PacketBus', { name: `PacketBus_d${dataWidth}`, dataWidth }, role)
    // each type is added after the types it uses
    const kind = this.addType(new Enum('kind_e', 2, { READ: 0, WRITE: 1 }))
    const head = this.addType(new PackedStruct('head_t', [
      { name: 'kind', type: kind }, // the first field is the most significant
      { name: 'dest', width: 4 },
      { name: 'len', width: 6 }
    ]))
    this.signals = { head: { type: head }, data: { width: dataWidth }, valid: {} }
    this.modports = {
      source: { head: 'output', data: 'output', valid: 'output' },
      sink: { head: 'input', data: 'input', valid: 'input' }
    }
  }
}
```

A module that types a port with one of them and names the package in its own text:

```ts
const bus = new PacketBus({ dataWidth: 8 }) // no addInterface(): only its package is used
const m = new Module({ name: 'PackageExample' }, {
  head: { direction: 'input', type: bus.types.head_t }, // input PacketBus_d8::head_t head
  dest: { direction: 'output', width: 4 },
  is_write: { direction: 'output' },
  last: { direction: 'output' }
})
// The module's text names the package's enum member and constant, so it declares the package
const p = m.usePackage(bus)
m.addAssign({ in: new Expr('head.dest'), out: 'dest' })
m.addAssign({ in: new Expr(`head.kind == ${p.ref('WRITE')}`), out: 'is_write' })
m.addAssign({ in: new Expr(`head.len == 6'(${p.ref('dataWidth')} - 1)`), out: 'last' })
```

The interface's file, PacketBus_d8.sv, with the package and the SV interface:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: PacketBus, tssv ts/doc-examples/core/usePackage.ts
`ifndef DEF__PacketBus_d8__
`define DEF__PacketBus_d8__

// ------------------------------------------------------------------
// Parameters
// ------------------------------------------------------------------
// dataWidth = 8
// ------------------------------------------------------------------
/* verilator lint_off TIMESCALEMOD */  // a package has no timescale; Verilator flags one compiled before a file that sets one (LINT-3)
package PacketBus_d8;
  /* verilator lint_off UNUSEDPARAM */  // the parameters, for text that may name only some (LINT-3)
  localparam longint dataWidth = 8;
  /* verilator lint_on UNUSEDPARAM */

  typedef enum logic [1:0] {
    READ  = 2'd0,
    WRITE = 2'd1
  } kind_e;

  typedef struct packed {
    kind_e kind;
    logic [3:0] dest;
    logic [5:0] len;
  } head_t;
endpackage
/* verilator lint_on TIMESCALEMOD */

/* verilator lint_off DECLFILENAME */  // the file is named after the package; the SV interface shares it (LINT-3)
interface PacketBus_d8_intf;

  PacketBus_d8::head_t head;
  logic [7:0] data;
  logic valid;

  modport source(output head, output data, output valid);

  modport sink(input head, input data, input valid);

endinterface
/* verilator lint_on DECLFILENAME */

`endif //!DEF__PacketBus_d8__
```

The module's file, PackageExample.sv, which includes it:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/usePackage.ts
`ifndef DEF__PackageExample__
`define DEF__PackageExample__
`ifdef USE_INCLUDES
`include "PacketBus_d8.sv"
`endif //USE_INCLUDES

module PackageExample (
    input PacketBus_d8::head_t head,
    output logic [3:0] dest,
    output logic is_write,
    output logic last
);

  assign dest = head.dest;
  assign is_write = head.kind == PacketBus_d8::WRITE;
  assign last = head.len == 6'(PacketBus_d8::dataWidth - 1);

endmodule

`endif //!DEF__PackageExample__
```

##### types

###### Get Signature

```ts
get types(): Readonly<Record<string, SVType>>;
```

The module's own types, by name, in the order [Module.addType](#addtype-1) added them. Only the
module's own signals, constants and text use them.

###### Returns

`Readonly`\<`Record`\<`string`, [`SVType`](Types.md#abstract-svtype)\>\>

##### addType()

```ts
addType<T>(type): T;
```

Adds a type that only this module's own logic uses, such as a state machine's state enum: an
enum, a packed struct or a packed union (TSSV guide MOD-7). It is written as a `typedef` in
the module, after the localparams and before the signals, in the order added, and named bare:
`state_e`, and an enum's members as `IDLE`. The constructor adds each after the types of this
module that it uses. It may use an interface's types, which need no adding here, and the
module's file then includes that interface's file. The module's signals and constants take
the type as their `type`, and its text names it bare. Everything TSSV does with an interface's
type works on it: registers and their resets by member name, a mux's cast X default, typed
constants ([addConstSignal](#addconstsignal)), the reset checks, and `pack()` and `unpack()` in tests.

A port, an interface's signal or another module can't use it, since no other module can name
it: declare a type that they use with an interface's [Interface.addType](#addtype) instead. Name a
constant for the module's text with [addConstSignal](#addconstsignal), and never write a `typedef` or a
`localparam` in the module's text.

###### Type Parameters

| Type Parameter |
| ------ |
| `T` *extends* [`SVType`](Types.md#abstract-svtype) |

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `type` | `T` | the type |

###### Returns

`T`

the type, for the signals and types that use it

###### Throws

`<module>: addType(<type>): ...` as [Interface.addType](#addtype) does, and for a type that
uses another module's

###### Throws

at [writeSystemVerilogFiles](#writesystemverilogfiles): `<module>: <type or enum member> and <a port, a
signal, ...> share the name <name>, ...` for a type or enum member named as a port, a signal,
or an interface or submodule instance; `<module>: parameter <name> is also the name of ...`
for a localparam named as one; and `<module>: port <name> has type <type>, which belongs to
module <module>: ...` for a port of a module's type, and so for an interface's signal or
another module's signal

###### Example

**A state machine's state type**

```ts
const state = m.addType(new Enum('state_e', 2, { IDLE: 0, RUN: 1, DRAIN: 2 }))
m.addSignal('state_q', { type: state })
m.addSignal('state_nxt', { type: state })
m.addCombAlways({ outputs: ['state_nxt'] }, `
  begin : next_state
    state_nxt = state_q;
    case (state_q)
      IDLE: if (go) state_nxt = RUN;
      RUN: if (done) state_nxt = DRAIN;
      default: state_nxt = IDLE;
    endcase
  end`)
m.addRegister({ d: 'state_nxt', q: 'state_q', clk: 'clk', reset: 'rst_n' }) // resets to IDLE
m.addAssign({ in: new Expr('state_q != IDLE'), out: 'busy' })
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addType.ts
`ifndef DEF__TypeExample__
`define DEF__TypeExample__

module TypeExample (
    input  logic clk,
    input  logic rst_n,
    input  logic go,
    input  logic done,
    output logic busy
);
  typedef enum logic [1:0] {
    IDLE  = 2'd0,
    RUN   = 2'd1,
    DRAIN = 2'd2
  } state_e;
  state_e state_q;
  state_e state_nxt;

  always_comb begin : next_state
    state_nxt = state_q;
    case (state_q)
      IDLE: if (go) state_nxt = RUN;
      RUN: if (done) state_nxt = DRAIN;
      default: state_nxt = IDLE;
    endcase
  end
  assign busy = state_q != IDLE;

  always_ff @(posedge clk or negedge rst_n)
    if (!rst_n) begin
      state_q <= IDLE;
    end else begin
      state_q <= state_nxt;
    end

endmodule

`endif //!DEF__TypeExample__
```

##### setNoInterfacePorts()

```ts
setNoInterfacePorts(): void;
```

Writes every interface port of this module as plain ports (types-and-blasted-ports spec §7),
for a flow that can't take an interface port at a module's boundary: a module synthesized on
its own, a Verilator top, or a tool that reads only plain ports.

Each interface port `<port>`, with role `r`, becomes one plain port `<port>_<member>` per
member that `r`'s modport lists, with the member's type and its direction in that modport. A
member of a type of an interface's package stays one port, of that type. Inside, TSSV declares
a local instance of the interface named `<port>`, and writes one assign per member: into the
instance for an input, out of it for an output. So the module's own text, its bindings, its
reset waivers and its port contracts keep naming `<port>.<member>`. A clock or reset member
keeps its `isClock` or `isReset`, so the builders and the reset checks treat
`<port>.<member>` as one.

A class calls it in its constructor, for every object of the class, or the code that builds
an object calls it for that one object. It must come before anything reads the module's
ports: [addSubmodule](#addsubmodule) adding the module to a parent, [ports](#ports), or
[writeSystemVerilogFiles](#writesystemverilogfiles). It can't be turned off.

A parent binds such a port as it binds any interface port, `{ regs: 'bus' }`, and its
instance writes the binding one connection per member, `.regs_<member>(bus.<member>)`, to
the members of its interface `bus`: a local instance or its own interface port. The
parent's own text, and its bindings to modules without the setting, don't change. A parent
that leaves such a port unbound, with `autoBind` off, writes each input member tied to 0 and
each output member open, `.<port>_<member>()`, in its instance.

TSSV writes a module once per name, and the setting is not part of the name, so two module
objects of one name must agree on it: [addSubmodule](#addsubmodule) throws when it joins two that don't.

###### Returns

`void`

###### Throws

`<module>: setNoInterfacePorts() after the module's ports were read ...` once
something has read them

###### Example

**A memory server with plain ports, in a parent**

```ts
// A read-only memory bus, seen from the memory's side: ADDR and RE are inputs, DATA_RD and READY
// outputs. The module's text names mem.<member>, with or without the setting
const server = new Module({ name: 'PlainPortServer' }, { clk: CLK, rst_b: RST })
server.addInterface('mem', new Memory({ type: 'rd_only' }, 'inward'))
server.addRegister({ d: 'mem.ADDR', clk: 'clk', reset: 'rst_b', en: 'mem.RE', q: 'mem.DATA_RD' })
server.addAssign({ in: new Expr("1'b1"), out: 'mem.READY' })
// Its ports become mem_ADDR, mem_RE, mem_DATA_RD and mem_READY
server.setNoInterfacePorts()

// The parent binds mem as any interface port, and its instance connects it member by member
const top = new Module({ name: 'PlainPortTop' }, {
  clk: CLK,
  rst_b: RST,
  addr: { direction: 'input', width: 32 },
  re: { direction: 'input' },
  data: { direction: 'output', width: 32 },
  ready: { direction: 'output' }
})
top.addInterface('bus', new Memory({ type: 'rd_only' }))
top.addSubmodule('u_server', server, { mem: 'bus' })
```

The server's file, PlainPortServer.sv, with the plain ports and the local instance:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/setNoInterfacePorts.ts
`ifndef DEF__PlainPortServer__
`define DEF__PlainPortServer__
`ifdef USE_INCLUDES
`include "memory_rd_only_32_32.sv"
`endif //USE_INCLUDES

module PlainPortServer (
    input logic clk,
    input logic rst_b,
    input logic [31:0] mem_ADDR,
    output logic [31:0] mem_DATA_RD,
    input logic mem_RE,
    output logic mem_READY
);
  memory_rd_only_32_32_intf mem ();
  // noInterfacePorts: each interface port's members, into or out of its local instance
  assign mem.ADDR = mem_ADDR;
  assign mem_DATA_RD = mem.DATA_RD;
  assign mem.RE = mem_RE;
  assign mem_READY = mem.READY;

  assign mem.READY = 1'b1;

  always_ff @(posedge clk or negedge rst_b)
    if (!rst_b) begin
      mem.DATA_RD <= '0;
    end else if (mem.RE) begin
      mem.DATA_RD <= mem.ADDR;
    end

endmodule

`endif //!DEF__PlainPortServer__
```

The parent's file, PlainPortTop.sv, with the binding member by member:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/setNoInterfacePorts.ts
`ifndef DEF__PlainPortTop__
`define DEF__PlainPortTop__
`ifdef USE_INCLUDES
`include "memory_rd_only_32_32.sv"
`include "PlainPortServer.sv"
`endif //USE_INCLUDES

module PlainPortTop (
    input logic clk,
    input logic rst_b,
    input logic [31:0] addr,
    input logic re,
    output logic [31:0] data,
    output logic ready
);
  memory_rd_only_32_32_intf bus ();

  assign bus.ADDR = addr;
  assign bus.RE = re;
  assign data = bus.DATA_RD;
  assign ready = bus.READY;

  PlainPortServer u_server (
      .mem_ADDR(bus.ADDR),
      .mem_DATA_RD(bus.DATA_RD),
      .mem_RE(bus.RE),
      .mem_READY(bus.READY),
      .clk(clk),
      .rst_b(rst_b)
  );

endmodule

`endif //!DEF__PlainPortTop__
```

##### noInterfacePorts

###### Get Signature

```ts
get noInterfacePorts(): boolean;
```

Whether [setNoInterfacePorts](#setnointerfaceports) is on, so that the module writes its interface ports as
plain ports

###### Returns

`boolean`

##### ports()

```ts
ports(): ModulePorts;
```

This module's ports as seen from outside: its plain ports, in declaration order, then each
interface port with the signals of its modport, in the modport's order. A local interface
bundle (one without a role) is not a port. Wrappers that bring every port out, such as a
port contract's and the tests' lint wrappers (`ts/test/models/lintWrapper.ts`), are built from it.

With [setNoInterfacePorts](#setnointerfaceports), each interface port is its plain ports, `<port>_<member>`,
after the module's own, and `blasted` says which interface port each came from. Reading the
ports fixes them, so `setNoInterfacePorts()` can't come after it.

###### Returns

[`ModulePorts`](PortContract.md#moduleports)

the ports, each with its direction, width and signedness, and the full name of the
type of a port or signal of a type of an interface's package

###### Throws

`<module>.<port>: no modport <role>` if an interface port's role names no modport

###### Throws

as [setNoInterfacePorts](#setnointerfaceports)'s ports do, for a name that clashes

##### signalWidth()

```ts
signalWidth(path): number;
```

The width of a signal or plain port of this module, or of one inside its hierarchy. For code
that reads a signal by hierarchical reference, and so needs a net of its width.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `path` | `string` | the signal's name, after the instance names that lead to it: `chk.err_got` is signal `err_got` of submodule `chk`. A plain port that [setNoInterfacePorts](#setnointerfaceports) writes for an interface member, such as `regs_ADDR`, counts as a port |

###### Returns

`number`

the width in bits: a typed signal's is its type's

###### Throws

`<module>: <path>: <parent> has no submodule <instance>` or `<module>: <path>: <parent>
has no signal or port <name>` for a path that leads nowhere, and `<module>: <path> is an array`

##### addNoCombinationalPathContract()

```ts
addNoCombinationalPathContract(from, to): void;
```

Promises that this module has no combinational path from input bit `from` to output bit
`to`: every path between them goes through a flop. scripts/check-port-contracts.mjs checks it
on every configuration a test generates, by tying `to` back into `from` in a wrapper and
linting it with Verilator, which reports any path as a combinational loop
(doc/framework/concepts.md, "Port contracts"). Declare it once the ports exist. The module's
SV names its contracts in a comment block after the Parameters block.

Each endpoint names one bit: a one-bit port (`'in_ready'`), a one-bit signal of an interface
port (`'in.ready'`), or one bit of a wider one (`'ready_bus[2]'`, `'out.ready_bus[2]'`). A
promise about a whole vector is one contract per bit.

[Module.writeSystemVerilogFiles](#writesystemverilogfiles) also writes `<outDir>/<name>.contracts.json` for a
module with contracts, holding the wrappers the check lints.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `from` | `string` | one bit of an input |
| `to` | `string` | one bit of an output |

###### Returns

`void`

###### Throws

`<module>: no combinational path from <from> to <to>: <problem>` if `from` isn't one
bit of an input or `to` one bit of an output: an endpoint that doesn't parse, a missing port,
interface port or signal, the wrong direction, a wide signal without `[i]`, a one-bit signal
with one, or a bit out of range

###### Throws

`<module>: no combinational path from <from> to <to> is already declared` for a
contract declared twice

###### Throws

`<module>.<port>: no modport <role>` if an interface port's role names no modport

###### Example

**A registered valid**

```ts
// Every path from in_valid to out_valid goes through a flop
m.addNoCombinationalPathContract('in_valid', 'out_valid')
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addNoCombinationalPathContract.ts
`ifndef DEF__ContractExample__
`define DEF__ContractExample__

module ContractExample (
    input  logic clk,
    input  logic rst_b,
    input  logic in_valid,
    output logic out_valid
);

  // ------------------------------------------------------------------
  // Port contracts, checked by TSSV's scripts/check-port-contracts.mjs
  // ------------------------------------------------------------------
  // no combinational path from in_valid to out_valid
  // ------------------------------------------------------------------

  always_ff @(posedge clk or negedge rst_b)
    if (!rst_b) begin
      out_valid <= '0;
    end else begin
      out_valid <= in_valid;
    end

endmodule

`endif //!DEF__ContractExample__
```

##### portContracts

###### Get Signature

```ts
get portContracts(): readonly PortContract[];
```

The port contracts this module declares, in the order declared, as copies

###### Returns

readonly [`PortContract`](PortContract.md#portcontract)[]

##### addSignal()

```ts
addSignal(name, signal): Sig;
```

add a signal to the SystemVerilog module

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | `string` | name of the signal |
| `signal` | [`Signal`](#signal) | parameters of the signal: `{}` for a 1-bit `logic` |

###### Returns

[`Sig`](#sig)

signal that can be passed to other add* functions to make connections

###### Remarks

The signal is declared in the module body, `logic [width-1:0] name;` by default, with
`signed`, its array range and its attributes if it has them. A builder that drives a `wire`
or untyped signal from an always block or a register turns it into `logic`.

###### Throws

`<name> signal already exists` if the module already has a port, signal or
interface member of that name. Names are unique across a module's views: when a view holds
either declaration, the error says so

###### Example

**A signed internal signal**

```ts
const neg = m.addSignal('neg', { width: 8, isSigned: true })
m.addAssign({ in: new Expr('-a'), out: neg })
m.addAssign({ in: new Expr(`${neg.toString()} >>> 1`), out: 'y' })
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addSignal.ts
`ifndef DEF__SignalExample__
`define DEF__SignalExample__

module SignalExample (
    input  logic signed [7:0] a,
    output logic signed [7:0] y
);
  logic signed [7:0] neg;

  assign neg = -a;
  assign y   = neg >>> 1;

endmodule

`endif //!DEF__SignalExample__
```

##### addConstSignal()

```ts
addConstSignal(
   name, 
   value, 
   isSigned?, 
   width?
): Sig;
```

add a constant literal signal to the generated SystemVerilog module: `const logic [W-1:0] name = W'd<value>;`

###### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `name` | `string` \| `undefined` | `undefined` | signal name. Without one, `const_w<width><s|u><value>`, with `m` before the magnitude of a negative value. A second call with the same name, value, width and sign returns the constant of the first |
| `value` | `bigint` | `undefined` | signal literal value. It's declared with a sized literal at the signal's width. |
| `isSigned` | `boolean` | `false` | whether the signal is signed or not. A negative value is always signed |
| `width` | `number` \| [`SVType`](Types.md#abstract-svtype) \| `undefined` | `undefined` | bit width of the resulting signal. Default: the fewest bits that hold `value` ([Module.bitWidth](#bitwidth)). Or a type, of an interface's package or the module's own ([Module.addType](#addtype-1)), which sets the width (types-and-blasted-ports spec §4.4): the constant is declared with the type, `const PacketBus_d8::kind_e <name> = PacketBus_d8::WRITE;` or `const state_e <name> = RUN;`, its value written as the name of the enum member that has it, and a struct or union constant takes only 0, written `'0`. Without a name, it is `const_<package>_<member>`, or `const_<package>_<type>_0`, and without the package for a module's own type |

###### Returns

[`Sig`](#sig)

the constant's signal

###### Throws

`width:<width> is insufficient for value: <value>` for a `width` too narrow for `value`

###### Throws

`addConstSignal(<name>): <value> is no member of <type>; ...` for an enum value no
member has, `addConstSignal(<name>): a signal of type <type> takes only 0, ...` for a
struct or union value that isn't 0, or `addConstSignal(<name>): a constant of type <type>
takes no isSigned` for a typed constant that is signed

###### Throws

`addConstSignal(<name>): the module already has <declaration>, so <name> can't also be
<declaration>` for the name of a port or signal, or of a constant with another value, width,
sign or type

###### Example

**An 8-bit constant**

```ts
const max = m.addConstSignal('MAX_LEVEL', 200n, false, 8)
m.addAssign({ in: new Expr(`level >= ${max.toString()}`), out: 'full' })
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addConstSignal.ts
`ifndef DEF__ConstSignalExample__
`define DEF__ConstSignalExample__

module ConstSignalExample (
    input logic [7:0] level,
    output logic full
);
  const logic [7:0] MAX_LEVEL = 8'd200;

  assign full = level >= MAX_LEVEL;

endmodule

`endif //!DEF__ConstSignalExample__
```

##### addConstSignals()

```ts
addConstSignals(
   name, 
   values, 
   isSigned?, 
   width?
): Sig[];
```

add an array of constant literal signals to the generated SystemVerilog module: one
[Module.addConstSignal](#addconstsignal) per value, named `<name>_0`, `<name>_1`, ...

###### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `name` | `string` | `undefined` | signal name: the prefix of each constant's name |
| `values` | `bigint`[] | `undefined` | the literal values of the array |
| `isSigned` | `boolean` | `false` | whether the signals are signed or not. A negative value's constant is always signed |
| `width` | `number` \| `undefined` | `undefined` | bit width of the resulting signals. Default: each value's own minimum width |

###### Returns

[`Sig`](#sig)[]

The array of signals

###### Throws

`width:<width> is insufficient for value: <value>` for a `width` too narrow for a value

###### Throws

`addConstSignal(<name>_<i>): the module already has ...` as [Module.addConstSignal](#addconstsignal)
does, for a name the module already has

###### Example

**Three coefficients at one width**

```ts
const coeffs = m.addConstSignals('COEFF', [3n, -5n, 12n], true, 6)
m.addAssign({ in: new Expr(coeffs.join(' + ')), out: 'total' })
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addConstSignals.ts
`ifndef DEF__ConstSignalsExample__
`define DEF__ConstSignalsExample__

module ConstSignalsExample (
    output logic signed [5:0] total
);
  const logic signed [5:0] COEFF_0 = 6'sd3;
  const logic signed [5:0] COEFF_1 = -6'sd5;
  const logic signed [5:0] COEFF_2 = 6'sd12;

  assign total = COEFF_0 + COEFF_1 + COEFF_2;

endmodule

`endif //!DEF__ConstSignalsExample__
```

#### Registers

##### addRegister()

```ts
addRegister(io): Sig;
```

add a DFF register(can be multi-bit) to the d input. `resetVal` must be a bigint constant
(SV guide SEQ-6). Emission checks the `always_ff` block the register goes in,
as it checks every always block, so `reset` must be the same kind (`isReset`) as every other
reset in the module (RST-2). A register with no `reset`, or a sync one, needs a reset waiver
([addResetWaiver](#addresetwaiver), RST-5).

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `io` | [`RegisterIO`](#registerio) | the input/output of the register. With a reset, q resets to `resetVal` (default 0), written as `'0`, or as a literal sized to q, or for a typed q as above. Without `q`, the register is `<d>_q`, of `d`'s type or width |

###### Returns

[`Sig`](#sig)

return the q output signal

###### Remarks

Registers that share the same clock, reset and enable are merged into one `always_ff`
block. The reset's `isReset` metadata sets its polarity, and whether it is in the event
control:

| `isReset` | Event control | Reset condition |
|---|---|---|
| `'lowasync'` | `posedge clk or negedge rst_b` | `!rst_b` |
| `'highasync'` | `posedge clk or posedge rst` | `rst` |
| `'lowsync'` | `posedge clk` | `!rst_b` |
| `'highsync'` | `posedge clk` | `rst` |

The clock's edge comes from its `isClock`. A `q` that is a `wire` or has no type becomes
`logic`. A typed `q` keeps its type (types-and-blasted-ports spec §4.4): an enum `q` resets
to the member whose value `resetVal` is, written by its full name, such as
`PacketBus_d8::READ`, or for a module's own type its bare name, and a struct or union `q`
resets only to 0. A signal `d` of a typed `q` has `q`'s type; a typed `d` into a plain `q` is
taken as its bits.
`doc/framework/concepts.md` §6 has how the blocks are built.

###### Throws

`<signal> signal not found in addRegister()` for a `d`, `q`, `clk` or `reset` the
module doesn't have, or `<signal> array signal used as normal signal in addRegister()` for an array

###### Throws

`<d>_q signal already exists` if `q` is omitted and `<d>_q` exists

###### Throws

`addRegister(...) auto q naming only allowed when d is a simple signal, not an
expression` if `q` is omitted and `d` is an `Expr`

###### Throws

`<q> is unsupported signal type <type>` for a `q` that isn't `logic`, `reg`, `wire`,
untyped or typed, or `<module>.<q>: a signal can't have type 'enum'; ...` for one given that
type past the type check

###### Throws

`addRegister(<q>): <d> is <a type or a plain signal>, not of <q>'s type <type>` for a
signal `d` of a typed `q` that doesn't have `q`'s type

###### Throws

`addRegister(<q>): <value> is no member of <type>; ...` for an enum `q` whose
`resetVal` no member has, or `addRegister(<q>): a signal of type <type> takes only 0, ...`
for a struct or union `q` with a `resetVal` that isn't 0

###### Throws

`<clk> is not a clock signal` or `<reset> is not a reset signal` for a `clk` without
`isClock` or a `reset` without `isReset`

###### Throws

`addRegister(<q>): resetVal must be a bigint constant ...` for a `resetVal` that isn't a bigint

###### Example

**An 8-bit register with an enable and an active-low asynchronous reset**

```ts
m.addRegister({ d: 'd', clk: 'clk', reset: 'rst_b', en: 'en', q: 'q' })
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addRegister.ts
`ifndef DEF__RegisterExample__
`define DEF__RegisterExample__

module RegisterExample (
    input logic clk,
    input logic rst_b,
    input logic en,
    input logic [7:0] d,
    output logic [7:0] q
);

  always_ff @(posedge clk or negedge rst_b)
    if (!rst_b) begin
      q <= '0;
    end else if (en) begin
      q <= d;
    end

endmodule

`endif //!DEF__RegisterExample__
```

##### addResetWaiver()

```ts
addResetWaiver(register, reason): void;
```

Lets one flop go without an async reset (SV guide RST-5). Every flop needs one, except a flop a
waiver names: a memory, or a datapath register that's always written before it's read and that
no control state depends on (RST-3). A flop reset only by a sync reset needs a waiver too.
[Module.writeSystemVerilogFiles](#writesystemverilogfiles) checks each module's flops, and throws for a flop with no
async reset that no waiver names, and for a waiver that names no such flop. So declare a waiver
only in the configurations that create its register, for instance in the loop that builds it.
The module's SV lists its waivers in a comment block after its port contracts.

`register` names the register as the SV writes it: a variable, or a member of an interface or
struct (`bus.DATA_RD`), without index or part selects (`mem` covers `mem[addr]`). A waiver for
a variable covers its members. It needn't be in the module's signal table, so it can name a
variable that raw SV declares.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `register` | `string` \| [`Sig`](#sig) | the flop that needs no async reset |
| `reason` | `string` | why it needs none, such as `'memory'` or `'RST-3: datapath, read only while valid_q is set'` |

###### Returns

`void`

###### Throws

`<module>: reset waiver for <register> needs a reason, on one line` for an empty
reason, or one with a line break

###### Throws

`<module>: reset waiver for <register>: name a variable, or a member of one, such as
q or bus.data` for any other register name

###### Throws

`<module>: reset waiver for <register> is already declared` for a waiver declared twice

###### Example

**A memory and its registered read data, with no reset port**

```ts
// Neither flop has a reset: a memory, and its read data
m.addResetWaiver('mem', 'memory')
m.addResetWaiver('rdata', 'memory read data')
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addResetWaiver.ts
`ifndef DEF__ResetWaiverExample__
`define DEF__ResetWaiverExample__

module ResetWaiverExample (
    input logic clk,
    input logic we,
    input logic [1:0] addr,
    input logic [7:0] wdata,
    output logic [7:0] rdata
);

  // ------------------------------------------------------------------
  // Reset waivers (SV guide RST-5), checked by writeSystemVerilogFiles()
  // ------------------------------------------------------------------
  // mem: memory
  // rdata: memory read data
  // ------------------------------------------------------------------
  logic [7:0] mem[0:3];

  always_ff @(posedge clk) begin : mem_write
    if (we) mem[addr] <= wdata;
  end

  always_ff @(posedge clk) begin
    rdata <= mem[addr];
  end

endmodule

`endif //!DEF__ResetWaiverExample__
```

##### resetWaivers

###### Get Signature

```ts
get resetWaivers(): readonly ResetWaiver[];
```

The reset waivers this module declares ([addResetWaiver](#addresetwaiver)), in the order declared, as copies

###### Returns

readonly [`ResetWaiver`](#resetwaiver)[]

#### Combinational logic

##### addCombAlways()

```ts
addCombAlways(io, body): void;
```

Add a combinational block: `always_comb`, or, with `inputs`, the older `always @( ... )` form.
[writeSystemVerilogFiles](#writesystemverilogfiles) checks the block against the SV guide, as it checks every always
block in the module: COMB-2 and COMB-3 apply to this one.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `io` | \{ `inputs?`: (`string` \| [`Sig`](#sig))[]; `outputs`: (`string` \| [`Sig`](#sig))[]; \} | the signals the block assigns, which become `logic`; `inputs` gives a sensitivity list instead of `always_comb` |
| `io.inputs?` | (`string` \| [`Sig`](#sig))[] | the sensitivity list, each of which must exist: the header is then `always @( <a> or <b> ... )`. Without it, `always_comb`, which needs none |
| `io.outputs` | (`string` \| [`Sig`](#sig))[] | the signals the block assigns: each must exist, and one that is a `wire` or untyped becomes `logic`. One of an interface's type keeps it |
| `body` | `string` | the block's statements, usually `begin : <name> ... end`. If it holds `always`, the builder adds no header; the body's must then be `always @( ... )` over `inputs` |

###### Returns

`void`

###### Throws

`<signal> signal not found in addCombAlways()` for an input or output the module doesn't have

###### Throws

`<output> is unsupported signal type <type>` for an output that isn't `logic`, `reg`,
`wire`, untyped or of an interface's type

###### Throws

`Sensitivity mismatch: <list> : <body>` if the body has its own header and it doesn't
hold `@( <inputs> )`, or there are no `inputs`

###### Example

**An AND gate in an always\_comb block**

```ts
m.addCombAlways({ outputs: ['y'] }, `
  begin : and_gate
    y = a & b;
  end
`)
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addCombAlways.ts
`ifndef DEF__CombAlwaysExample__
`define DEF__CombAlwaysExample__

module CombAlwaysExample (
    input  logic a,
    input  logic b,
    output logic y
);

  always_comb begin : and_gate
    y = a & b;
  end

endmodule

`endif //!DEF__CombAlwaysExample__
```

##### addAssign()

```ts
addAssign(io): Sig;
```

add a SystemVerilog continuous assign statement: `assign <out> = <in>;`

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `io` | \{ `in`: [`Expr`](#expr); `out`: `string` \| [`Sig`](#sig); \} | expression that is the right hand side of the assigment |
| `io.in` | [`Expr`](#expr) | the right-hand side, written as given; the core doesn't parse it |
| `io.out` | `string` \| [`Sig`](#sig) | the left-hand side, an existing `wire`, `logic` or untyped signal or port, one of an interface's type, or a member select through one, such as `out.word` or `word.head.kind` |

###### Returns

[`Sig`](#sig)

signal that is the left hand side of the assignment

###### Throws

`<out> signal not found in addAssign()` for an `out` the module doesn't have, or
`<out> array signal used as normal signal in addAssign()` for an array

###### Throws

`<out> signal must be either wire or logic in assign statement` for an `out` of another
type, or `<module>.<out>: a signal can't have type 'enum'; ...` for one given that type past the
type check

###### Example

**Masking a bus**

```ts
m.addAssign({ in: new Expr('data & mask'), out: 'masked' })
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addAssign.ts
`ifndef DEF__AssignExample__
`define DEF__AssignExample__

module AssignExample (
    input  logic [7:0] data,
    input  logic [7:0] mask,
    output logic [7:0] masked
);

  assign masked = data & mask;

endmodule

`endif //!DEF__AssignExample__
```

##### addMux()

```ts
addMux(io): Sig;
```

add a multiplexer to the TSSV module

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `io` | [`MuxIO`](#muxio) | The input/output signals connected to the multiplexer. `in` needs at least two entries, and `sel` picks one; a `sel` signal wider than it needs is sliced to its low bits. A signal input narrower than `out` is extended to it, with the input's signedness; one wider than `out` is an error. An `Expr` input is used as given. A `sel` value past the last input gives `default`, or all X. A typed `out` keeps its type: each signal input has its type, and the X default is cast to it, `PacketBus_d8::kind_e'('x)`, or `state_e'('x)` for a module's own type. |

###### Returns

[`Sig`](#sig)

signal of the multiplexer output

###### Remarks

The mux is an `always_comb` block holding a `unique case` on `sel`, one item per input.

###### Throws

`addMux: <out> needs at least 2 inputs, got <n>` for fewer than two inputs

###### Throws

`<signal> signal not found in addMux()` for a `sel` or `out` signal the module doesn't
have, or `<signal> array signal used as normal signal in addMux()` for an array

###### Throws

`<sel> signal does not have enough bits as Mux select, ...` for a `sel` signal too narrow

###### Throws

`<out> is unsupported signal type <type>` for an `out` that isn't `logic`, `reg`,
`wire`, untyped or typed

###### Throws

`<in> signal not found in addMux(): <type>: it has no field <name>` for an input that
selects a member a typed signal doesn't have

###### Throws

`addMux: input <in> is <n> bits, wider than <out> (<m> bits)` for a signal input wider than `out`

###### Throws

`addMux(<out>): input <in> is <a type or a plain signal>, not of <out>'s type <type>`
for a signal input of a typed `out` that doesn't have its type

###### Example

**A three-input multiplexer with a default**

```ts
m.addMux({ in: ['a', 'b', 'c'], sel: 'sel', out: 'out', default: 'a' })
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addMux.ts
`ifndef DEF__MuxExample__
`define DEF__MuxExample__

module MuxExample (
    input  logic [3:0] a,
    input  logic [3:0] b,
    input  logic [3:0] c,
    input  logic [1:0] sel,
    output logic [3:0] out
);

  always_comb
    unique case (sel)
      2'd0: out = a;
      2'd1: out = b;
      2'd2: out = c;

      default: out = a;
    endcase

endmodule

`endif //!DEF__MuxExample__
```

#### Sequential logic

##### addSequentialAlways()

```ts
addSequentialAlways(io, body): void;
```

Add an `always_ff` block. The builder writes the header, `always_ff @(<clock edge> <clk> or
<reset edge> <reset>)`, from `clk` and `reset`; a body that has its own header must match it.
[writeSystemVerilogFiles](#writesystemverilogfiles) checks the block against the SV guide, as it checks every always
block in the module: COMB-2, SEQ-1, SEQ-4, SEQ-5, SEQ-6 and RST-2 apply to this one.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `io` | \{ `clk`: `string` \| [`Sig`](#sig); `reset?`: `string` \| [`Sig`](#sig); `outputs`: (`string` \| [`Sig`](#sig))[]; \} | the block's clock, its reset if it has one, and the signals it assigns, which become `logic` |
| `io.clk` | `string` \| [`Sig`](#sig) | the clock; it must carry `isClock`, whose edge the header uses |
| `io.reset?` | `string` \| [`Sig`](#sig) | the reset; it must carry `isReset`. An asynchronous one joins the event control on its active edge; a synchronous one doesn't, and the body tests it |
| `io.outputs` | (`string` \| [`Sig`](#sig))[] | the signals the block assigns: each must exist, and one that is a `wire` or untyped becomes `logic`. One of an interface's type keeps it |
| `body` | `string` | the block's statements, usually `begin : <name> ... end`. If it holds `always_ff`, the builder adds no header, and the body's must name the clock edge and the reset edge |

###### Returns

`void`

###### Throws

`<output> signal not found in addSequentialAlways()` for an output the module doesn't have

###### Throws

`<output> is unsupported signal type <type>` for an output that isn't `logic`, `reg`,
`wire`, untyped or of an interface's type

###### Throws

`<signal> signal not found in addRegister()` for a `clk` or `reset` the module doesn't
have (the message names `addRegister`), or `<signal> array signal used as normal signal in addRegister()`

###### Throws

`<clk> is not a clock signal` or `<reset> is not a reset signal` for a `clk` without
`isClock` or a `reset` without `isReset`

###### Throws

`Sensitivity mismatch: <event control> : <body>` if the body's own header doesn't name the
clock and reset edges

###### Example

**A counter with an active-low asynchronous reset**

```ts
// The builder writes the header, always_ff @(posedge clk or negedge rst_b)
m.addSequentialAlways({ clk: 'clk', reset: 'rst_b', outputs: ['count'] }, `
  begin : count_up
    if (!rst_b) count <= '0;
    else        count <= count + 4'd1;
  end
`)
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addSequentialAlways.ts
`ifndef DEF__SequentialAlwaysExample__
`define DEF__SequentialAlwaysExample__

module SequentialAlwaysExample (
    input logic clk,
    input logic rst_b,
    output logic [3:0] count
);

  always_ff @(posedge clk or negedge rst_b) begin : count_up
    if (!rst_b) count <= '0;
    else count <= count + 4'd1;
  end

endmodule

`endif //!DEF__SequentialAlwaysExample__
```

##### addLatchAlways()

```ts
addLatchAlways(io, body): void;
```

Add an `always_latch` block, for a latch built by intent (TSSV guide BUILD-5).
[writeSystemVerilogFiles](#writesystemverilogfiles) checks the block against the SV guide, as it checks every always
block in the module: COMB-2 applies to this one.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `io` | \{ `inputs?`: (`string` \| [`Sig`](#sig))[]; `outputs`: (`string` \| [`Sig`](#sig))[]; \} | the signals the block assigns, which become `logic`; `inputs` gives a sensitivity list instead of `always_latch` |
| `io.inputs?` | (`string` \| [`Sig`](#sig))[] | the sensitivity list, each of which must exist: the header is then `always @( <a> or <b> ... )`. Without it, `always_latch` |
| `io.outputs` | (`string` \| [`Sig`](#sig))[] | the signals the block assigns: each must exist, and one that is a `wire` or untyped becomes `logic`. One of an interface's type keeps it |
| `body` | `string` | the block's statements, usually `begin : <name> ... end`. If it holds `always`, the builder adds no header; the body's must then be `always @( ... )` over `inputs` |

###### Returns

`void`

###### Throws

`<signal> signal not found in addLatchAlways()` for an input or output the module doesn't have

###### Throws

`<output> is unsupported signal type <type>` for an output that isn't `logic`, `reg`,
`wire`, untyped or of an interface's type

###### Throws

`Sensitivity mismatch: <list> : <body>` if the body has its own header and it doesn't
hold `@( <inputs> )`, or there are no `inputs`

###### Example

**A transparent-high latch**

```ts
m.addLatchAlways({ outputs: ['q'] }, `
  begin : hold
    if (en) q = d;
  end
`)
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addLatchAlways.ts
`ifndef DEF__LatchAlwaysExample__
`define DEF__LatchAlwaysExample__

module LatchAlwaysExample (
    input logic en,
    input logic [7:0] d,
    output logic [7:0] q
);

  always_latch begin : hold
    if (en) q = d;
  end

endmodule

`endif //!DEF__LatchAlwaysExample__
```

#### Arithmetic

##### addRound()

```ts
addRound(io, roundMode?): Sig;
```

add a rounding operation to scale down and reduce the bit width of a signal: `out` is
`in / 2^rShift`, rounded as `roundMode` says.

###### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `io` | \{ `in`: `string` \| [`Sig`](#sig); `out`: `string` \| [`Sig`](#sig); `rShift`: `string` \| `number` \| [`Sig`](#sig); \} | `undefined` | the input/output signals of the round operation. `in` and `out` must have the same signedness. `rShift` determines the number of LSBs to round away. It can be either a literal constant, from 0 to `in`'s width minus 1, or a variable shift: an unsigned signal whose value stays in that range. When using a variable shift, care should be taken to minimize the number of bits to minimize the impact on the timing path of the resulting logic. Every mode but `rm` adds a bias before the shift. The sum is a signal named `<out>_biased`, one bit wider than `in`, so it can't overflow. A result that doesn't fit `out` keeps its low bits: `out` needs `in`'s width minus `rShift`, plus one bit, to hold every result. |
| `io.in` | `string` \| [`Sig`](#sig) | `undefined` | the signal to round; it must exist |
| `io.out` | `string` \| [`Sig`](#sig) | `undefined` | the signal that takes the result; it must exist, with `in`'s signedness. Declare it before the call |
| `io.rShift` | `string` \| `number` \| [`Sig`](#sig) | `undefined` | the number of bits to shift right: a number, or the name or `Sig` of an unsigned signal |
| `roundMode` | `"rp"` \| `"rm"` \| `"rz"` \| `"rn"` \| `"rna"` | `'rp'` | determines the type of rounding to apply: `rp` rounds half up (towards +∞), `rm` rounds down, `rz` rounds towards zero, `rn` rounds half to even, and `rna` rounds half away from zero |

###### Returns

[`Sig`](#sig)

the signal of the rounded result

###### Remarks

| `roundMode` | Rounds |
|---|---|
| `'rp'` (default) | half up, toward positive infinity |
| `'rm'` | down, toward negative infinity (floor): the shift alone |
| `'rz'` | toward zero; for an unsigned `in`, the same as `'rm'` |
| `'rn'` | half to even |
| `'rna'` | half away from zero; for an unsigned `in`, the same as `'rp'` |

###### Throws

`<signal> signal not found in addRound()` for an `in`, `out` or `rShift` signal the
module doesn't have, or `<signal> array signal used as normal signal in addRound()` for an array

###### Throws

`sign mode must match <in>, <out>` if `in` and `out` differ in signedness

###### Throws

`roundMode not found` for a mode not in the table

###### Throws

`addRound: rShift <n> must be an integer from 0 to <width - 1>` for a constant shift out of range

###### Throws

`right shift signal <rShift> must be unsigned` for a signed shift signal

###### Throws

`<out>_biased signal already exists` if the bias signal's name is taken

###### Throws

`addRound(<out>): <out> is an enum, ...` or `addRound(<out>): <out> is a constant, ...`
for an `out` that takes no rounded value

###### Example

**Round a 16-bit sum to 9 bits, dropping 8 bits, half to even**

```ts
// rounded has 16 - 8 + 1 bits, enough for every result
m.addRound({ in: 'sum', out: 'rounded', rShift: 8 }, 'rn')
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addRound.ts
`ifndef DEF__RoundExample__
`define DEF__RoundExample__

module RoundExample (
    input  logic signed [15:0] sum,
    output logic signed [ 8:0] rounded
);
  logic signed [16:0] rounded_biased;

  assign rounded_biased = 17'(sum) + (sum[8] ? 17'sd128 : 17'sd127);
  assign rounded = 9'(rounded_biased >>> 8);

endmodule

`endif //!DEF__RoundExample__
```

##### addSaturate()

```ts
addSaturate(io, satMode?): Sig;
```

add a Saturate operation to limit the bit width of a signal without overflow

###### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `io` | \{ `in`: `string` \| [`Sig`](#sig); `out`: `string` \| [`Sig`](#sig); \} | `undefined` | the input and output signals of the saturation operation. They must have the same signedness. An `out` at least as wide as `in` gets `in` extended, except that `balanced` still clamps a signed `in` of the same width. |
| `io.in` | `string` \| [`Sig`](#sig) | `undefined` | the signal to saturate; it must exist |
| `io.out` | `string` \| [`Sig`](#sig) | `undefined` | the signal that takes the result; it must exist, with `in`'s signedness. Declare it before the call, at the width to saturate to |
| `satMode` | `"balanced"` \| `"none"` \| `"simple"` | `'simple'` | determines the behavior of the saturation. `simple` clamps `in` to `out`'s range. `balanced` clamps a signed `in` to a range symmetric about zero, from `-(2^(n-1) - 1)` to `2^(n-1) - 1` for an `n`-bit `out`; for an unsigned `in` it's `simple`. `none` doesn't clamp: an unsigned `in` keeps its low bits, and a signed `in` out of range keeps its sign and its low `n - 1` bits. |

###### Returns

[`Sig`](#sig)

signal of the result of the saturation

###### Remarks

| `satMode` | For an `n`-bit `out` |
|---|---|
| `'simple'` (default) | clamps to `[-2^(n-1), 2^(n-1) - 1]` if signed, `[0, 2^n - 1]` if unsigned |
| `'balanced'` | clamps a signed `in` to `[-(2^(n-1) - 1), 2^(n-1) - 1]`, the same magnitude both ways; an unsigned one as `'simple'` does |
| `'none'` | no clamp: an unsigned `in` keeps its low `n` bits; a signed `in` out of range keeps its sign and its low `n - 1` bits |

###### Throws

`<signal> signal not found in addSaturate()` for an `in` or `out` the module doesn't
have, or `<signal> array signal used as normal signal in addSaturate()` for an array

###### Throws

`sign mode must match <in>, <out>` if `in` and `out` differ in signedness

###### Throws

`addSaturate(<out>): <out> is an enum, ...` or `addSaturate(<out>): <out> is a
constant, ...` for an `out` that takes no saturated value

###### Example

**Saturate a signed 12-bit value to 8 bits**

```ts
m.addSaturate({ in: 'wide', out: 'narrow' })
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addSaturate.ts
`ifndef DEF__SaturateExample__
`define DEF__SaturateExample__

module SaturateExample (
    input  logic signed [11:0] wide,
    output logic signed [ 7:0] narrow
);

  assign narrow = (wide > 12'sd127) ? 8'sd127 : (wide < -12'sd128) ? -8'sd128 : 8'(wide);

endmodule

`endif //!DEF__SaturateExample__
```

##### addMultiplier()

```ts
addMultiplier(io): Sig;
```

adds an arithmetic multiplier to the generated SystemVerilog module

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `io` | [`OperationIO`](#operationio) | the input/output interface of the multiplier. `a` and `b` are signals or bigint literals. If either is signed, or a negative literal, the product is signed, and an unsigned signal is converted with `$signed({1'b0, x})`. The product is written plain, `a * b`, with no operand casts. Without `result`, it's a new signal as wide as both operands together, which holds every product. With `result`, it's computed at `result`'s width; a narrower `result` gets one outer cast, `W'(a * b)`, which keeps the low bits, and logs a warning. A literal is written at its own width, with a sign bit in a signed product. A negative literal is negated: `a * -8n` gives `a * -5'sd8`. The rules are the SV guide's WIDTH-1 to WIDTH-4, and the same for [Module.addAdder](#addadder) and [Module.addSubtractor](#addsubtractor), except the auto-sized width. |

###### Returns

[`Sig`](#sig)

the product result

###### Throws

`<signal> signal not found in addOperation()` for an operand or `result` the module
doesn't have, or `<signal> array signal used as normal signal in addOperation()` for an array

###### Throws

`<result> must be signed` for an unsigned `result` of a signed product, or `<result> is
of type <type>, which can't hold a signed result: ...` for a typed one

###### Throws

`addMultiplier(<result>): <result> is an enum, ...` or `addMultiplier(<result>): <result> is a
constant, ...` for a `result` that takes no product

###### Throws

`addMultiplier(): the product of <a> and <b> would be named <name>, the name of the product of
<c> and <d>. Give one of the two a result` if, without `result`, two operations on different
signals, such as `bus.len` and `bus_len`, would share one name

###### Example

**A signed 8-bit by unsigned 4-bit product**

```ts
// Without result, the product is a new signal prod_samplexgain, 8 + 4 bits wide
const prod = m.addMultiplier({ a: 'sample', b: 'gain' })
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addMultiplier.ts
`ifndef DEF__MultiplierExample__
`define DEF__MultiplierExample__

module MultiplierExample (
    input logic signed [7:0] sample,
    input logic [3:0] gain,
    output logic signed [11:0] scaled
);
  logic signed [11:0] prod_samplexgain;

  assign prod_samplexgain = sample * $signed({1'b0, gain});
  assign scaled = prod_samplexgain;

endmodule

`endif //!DEF__MultiplierExample__
```

##### addAdder()

```ts
addAdder(io): Sig;
```

adds an arithmetic adder to the generated SystemVerilog module

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `io` | [`OperationIO`](#operationio) | the input/output interface of the adder. `a` and `b` are signals or bigint literals. If either is signed, or a negative literal, the sum is signed, and an unsigned signal is converted with `$signed({1'b0, x})`, which adds a bit. The sum is written plain, `a + b`, with no operand casts. Without `result`, it's a new signal one bit wider than the wider operand, which holds every sum. With `result`, it's computed at `result`'s width; a narrower `result` gets one outer cast, `W'(a + b)`, which keeps the low bits, and logs a warning. A literal is written at its own width, with a sign bit in a signed sum. A negative literal is negated: `a + -8n` gives `a + -5'sd8`. |

###### Returns

[`Sig`](#sig)

the sum result

###### Throws

`<signal> signal not found in addOperation()` for an operand or `result` the module
doesn't have, or `<signal> array signal used as normal signal in addOperation()` for an array

###### Throws

`<result> must be signed` for an unsigned `result` of a signed sum, or `<result> is
of type <type>, which can't hold a signed result: ...` for a typed one

###### Throws

`addAdder(<result>): <result> is an enum, ...` or `addAdder(<result>): <result> is a
constant, ...` for a `result` that takes no sum

###### Throws

`addAdder(): the sum of <a> and <b> would be named <name>, the name of the sum of
<c> and <d>. Give one of the two a result` if, without `result`, two operations on different
signals, such as `bus.len` and `bus_len`, would share one name

###### Example

**An 8-bit signal plus a literal, into a named result**

```ts
// next is narrower than the 9-bit natural width: the sum keeps its low 8 bits, with a warning
m.addAdder({ a: 'count', b: 1n, result: 'next' })
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addAdder.ts
`ifndef DEF__AdderExample__
`define DEF__AdderExample__

module AdderExample (
    input  logic [7:0] count,
    output logic [7:0] next
);

  assign next = 8'(count + 1'd1);

endmodule

`endif //!DEF__AdderExample__
```

##### addSubtractor()

```ts
addSubtractor(io): Sig;
```

adds an arithmetic subtractor to the generated SystemVerilog module

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `io` | [`OperationIO`](#operationio) | the input/output interface of the subtractor: `a - b`. The widths and signedness follow [Module.addAdder](#addadder). |

###### Returns

[`Sig`](#sig)

the difference result

###### Throws

`<signal> signal not found in addOperation()` for an operand or `result` the module
doesn't have, or `<signal> array signal used as normal signal in addOperation()` for an array

###### Throws

`<result> must be signed` for an unsigned `result` of a signed difference, or `<result> is
of type <type>, which can't hold a signed result: ...` for a typed one

###### Throws

`addSubtractor(<result>): <result> is an enum, ...` or `addSubtractor(<result>): <result> is a
constant, ...` for a `result` that takes no difference

###### Throws

`addSubtractor(): the difference of <a> and <b> would be named <name>, the name of the difference of
<c> and <d>. Give one of the two a result` if, without `result`, two operations on different
signals, such as `bus.len` and `bus_len`, would share one name

###### Example

**A signed difference, auto-sized**

```ts
// b is unsigned, so it is $signed({1'b0, b}), 9 bits: the difference is 10 bits, signed
const diff = m.addSubtractor({ a: 'a', b: 'b' })
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addSubtractor.ts
`ifndef DEF__SubtractorExample__
`define DEF__SubtractorExample__

module SubtractorExample (
    input logic signed [7:0] a,
    input logic [7:0] b,
    output logic signed [9:0] y
);
  logic signed [9:0] diff_axb;

  assign diff_axb = a - $signed({1'b0, b});
  assign y = diff_axb;

endmodule

`endif //!DEF__SubtractorExample__
```

#### Hierarchy

##### addSubmodule()

```ts
addSubmodule(
   instanceName, 
   submodule, 
   bindings, 
   autoBind?, 
   createMissing?, 
   autoWidthExtension?
): Module;
```

instantiate another module as a submodule

###### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `instanceName` | `string` | `undefined` | sets the instance name |
| `submodule` | [`Module`](#module) | `undefined` | the module to instantiate |
| `bindings` | `Record`\<`string`, `string` \| [`Sig`](#sig) \| `bigint`\> | `undefined` | define the connections of the submodule: a port name to a parent signal, a bigint constant, or a parent interface instance's name |
| `autoBind` | `boolean` | `true` | find signals in parent with matching name for signals that are not explicitly bound: each unbound port, and each unbound interface port, binds to the parent's port, signal or interface of the same name |
| `createMissing` | `boolean` | `false` | with `autoBind`, an unbound port that matches nothing in the parent gets a new internal signal of the port's width and metadata, and an unbound interface port a new local bundle: a copy of the port, of the port's interface class, without its role. It never adds a parent port: to bring a submodule's bus out, give the parent a port of the same interface type and bind to it |
| `autoWidthExtension` | `boolean` | `false` | extend a signal narrower than the input port it is bound to, instead of throwing: a new signal `ext_w<bits><s|u>_<signal>`, assigned the signal sign extended if it is signed and zero extended if not, binds to the port. A `.` in `<signal>` is written `_`. Outputs aren't extended, nor is a typed signal |

###### Returns

[`Module`](#module)

returns the resulting submodule instance

###### Remarks

Each binding connects a submodule port to a parent signal or port (a string or `Sig`,
`inst.SIGNAL` included), to a bigint constant, which becomes a `const logic` signal of the
port's width, or a constant of a typed port's type ([addConstSignal](#addconstsignal)), or, for an
interface port, to a parent interface instance. Every binding is
checked here:

- A signed signal binds only to a signed port. An unsigned signal on a signed port needs
  a port one bit wider than the signal.
- Widths must match, unless `autoWidthExtension` extends a narrower signal on an input.
- The signal's `type` must suit the port's direction: an input takes an input, `wire`,
  `reg`, `const logic` or `logic`; an output an output, `wire` or `logic`; an inout an
  inout or `wire`.
- A port of a type of an interface's package binds only a signal of that type. A plain,
  unsigned port takes a typed signal of exactly its width, as its bits, which
  `autoWidthExtension` doesn't extend; but a plain output can't drive an enum signal.
- An interface port binds to a parent interface of the same SV type
  ([Interface.interfaceName](#interfacename-1)). If the parent's instance has a role (it is a port),
  the roles must match; a role-less local bundle binds to any role. If the submodule has
  [setNoInterfacePorts](#setnointerfaceports), the instance writes the binding one connection per member,
  `.<port>_<member>(<interface>.<member>)`.

With `autoBind`, an unbound output that matches nothing in the parent is left unconnected.
Without it, unbound ports aren't looked at. `doc/framework/concepts.md` §5 has the details.

One name is one definition (`doc/framework/concepts.md` §2). Two modules in one design may
share a name only if they are the same class with the same parameter values, and so may two
interfaces. The submodule's names, its own and those of the modules and interfaces below it,
are checked against this module's and those of every module above it, so the call that
joins two different definitions of one name throws. Two imported modules are one definition
if one file declares them, whatever their overrides. Two objects of one module must also
agree on [setNoInterfacePorts](#setnointerfaceports), which isn't part of the name.

###### Throws

`submodule with instance name <instanceName> already exists`, which says names are
unique across a module's views when a view holds either instance

###### Throws

`two different modules are named <name>: ...` or `two different interfaces are
named <name>: ...` for a name that the submodule, or a module or interface below it, shares
with another definition in this module or above it, also in a sibling branch of a view.
The message names both classes, both parameter sets (or the files that declare two imported
modules, or the first type two interfaces differ in) and where each sits, as a path of
instance names from the module where they meet

###### Throws

`two modules named <name> differ in noInterfacePorts: ...` for two objects of one
module, the same class with the same parameter values, of which one has
[setNoInterfacePorts](#setnointerfaceports) and the other doesn't

###### Throws

`unbound input on <submodule>: <port>` or `unbound interface on <submodule>: <port>`
when `autoBind` finds no match and `createMissing` is false

###### Throws

`<port> not found on module <submodule>` for a binding to a port the submodule doesn't have

###### Throws

`<signal> signal not found in addSubmodule()` for a binding to a signal the parent
doesn't have, or `<signal> array signal used as normal signal in addSubmodule()` for an array

###### Throws

`Error: signed signals can only be connected to signed ports, ...`

###### Throws

`Error: binding signal is too wide for port, ...`, or `Error: binding signal width mismatch, ...`
for a width that doesn't fit the port

###### Throws

`<port> type mismatch on <submodule>: the port is ..., and <signal>, bound to it, is
...` for a typed port and a signal that isn't of its type, or for a typed signal and a plain
port that is signed, has another width, or is an output that would drive an enum

###### Throws

`illegal binding <port>(<signal>)` for a signal type the port's direction doesn't take,
or `<module>.<signal>: a signal can't have type 'enum'; ...` for a signal given that type past
the type check

###### Throws

`addSubmodule(): the extension of <signal> to <n> bits would be named <name>, the name
of the extension of <other signal> to <n> bits. Rename one of the two signals` if
`autoWidthExtension` would give the extensions of two signals, such as `bus.len` and
`bus_len`, one name

###### Throws

`<port>: interface '<name>' not found in <parent>`,
`<port> interface type mismatch on <submodule>: <parent type> vs <child type>`, or
`<port> interface role mismatch on <submodule>` for an interface binding that fails its checks

###### Throws

`width:<width> is insufficient for value: <value>` for a bigint binding too wide for its port

###### Example

**Two instances of one module, chained**

```ts
// stage is a PipeStage module, with ports clk, rst_b, d and q. Its clk and rst_b
// bind to the parent's ports of the same name (autoBind)
m.addSubmodule('stage0', stage, { d: 'in', q: 'mid' })
m.addSubmodule('stage1', stage, { d: 'mid', q: 'out' })
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addSubmodule.ts
`ifndef DEF__SubmoduleExample__
`define DEF__SubmoduleExample__
`ifdef USE_INCLUDES
`include "PipeStage.sv"
`endif //USE_INCLUDES

module SubmoduleExample (
    input logic clk,
    input logic rst_b,
    input logic [7:0] in,
    output logic [7:0] out
);
  logic [7:0] mid;

  PipeStage stage0 (
      .d(in),
      .q(mid),
      .clk(clk),
      .rst_b(rst_b)
  );

  PipeStage stage1 (
      .d(mid),
      .q(out),
      .clk(clk),
      .rst_b(rst_b)
  );

endmodule

`endif //!DEF__SubmoduleExample__
```

##### addSystemVerilogSubmodule()

```ts
addSystemVerilogSubmodule(
   instanceName, 
   SVFilePath, 
   params, 
   bindings, 
   autoBind, 
   options
): Module;
```

instantiate a module from existing SystemVerilog files.  The module name and the
direction of each bound port are taken from the module's header.

`SVFilePath` is a path or a list of paths, each an SV file or a `.f` filelist that names
more files (see `expandSVFileList()` in `SVFileList.ts` for the rules). Environment variables in
a path, written `$NAME` or `${NAME}`, are expanded, and the path must then be absolute:
`$TSSV_ROOT/ts/test/leaf.sv`, not `ts/test/leaf.sv`. A path in a `.f` may be relative to the
`.f` file's directory.

`options.moduleName` names the module to instantiate, which one of the files must declare.
It is required, and never inferred from the files or their names.

Two imports of one module are one definition if one file, by its real path, declares the
module, whatever their parameter overrides. The module may share its name with no other
module in the design: another file's module of that name, or a TSSV module, throws
([Module.addSubmodule](#addsubmodule)).

The files themselves are emitted untouched. `writeSystemVerilogFiles()` writes each one once,
to a file of its own name, inside the include guard
`` `ifndef SVIMPORT__<file name without extension>__ ``, so SV that reaches a file more than
once, from two imports or from two emitted files compiled together, defines what it holds
once.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `instanceName` | `string` | the name of the instance |
| `SVFilePath` | `string` \| readonly `string`[] | the SystemVerilog files, and `.f` filelists naming them |
| `params` | [`TSSVParameters`](#tssvparameters) | SV parameter overrides for the instance |
| `bindings` | `Record`\<`string`, `string` \| [`Sig`](#sig)\> | map of submodule port name to parent signal |
| `autoBind` | `boolean` | automatically bind unbound ports to same-named parent signals |
| `options` | [`SVImportOptions`](#svimportoptions) | `moduleName`, the module to instantiate |

###### Returns

[`Module`](#module)

the imported submodule

###### Throws

`addSystemVerilogSubmodule('<instanceName>'): options.moduleName is required, ...` if
`options.moduleName` is missing or empty

###### Throws

if a path names an unset environment variable, is relative, or names no file, or a
`.f` holds a simulator option or reads itself ([SVFileList.expandSVFileList](SVFileList.md#expandsvfilelist))

###### Throws

`<file>: SystemVerilog syntax error at line <l>, column <c> near '<text>'` for a file
that doesn't parse

###### Throws

`module <moduleName> not found in <files>, which declare ...` if no file declares the module

###### Throws

`<port> is not a port of module <module> in <file>` for a binding to a port the module
doesn't have, or `<kind> port <port> of module <module> is not supported by addSystemVerilogSubmodule`
for an `interface` or `ref` port

###### Throws

`unsupported type of parameter <param> in setVerilogParameter()` for an entry of
`params` that isn't a string, number or bigint ([Module.setVerilogParameter](#setverilogparameter))

###### Throws

whatever [Module.addSubmodule](#addsubmodule) throws for the instance and its bindings, such as
`two different modules are named <name>: ...` when another module in the design has the name

###### Example

**An existing SV adder, with its width set**

```ts
// The path starts with $TSSV_ROOT: a relative path throws
m.addSystemVerilogSubmodule('u_add', '$TSSV_ROOT/ts/doc-examples/core/sv/sat_add.sv',
  { W: 16n }, { a: 'x', b: 'z', y: 'sum' }, false, { moduleName: 'sat_add' })
```

The SystemVerilog it emits, next to an untouched copy of `sat_add.sv`:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addSystemVerilogSubmodule.ts
`ifndef DEF__SVImportExample__
`define DEF__SVImportExample__
`ifdef USE_INCLUDES
`include "sat_add.sv"
`endif //USE_INCLUDES

module SVImportExample (
    input  logic [15:0] x,
    input  logic [15:0] z,
    output logic [15:0] sum
);

  sat_add #(
      .W(16)
  ) u_add (
      .a(x),
      .b(z),
      .y(sum)
  );

endmodule

`endif //!DEF__SVImportExample__
```

#### Views

##### defineView()

```ts
static defineView(name, options): void;
```

Declares how a view's RTL is checked, for every module. A view that is never declared is
linted. A simulation-only view sets `lint: false`: the modules reached only through it are
written without the SV-guide check, and the per-view checks leave it out.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | `string` | the view's macro |
| `options` | [`ViewOptions`](#viewoptions) | how the view's RTL is checked |

###### Returns

`void`

###### Example

**A simulation-only view, not checked against the SV guide**

```ts
// TSSV_SIM's RTL is for simulation only: it isn't checked against the SV guide. Without this
// line, writing the module throws, because tracer, a CycleTracer, breaks RST-5
Module.defineView('TSSV_SIM', { lint: false })
m.inView(['TSSV_SIM'], () => {
  m.addSubmodule('u_trace', tracer, { value: 'q' })
})
```

The SystemVerilog it emits. CycleTracer.sv is written without the SV-guide check:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/defineView.ts
`ifndef DEF__DefineViewExample__
`define DEF__DefineViewExample__
`ifdef USE_INCLUDES
`ifdef TSSV_SIM
`include "CycleTracer.sv"
`endif
`endif //USE_INCLUDES

module DefineViewExample (
    input logic clk,
    input logic rst_b,
    input logic [7:0] d,
    output logic [7:0] q
);

  always_ff @(posedge clk or negedge rst_b)
    if (!rst_b) begin
      q <= '0;
    end else begin
      q <= d;
    end

`ifdef TSSV_SIM

  CycleTracer u_trace (
      .value(q),
      .clk  (clk)
  );

`endif

endmodule

`endif //!DEF__DefineViewExample__
```

##### defineBuild()

```ts
static defineBuild(name, views): void;
```

Declares a named build: views that a project defines together, such as a vendor's view and
a low-latency view. Each module that uses any of them is also checked against the SV guide with the
whole set defined, and its `<name>.views.json` lists the build, so CI lints it. A build that
defines an unlinted view ([defineView](#defineview)) isn't checked.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | `string` | the build's name, which messages give |
| `views` | readonly `string`[] | the views the build defines |

###### Returns

`void`

###### Throws

for an illegal name or view, an empty list, a view named twice, or a name already
  defined with other views

###### Example

**A low-latency view that FPGA builds define with the vendor's view**

```ts
// FPGA builds define TSSV_LOW_LATENCY with TSSV_XILINX. The module is checked with no view
// defined, with TSSV_XILINX, with TSSV_LOW_LATENCY, and, for build fpga_low_latency, with both
Module.defineBuild('fpga_low_latency', ['TSSV_XILINX', 'TSSV_LOW_LATENCY'])
// A Xilinx build registers d_q again
m.views({
  TSSV_XILINX: () => {
    m.addRegister({ d: 'd_q', clk: 'clk', reset: 'rst_b', q: 'stage' })
  },
  default: () => {
    m.addAssign({ in: new Expr('d_q'), out: 'stage' })
  }
})
// A low-latency build drops the output register
m.views({
  TSSV_LOW_LATENCY: () => {
    m.addAssign({ in: new Expr('stage'), out: 'q' })
  },
  default: () => {
    m.addRegister({ d: 'stage', clk: 'clk', reset: 'rst_b', q: 'q' })
  }
})
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/defineBuild.ts
`ifndef DEF__DefineBuildExample__
`define DEF__DefineBuildExample__

module DefineBuildExample (
    input logic clk,
    input logic rst_b,
    input logic [7:0] d,
    output logic [7:0] q
);
  logic [7:0] d_q;
  logic [7:0] stage;

  always_ff @(posedge clk or negedge rst_b)
    if (!rst_b) begin
      d_q <= '0;
    end else begin
      d_q <= d;
    end

`ifdef TSSV_XILINX

  always_ff @(posedge clk or negedge rst_b)
    if (!rst_b) begin
      stage <= '0;
    end else begin
      stage <= d_q;
    end

`else
  assign stage = d_q;

`endif

`ifdef TSSV_LOW_LATENCY
  assign q = stage;

`else

  always_ff @(posedge clk or negedge rst_b)
    if (!rst_b) begin
      q <= '0;
    end else begin
      q <= stage;
    end

`endif

endmodule

`endif //!DEF__DefineBuildExample__
```

The views.json it writes beside it, DefineBuildExample.views.json:

```json
{
  "module": "DefineBuildExample",
  "lint": [
    {
      "defines": [
        "TSSV_XILINX"
      ]
    },
    {
      "defines": [
        "TSSV_LOW_LATENCY"
      ]
    },
    {
      "defines": [
        "TSSV_XILINX",
        "TSSV_LOW_LATENCY"
      ],
      "build": "fpga_low_latency"
    }
  ]
}
```

##### inView()

```ts
inView(views, build): void;
```

Builds RTL that is compiled only when one of `views` is defined. Every add* call made inside
`build` is tagged with the view, and emission wraps what it wrote in `` `ifdef `` (several
views: `` `ifdef `` / `` `elsif ``, with the RTL repeated). Calls nest: an `inView()` inside
another needs both. A signal declared inside a view can be used only inside it.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `views` | `string`[] | the macros, any one of which selects the RTL |
| `build` | () => `void` | the add* calls to make in the view |

###### Returns

`void`

###### Throws

`view <name> is not a legal macro name`, or `inView: no views` for an empty list

###### Examples

**A monitor that only a simulation build compiles**

```ts
// monitor is a SaturationMonitor, with ports clk and value. Only a build that defines
// TSSV_SIM compiles the instance, and only that build reads SaturationMonitor.sv
m.inView(['TSSV_SIM'], () => {
  m.addSubmodule('u_mon', monitor, { value: 'q' })
})
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/inView.ts
`ifndef DEF__InViewExample__
`define DEF__InViewExample__
`ifdef USE_INCLUDES
`ifdef TSSV_SIM
`include "SaturationMonitor.sv"
`endif
`endif //USE_INCLUDES

module InViewExample (
    input logic clk,
    input logic rst_b,
    input logic [7:0] d,
    output logic [7:0] q
);

  always_ff @(posedge clk or negedge rst_b)
    if (!rst_b) begin
      q <= '0;
    end else begin
      q <= d;
    end

`ifdef TSSV_SIM

  SaturationMonitor u_mon (
      .value(q),
      .clk  (clk)
  );

`endif

endmodule

`endif //!DEF__InViewExample__
```

**Either of two views**

```ts
// Simulation and formal builds both compile the monitor
list.inView(['TSSV_SIM', 'TSSV_FPV'], () => {
  list.addSubmodule('u_mon', monitor, { value: 'q' })
})
```

The SystemVerilog it emits, with the RTL repeated:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/inView.ts
`ifndef DEF__ViewListExample__
`define DEF__ViewListExample__
`ifdef USE_INCLUDES
`ifdef TSSV_SIM
`include "SaturationMonitor.sv"
`elsif TSSV_FPV
`include "SaturationMonitor.sv"
`endif
`endif //USE_INCLUDES

module ViewListExample (
    input logic clk,
    input logic rst_b,
    input logic [7:0] d,
    output logic [7:0] q
);

  always_ff @(posedge clk or negedge rst_b)
    if (!rst_b) begin
      q <= '0;
    end else begin
      q <= d;
    end

`ifdef TSSV_SIM

  SaturationMonitor u_mon (
      .value(q),
      .clk  (clk)
  );

`elsif TSSV_FPV

  SaturationMonitor u_mon (
      .value(q),
      .clk  (clk)
  );

`endif

endmodule

`endif //!DEF__ViewListExample__
```

##### views()

```ts
views(branches): void;
```

Builds RTL for several views, one of which is compiled: `` `ifdef A `` / `` `elsif B `` /
`` `else ``. Each key but `default` is a view's macro; `default` is built for a build that
defines none of them, so it can tie off what the other branches drive.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `branches` | `Record`\<`string`, () => `void`\> | the add* calls for each view, and for `default` |

###### Returns

`void`

###### Throws

`views: no views` without a branch other than `default`

###### Examples

**A check's fail, tied to 0 in every build but simulation**

```ts
// check is a LimitCheck, with ports clk, rst_b, value, limit and fail. A simulation build
// drives fail from it; every other build ties fail to 0
m.views({
  TSSV_SIM: () => {
    m.addSubmodule('u_chk', check, { value: 'q', limit: 200n, fail: 'fail' })
  },
  default: () => {
    m.addAssign({ in: new Expr("1'b0"), out: 'fail' })
  }
})
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/views.ts
`ifndef DEF__ViewsExample__
`define DEF__ViewsExample__
`ifdef USE_INCLUDES
`ifdef TSSV_SIM
`include "LimitCheck.sv"
`endif
`endif //USE_INCLUDES

module ViewsExample (
    input logic clk,
    input logic rst_b,
    input logic [7:0] d,
    output logic [7:0] q,
    output logic fail
);

  always_ff @(posedge clk or negedge rst_b)
    if (!rst_b) begin
      q <= '0;
    end else begin
      q <= d;
    end

`ifdef TSSV_SIM
  const logic [7:0] const_w8u200 = 8'd200;

  LimitCheck u_chk (
      .value(q),
      .limit(const_w8u200),
      .fail (fail),
      .clk  (clk),
      .rst_b(rst_b)
  );

`else
  assign fail = 1'b0;

`endif

endmodule

`endif //!DEF__ViewsExample__
```

**A view nested in another**

```ts
// Every build registers d. A Xilinx build registers it again, and an UltraScale part, one of
// Xilinx's, a third time
nested.addSignal('d_q', { width: 8 })
nested.addRegister({ d: 'd', clk: 'clk', reset: 'rst_b', q: 'd_q' })
nested.views({
  TSSV_XILINX: () => {
    nested.addSignal('x_q', { width: 8 })
    nested.addRegister({ d: 'd_q', clk: 'clk', reset: 'rst_b', q: 'x_q' })
    nested.views({
      TSSV_ULTRASCALE: () => {
        nested.addRegister({ d: 'x_q', clk: 'clk', reset: 'rst_b', q: 'q' })
      },
      default: () => {
        nested.addAssign({ in: new Expr('x_q'), out: 'q' })
      }
    })
  },
  default: () => {
    nested.addAssign({ in: new Expr('d_q'), out: 'q' })
  }
})
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/views.ts
`ifndef DEF__NestedViewsExample__
`define DEF__NestedViewsExample__

module NestedViewsExample (
    input logic clk,
    input logic rst_b,
    input logic [7:0] d,
    output logic [7:0] q
);
  logic [7:0] d_q;

  always_ff @(posedge clk or negedge rst_b)
    if (!rst_b) begin
      d_q <= '0;
    end else begin
      d_q <= d;
    end

`ifdef TSSV_XILINX
  logic [7:0] x_q;

  always_ff @(posedge clk or negedge rst_b)
    if (!rst_b) begin
      x_q <= '0;
    end else begin
      x_q <= d_q;
    end

`ifdef TSSV_ULTRASCALE

  always_ff @(posedge clk or negedge rst_b)
    if (!rst_b) begin
      q <= '0;
    end else begin
      q <= x_q;
    end

`else
  assign q = x_q;

`endif

`else
  assign q = d_q;

`endif

endmodule

`endif //!DEF__NestedViewsExample__
```

##### activeViews

###### Get Signature

```ts
get activeViews(): readonly ViewCondition[];
```

The conditions of the view scope the next add* call goes in, outermost first; empty at the
module's top level. Framework code reads it to tag what it records, such as a check that
exists only in a simulation-only view.

###### Examples

**A harness's check() that records which checks only simulation has**

```ts
// A harness's check() records each check it adds, and whether only a simulation build has it
const checks: Array<{ name: string, simOnly: boolean }> = []
function addCheck (name: string, value: string, limit: bigint, fail: string): void {
  const simOnly = m.activeViews.some(c => 'anyOf' in c && c.anyOf.includes('TSSV_SIM'))
  checks.push({ name, simOnly })
  m.addSubmodule(`u_${name}`, check, { value, limit, fail })
}

addCheck('d_limit', 'd', 200n, 'fail')
m.views({
  TSSV_SIM: () => { addCheck('q_limit', 'q', 100n, 'sim_fail') },
  default: () => { m.addAssign({ in: new Expr("1'b0"), out: 'sim_fail' }) }
})
// checks: [{ name: 'd_limit', simOnly: false }, { name: 'q_limit', simOnly: true }]
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/activeViews.ts
`ifndef DEF__ActiveViewsExample__
`define DEF__ActiveViewsExample__
`ifdef USE_INCLUDES
`include "LimitCheck.sv"
`endif //USE_INCLUDES

module ActiveViewsExample (
    input logic clk,
    input logic rst_b,
    input logic [7:0] d,
    output logic [7:0] q,
    output logic fail,
    output logic sim_fail
);
  const logic [7:0] const_w8u200 = 8'd200;

  always_ff @(posedge clk or negedge rst_b)
    if (!rst_b) begin
      q <= '0;
    end else begin
      q <= d;
    end

  LimitCheck u_d_limit (
      .value(d),
      .limit(const_w8u200),
      .fail (fail),
      .clk  (clk),
      .rst_b(rst_b)
  );

`ifdef TSSV_SIM
  const logic [7:0] const_w8u100 = 8'd100;

  LimitCheck u_q_limit (
      .value(q),
      .limit(const_w8u100),
      .fail (sim_fail),
      .clk  (clk),
      .rst_b(rst_b)
  );

`else
  assign sim_fail = 1'b0;

`endif

endmodule

`endif //!DEF__ActiveViewsExample__
```

**The conditions at each level of nesting**

```ts
const seen: Record<string, readonly ViewCondition[]> = {}
seen.top = n.activeViews
n.addSignal('d_q', { width: 8 })
n.addRegister({ d: 'd', clk: 'clk', reset: 'rst_b', q: 'd_q' })
n.views({
  TSSV_XILINX: () => {
    n.addSignal('x_q', { width: 8 })
    n.addRegister({ d: 'd_q', clk: 'clk', reset: 'rst_b', q: 'x_q' })
    n.views({
      TSSV_ULTRASCALE: () => {
        seen.ultrascale = n.activeViews
        n.addRegister({ d: 'x_q', clk: 'clk', reset: 'rst_b', q: 'q' })
      },
      default: () => {
        seen.otherXilinx = n.activeViews
        n.addAssign({ in: new Expr('x_q'), out: 'q' })
      }
    })
  },
  default: () => {
    seen.generic = n.activeViews
    n.addAssign({ in: new Expr('d_q'), out: 'q' })
  }
})
// seen.top:         []
// seen.ultrascale:  [{ anyOf: ['TSSV_XILINX'] }, { anyOf: ['TSSV_ULTRASCALE'] }]
// seen.otherXilinx: [{ anyOf: ['TSSV_XILINX'] }, { noneOf: ['TSSV_ULTRASCALE'] }]
// seen.generic:     [{ noneOf: ['TSSV_XILINX'] }]
```

###### Returns

readonly [`ViewCondition`](#viewcondition)[]

##### setNullView()

```ts
setNullView(options?): void;
```

Opts this module into a null view: a stub with the same ports and include guard, which
[writeSystemVerilogFiles](#writesystemverilogfiles) writes to `options.nullViewDir` when it is given. A build that
reads the stub first, or finds it first on `+incdir+`, uses it in place of the module and
reads nothing below it but the interfaces of its ports.

Each output is tied to a constant, and the inputs are gathered into one `unused_inputs` net.
An interface port's signals are tied or gathered by the directions its modport gives them;
the stub includes the interface's file, as the module's own file does.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | \{ `ties?`: `Record`\<`string`, `bigint`\>; \} | `ties`: the value each output is tied to; the default is 0. A key is a port's name, or `<port>.<signal>` for an output signal of an interface port. An enum output is tied to the member whose value it is, by its full name, and a struct or union output takes only 0 (types-and-blasted-ports spec §4.4) |
| `options.ties?` | `Record`\<`string`, `bigint`\> | - |

###### Returns

`void`

###### Throws

`<module>: null view: ...` for a tie that names no output port, or a typed output's
  tie that its type doesn't take. A tie on an interface signal is checked when the null view
  is written, since the interface may be added after this call

###### Examples

**A stub with one output tied to 1**

```ts
// The stub ties ready to 1 and q, which has no tie here, to 0
m.setNullView({ ties: { ready: 1n } })
// writeExample calls m.writeSystemVerilogFiles(dir, { nullViewDir: `${dir}/null` }): the
// stub is null/NullViewExample.sv, beside the generated NullViewExample.sv
writeExample('setNullView', m, { nullViewDir: 'null' })
```

The null view it writes, null/NullViewExample.sv:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/setNullView.ts
`ifndef DEF__NullViewExample__
`define DEF__NullViewExample__

module NullViewExample (
    input logic clk,
    input logic rst_b,
    input logic [7:0] d,
    output logic [7:0] q,
    output logic ready
);
  // Null view of NullViewExample: outputs tied off, inputs unused, nothing below it
  logic unused_inputs;
  assign unused_inputs = &{1'b0, clk, rst_b, d, 1'b0};
  assign q = '0;
  assign ready = 1'd1;
endmodule

`endif //!DEF__NullViewExample__
```

**An interface port, its outputs tied through its modport**

```ts
// mem is a read-only memory bus, seen from the memory's side: ADDR and RE are its inputs, and
// DATA_RD and READY its outputs. The stub ties READY to 1 and DATA_RD to 0
server.setNullView({ ties: { 'mem.READY': 1n } })
writeExample('setNullView', server, { nullViewDir: 'null' })
```

The null view it writes, null/MemoryServer.sv:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/setNullView.ts
`ifndef DEF__MemoryServer__
`define DEF__MemoryServer__
`ifdef USE_INCLUDES
`include "memory_rd_only_32_32.sv"
`endif //USE_INCLUDES

module MemoryServer (
    input logic clk,
    input logic rst_b,
    memory_rd_only_32_32_intf.inward mem
);
  // Null view of MemoryServer: outputs tied off, inputs unused, nothing below it
  logic unused_inputs;
  assign unused_inputs = &{1'b0, clk, rst_b, mem.ADDR, mem.RE, 1'b0};
  assign mem.DATA_RD = '0;
  assign mem.READY = 1'd1;
endmodule

`endif //!DEF__MemoryServer__
```

#### Raw SystemVerilog

##### addBody()

```ts
addBody(body, opts?): void;
```

Append a raw SystemVerilog snippet to this module's body.

By default (`indentMode: 'relative'`), the snippet is normalized before
being appended:
- Leading and trailing blank lines are removed.
- The minimum indentation shared by all non-empty lines is stripped,
  so indentation is computed relative to the snippet's own left margin.
- Three spaces of indentation are added to every line so the result sits
  correctly inside the generated `module … endmodule` block.
- A single trailing newline is guaranteed.

This makes it safe to pass indented template literals directly from
TypeScript without worrying about the surrounding indentation level.

Pass `indentMode: 'verbatim'` to append the string exactly as-is, skipping
the indent stripping and re-indentation. The trim and newline options still
apply in verbatim mode.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `body` | `string` | SystemVerilog text to append. |
| `opts?` | \{ `indentMode?`: `"relative"` \| `"verbatim"`; `trimLeadingBlankLines?`: `boolean`; `trimTrailingBlankLines?`: `boolean`; `ensureTrailingNewline?`: `boolean`; \} | Optional settings. |
| `opts.indentMode?` | `"relative"` \| `"verbatim"` | `'relative'` (default) strips and re-indents relative to the snippet's own minimum indent; `'verbatim'` appends without modifying indentation. |
| `opts.trimLeadingBlankLines?` | `boolean` | Remove blank lines at the start of the snippet before processing. Defaults to `true`. |
| `opts.trimTrailingBlankLines?` | `boolean` | Remove blank lines at the end of the snippet before processing. Defaults to `true`. |
| `opts.ensureTrailingNewline?` | `boolean` | Guarantee the appended text ends with a newline. Defaults to `true`. |

###### Returns

`void`

###### Remarks

Use it for logic the `add*()` builders can't express. The text isn't parsed here, but
[Module.writeSystemVerilogFiles](#writesystemverilogfiles) checks the module's SV, raw text included: it must
parse, and every always block in it is checked against the SV guide.

###### Example

**A function and a use of it**

```ts
// The template literal's own indentation is stripped, and the text re-indented
m.addBody(`
    function automatic logic parity_of(input logic [7:0] d);
      return ^d;
    endfunction

    assign parity = parity_of(data);
`)
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addBody.ts
`ifndef DEF__BodyExample__
`define DEF__BodyExample__

module BodyExample (
    input logic [7:0] data,
    output logic parity
);

  function automatic logic parity_of(input logic [7:0] d);
    return ^d;
  endfunction

  assign parity = parity_of(data);

endmodule

`endif //!DEF__BodyExample__
```

##### addBodyLine()

```ts
addBodyLine(line): void;
```

Append a single pre-formatted SystemVerilog line to this module's body.

The line is appended verbatim with a trailing newline added. No indentation
normalization is performed — the caller is responsible for any leading
whitespace. Use [addBody](#addbody) when passing multi-line template literals
that benefit from automatic indent stripping.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `line` | `string` | A single line of SystemVerilog text (no trailing newline needed). |

###### Returns

`void`

###### Example

**One assign, indented by the caller**

```ts
m.addBodyLine('   assign y = ~a;')
```

The SystemVerilog it emits:

```sv
// Generated by TSSV. Don't edit this file: change its generator and regenerate.
// Generator: Module, tssv ts/doc-examples/core/addBodyLine.ts
`ifndef DEF__BodyLineExample__
`define DEF__BodyLineExample__

module BodyLineExample (
    input  logic a,
    output logic y
);

  assign y = ~a;

endmodule

`endif //!DEF__BodyLineExample__
```

#### Output and utilities

##### setVerilogParameter()

```ts
setVerilogParameter(param): void;
```

Marks a parameter to be passed as a SystemVerilog parameter override, `#(.P(value))`, wherever
this module is instantiated.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `param` | `string` | the name of a key of [Module.params](#params-2) |

###### Returns

`void`

###### Remarks

TSSV modules resolve their own parameters during elaboration and declare no SV `parameter`s,
so this only makes sense for a module imported with
[Module.addSystemVerilogSubmodule](#addsystemverilogsubmodule), which does declare it. A string value is passed
quoted (`doc/framework/concepts.md` §2, "SystemVerilog parameters").

###### Throws

`<param> does not exist!` if the parameter is not an own key of the parameter bag

###### Throws

`unsupported type of parameter <param> in setVerilogParameter()` if its value isn't a
string, number or bigint

##### setFormatterConfig()

```ts
static setFormatterConfig(config): void;
```

Sets how [Module.writeSystemVerilogFiles](#writesystemverilogfiles) formats the SV it writes, for every module.
The default runs Verible and throws if it fails: `{ engine: 'verible', failOnFormatError: true }`.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `config` | [`FormatterConfig`](#formatterconfig) | the formatter configuration; it replaces the whole previous one |

###### Returns

`void`

##### nameHash()

```ts
protected nameHash(value): string;
```

The hash a derived module name holds for a value that can't go into it as is: 41 bits of the
SHA-256 of the value's canonical JSON, as 8 lowercase base-36 characters (2^41 < 36^8). Text
that refers to the hash in a module's name, such as a parameter comment, should use it too.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `value` | `unknown` | the parameter value |

###### Returns

`string`

8 characters from `0-9a-z`

##### bitWidth()

```ts
bitWidth(a, isSigned?): number;
```

get the number of bits need to represent an integer value

###### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `a` | `number` \| `bigint` | `undefined` | the value to determine the bit width of |
| `isSigned` | `boolean` | `false` | whether the value should be treated as a signed number |

###### Returns

`number`

the minimum bit width needed to represent the value. Signed, or for a negative
value, that includes a sign bit

###### Example

```typescript
this.bitWidth(255)       // 8
this.bitWidth(128, true) // 9: a sign bit too
this.bitWidth(-8)        // 4
```

##### debug()

```ts
debug(): void;
```

print some debug information to the console: the module's name, parameters, ports,
signals and body text

###### Returns

`void`

##### formatParametersForComment()

```ts
protected formatParametersForComment(params?, opts?): string;
```

Flatten parameters into `// key.path = value` lines.
Good for embedding at the top of generated Verilog.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `params` | [`NamedParameters`](#namedparameters) | the parameters to list; default the module's |
| `opts?` | \{ `prefix?`: `string`; `skipName?`: `boolean`; \} | - |
| `opts.prefix?` | `string` | the text before each `key = value`; default `// ` |
| `opts.skipName?` | `boolean` | leave out `name`; default `true` |

###### Returns

`string`

one indented line per parameter, joined with newlines

###### Remarks

Keys are sorted; a nested object's keys are joined with `.`, and `undefined` values are left
out. A subclass overrides it to shorten a parameter, as [Registers.RegisterBlock](Registers.md#registerblock) does
for its register map.

##### writeSystemVerilogFiles()

```ts
writeSystemVerilogFiles(outDir, options?): string[];
```

Writes this module and everything it reaches one definition per file: `<outDir>/<name>.sv`
for each module and each interface, each defined once.

Each file starts with its file header, then sits inside an include guard, `DEF__<name>__` for
what it defines. A module's file includes the files of the interfaces it uses, through an
instance or [usePackage](#usepackage), and the modules it instantiates directly. An interface's file
includes the files of the other interfaces whose types its own types use
([Interface.types](#types)):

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

A module with no interfaces and no submodules, and an interface whose types use no other
interface's, has the file header and the guard only. The guard lets a file be reached more than once, from two parents or from the
command line as well, and still define its module once.

The file header traces the file back to the code that built it (`doc/framework/concepts.md`
§7). Its Generator line names the class, the repo its source is in (the `name` in the nearest
`package.json`) and its source file. Its Spec line, when the class names one with
[Module.spec](#spec-1), names the class's spec. It holds no commit hash, date or absolute path,
so every run writes the same file.

```typescript
const files = top.writeSystemVerilogFiles('build/rtl')   // leaves first, top last
```

The files can be built two ways:
- With `USE_INCLUDES`, name only the top file and let the includes find the rest:
  `verilator --lint-only +define+USE_INCLUDES +incdir+build/rtl build/rtl/top.sv`
- Without it, name every file, on the command line or in a filelist:
  `verilator --lint-only <every path in files>`

The files a module imported with `addSystemVerilogSubmodule()` reads are written untouched,
each once, under its own name, inside its `SVIMPORT__<file name without extension>__` guard
and nothing else. A generated file never wraps one: the `DEF__` guard is for generated SV
only. A module that instantiates an imported one includes all of that import's files, in
order. Two different imported files that would share a guard throw, naming both. An imported
module has no generated SV of its own, so calling this on one throws: write the module that
instantiates it instead.

A module that declares port contracts ([addNoCombinationalPathContract](#addnocombinationalpathcontract)) also gets
`<outDir>/<name>.contracts.json`, which holds the wrappers scripts/check-port-contracts.mjs
lints to check them. It isn't SV, so it isn't among the paths returned.

**Views** ([inView](#inview), [views](#views); `doc/framework/concepts.md` §9). A file that only
views reach is included under those views' `` `ifdef ``s, so a module with views must be
built with `USE_INCLUDES`: then a build reads only the files its views need. The returned
paths are every file, including those only a view needs, so a build that names every file
reads them all.
- A module with views also gets `<outDir>/<name>.views.json`: the sets of macros, besides
  none, that its views are checked with ([defineBuild](#definebuild)). `npm run check:generated-sv`
  and `npm run lint:sv` lint each top with every set of every module it reaches. It isn't
  SV, so it isn't among the paths returned.
- A module that only unlinted views reach ([defineView](#defineview)) is written without the
  SV-guide check, and its header has one more line, `// tssv: unchecked: ...`, which
  `npm run check:generated-sv`'s scans skip it by.
- `options.nullViewDir` names a folder for the null view of each module this call writes
  that opted into one ([setNullView](#setnullview)).

Generated names must be legal SystemVerilog identifiers, because they name files and macros.
No two files' names may differ only in case, because they are one file on macOS and Windows.
Each name is written once. Elaboration ([addSubmodule](#addsubmodule), [addInterface](#addinterface)) checks
that two modules, or two interfaces, with one name are one definition: the same class with the
same parameter values. Two `Module` or `Interface` objects built directly, not through a class,
have no parameters that describe them, so here they must also write the same SV, apart from the
comment that lists their parameters, and two interfaces must use the same types. Where a
module isn't written, as a second object of a name or in `options.omit`, the modules and
interfaces below it are compared in the same way. Files already in
`outDir` that this call doesn't write are left in place. Every file is generated before
any is written, so a call that throws writes nothing.

`options.omit` names modules written somewhere else, such as a testbench's DUT, which the
testbench generator writes once per configuration to a folder of its own
(`tssv/lib/tb/testbenchGenerator`). An omitted module is still included by the module that
instantiates it, but neither it nor anything below it is written here, unless another
module that is written instantiates that too. A build then puts the other folder on the
include path as well. Each omitted module must be one this module reaches, and can't be this
module itself.

Each module it writes is checked against the SV guide first: `verible-verilog-syntax`
parses the module's SV, and every always block in it is checked, whether a builder or raw
SV ([addBody](#addbody)) wrote it. A syntax error or a broken rule throws, and the error lists
every violation in the module. The check runs before formatting, and throws whatever the
formatter configuration says, `failOnFormatError: false` and `engine: 'off'` included. The
module's signal table says which signals are resets (`isReset`), of which kind, and which
are constants. The rules:
- COMB-2: a local declared with an initializer must be `automatic`.
- COMB-3: no nonblocking assignments in a combinational block: `always_comb`, `always @*`,
  or `always` with a list of levels. `<=` as a comparison, as in `if (a <= b)`, is fine.
- SEQ-1: in a sequential block (`always_ff`, or `always` with an edge), `=` only for the
  block's own locals; every other assignment uses `<=`.
- SEQ-4: a sequential block has one clock, on `posedge` or `negedge`. Every term of its
  event control that isn't a reset is a clock.
- SEQ-5: an async reset is in the event control, on its active edge; a sync reset isn't.
- SEQ-6: in a reset branch, no assignment reads one of the module's signals, ports or
  interfaces. Constants, parameters and enum values are fine. A reset branch is the `if`
  branch of `if (!rst_n)` or the `else` branch of `if (rst_n)`; for an active-high reset, of
  `if (rst)` or `if (!rst)`.
- RST-2: the module's sequential blocks use one reset kind.
- RST-4: a reset isn't generated in logic. This covers each reset that isn't an input port,
  and each signal bound to a submodule's reset port. Each must be driven by a submodule
  output or a sequential block, or be assigned one of those or an input: as it is, one bit
  of it, or inverted (`!r`, `~r`). A reset assigned a literal of 0s and 1s, such as `1'b1`,
  is tied off, which passes.
- RST-5: every flop has an async reset: each register a sequential block assigns is assigned
  in the reset branch of an async reset, unless a reset waiver ([addResetWaiver](#addresetwaiver)) names
  it. A sync reset doesn't count. Each waiver must name such a flop. A module marked as a
  testbench (`markTestbench()`, `tssv/lib/tb/testbench`) is exempt.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `outDir` | `string` | the directory to write to, created if it doesn't exist |
| `options` | \{ `omit?`: [`Module`](#module)\<[`NamedParameters`](#namedparameters), [`IOSignals`](#iosignals)\>[]; `nullViewDir?`: `string`; \} | `omit`: modules written somewhere else, included but not written here; `nullViewDir`: the folder for the null views ([setNullView](#setnullview)) |
| `options.omit?` | [`Module`](#module)\<[`NamedParameters`](#namedparameters), [`IOSignals`](#iosignals)\>[] | - |
| `options.nullViewDir?` | `string` | - |

###### Returns

`string`[]

the paths written, each after every file it includes, so this module's is last

###### Throws

`writeSystemVerilogFiles: <name> was imported with addSystemVerilogSubmodule(), ...`
when called on an imported module, and `writeSystemVerilogFiles: <top> can't omit ...` for an
omitted module that is this module or one it doesn't reach

###### Throws

`<module>: <violation>`, or `<module>: <n> SV-guide violations: ...`, for a module whose SV
doesn't parse or breaks one of the rules above

###### Throws

`writeSystemVerilogFiles: <name>: the spec of <class>, <path>, isn't in <repo>` for a
class whose [Module.spec](#spec-1) doesn't exist

###### Throws

`writeSystemVerilogFiles: ... can't name a file and its include guard: ...` for a name
that isn't a legal identifier, `writeSystemVerilogFiles: ... and ... would be written to ...`
for two names that differ only in case, and `writeSystemVerilogFiles: <file> and <file> would
both be guarded by <guard>, ...` for two imported files that would share a guard

###### Throws

`writeSystemVerilogFiles: two different modules are named <name>: ...` (or
`interfaces`) for two `Module` or `Interface` objects built directly that share a name but
write different SV, for two interfaces with one name that use different types, or for two
objects whose parameters changed after elaboration's check; below a module that isn't written
too

###### Throws

`writeSystemVerilogFiles: <module or interface> has the name of the SV interface of
interface <name>, ...` for a module or interface named as an interface's
[Interface.svInterfaceName](#svinterfacename)

###### Throws

`<module or interface>.<signal>: a signal can't have type 'enum'; ...` for a port or
signal given `type: 'enum'` past the type check

###### Throws

`<port>: Array IOs not supported` for a port with `isArray`, `<name> has role/modport
inconsistency` or `<name> : inconsistent modports` for an interface port whose role names no
modport, and an error naming the declaration for a bad attribute (an illegal name, a string
holding a quote, backslash or newline, an unsupported value, or any attribute on an interface signal)

###### Throws

`<module>: parameter <name> ...` for a parameter written as a localparam whose name is a
port's, a signal's, an interface or submodule instance's, or an SV keyword, or one that
[Module.localparams](#localparams-1) adds that can't be written; and `<package>: parameter <name> ...`
for an interface's constant that clashes with one of its package's types or enum members, or
an SV keyword, or that [Interface.localparams](#localparams) adds and can't be written

###### Throws

`writeSystemVerilogFiles: packages <A> -> <B> -> <A> use each other's types in a
cycle, ...` for interfaces whose types use each other's, since a cycle has no file order

###### Throws

`<module>: port <name> has type <type>, which belongs to module <owner>: ...` (MOD-7)
for a port of a module's own type ([Module.addType](#addtype-1)), and so for an interface's signal,
as `<interface>: signal <name> has ...`, or another module's signal; and `... which belongs to
no interface or module: ...` for a type that no `addType()` added

###### Throws

`<module>: <type or enum member> and <a port, a signal, ...> share the name <name>,
...` for a type or enum member of the module's own named as a port, a signal, or an interface
or submodule instance

###### Throws

`writeSystemVerilogFiles: module <name> names package <package>, but ...` for a module
whose text names `<package>::` of a package this call writes, without an instance of its
interface or a [usePackage](#usepackage) declaration. A package this call doesn't write isn't
checked, and fails in lint instead

###### Throws

the formatter's diagnostic, if it fails and `failOnFormatError` is true (the default)

#### Constructors

##### Constructor

```ts
new Module<P, IO>(
   params?, 
   IOs?, 
   signals?, 
   body?
): Module<P, IO>;
```

base constructor

###### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `params` | `P` | `...` | parameter value bundle. Without a `name`, the module name is `<ClassName>_` followed by one segment per other key, sorted by key (`doc/framework/concepts.md` §2). Only a class that takes a name ([Module.takesName](#takesname-1)) may set it. A class passes its caller's `name` on, as `name: params.name`, whether it takes one or not, so that a name given past the type reaches the check |
| `IOs` | `IO` | `...` | IO port bundle |
| `signals` | [`Signals`](#signals) | `{}` | signal bundle: internal signals declared up front |
| `body` | `string` | `''` | SystemVerilog body text, emitted verbatim in the module body |

###### Returns

[`Module`](#module)\<`P`, `IO`\>

###### Throws

`<Class>: got name <name>, but the class takes no name` for a `name` given to a class
that hasn't opted in to one

#### Properties

| Property | Modifier | Type | Description |
| ------ | ------ | ------ | ------ |
| <a id="name-3"></a> `name` | `readonly` | `string` | name contains the resulting SystemVerilog module name: `params.name` if it is set, which only a class that takes a name allows ([Module.takesName](#takesname-1)), otherwise one derived from the class name and the parameter values (`doc/framework/concepts.md` §2) |
| <a id="params-2"></a> `params` | `protected` | `P` | the module's parameters, as passed to the constructor, with `name` set to the module name |
| <a id="ios"></a> `IOs` | `protected` | `IO` | the module's plain ports, by name. A subclass may assign it in its constructor, after `super()` |
| <a id="submodules"></a> `submodules` | `protected` | `Record`\<`string`, \{ `module`: [`Module`](#module); `bindings`: `Record`\<`string`, `string` \| [`Sig`](#sig) \| `bigint`\>; \}\> | the submodule instances [Module.addSubmodule](#addsubmodule) added, by instance name |
| <a id="interfaces-1"></a> `interfaces` | `protected` | [`Interfaces`](#interfaces) | the interface instances [Module.addInterface](#addinterface) added, by instance name: its interface ports and local bundles |
| <a id="spec-1"></a> `spec?` | `static` | `string` | The path of this class's spec, relative to its repo: the folder of the `package.json` nearest the class's source file. A module class sets it once, as `static spec = 'doc/modules/AFIFO/AFIFO-spec.md'`, and [Module.writeSystemVerilogFiles](#writesystemverilogfiles) names it on the Spec line in the file header of each file the class generates. The spec must exist. A class that only inherits a spec from the class it extends gets no Spec line. |
| <a id="takesname-1"></a> `takesName?` | `static` | `boolean` | Opts the class in to a `name` in its parameters, which is then its module name as given. A class sets it once, as `static takesName = true`, and its parameters type extends [NamedParameters](#namedparameters) instead of [TSSVParameters](#tssvparameters), so that callers can pass a name. A subclass inherits it. `Module` used directly takes a `name` too. Every other class gets the name derived from its parameters, and its constructor throws on a `name` (`doc/framework/concepts.md` §2). A class opts in when something outside TSSV refers to it by name, such as a testbench top, or when it builds a short name itself because the derived one is unwieldy. Either way the name must differ for each set of parameter values its instances in one design take: the check of [Module.addSubmodule](#addsubmodule) throws on one name with two parameter sets. |
| <a id="localparams-1"></a> `localparams?` | `static` | [`LocalparamRequest`](#localparamrequest) | The parameters the class writes as localparams beyond the default, and those it leaves out (types-and-blasted-ports spec §6). A module writes its parameters as localparams at the top of its body, below the parameter comment, for its own body text and for hand-written SV such as a testbench, which reads one through the hierarchy, as `u_fifo.depth`. It never writes an SV `parameter`. By default each parameter whose value is a whole number or a bigint is written as a `longint`, a [Bits](#bits) as `logic [width-1:0]`, and a boolean as `bit`, and no other; `name` never is. A class sets it once, as `static localparams = { add: ['mode'], omit: ['type'] }`, and a subclass inherits it. A module imported with [Module.addSystemVerilogSubmodule](#addsystemverilogsubmodule) writes none. |

## Interfaces

### TSSVParameters

A module's or interface's parameters, the first argument of its class's constructor. Each class
extends it with its own keys. A class whose parameters extend it takes no `name`: its module
name, or its interface's name, is derived from its parameters (`doc/framework/concepts.md` §2).
A class that takes a `name` extends [NamedParameters](#namedparameters) instead.

#### Extended by

- [`Memory_Parameters`](Memory.md#memory_parameters)

#### Indexable

```ts
[name: string]: ParameterValue | undefined
```

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="name"></a> `name?` | `undefined` | not taken: the name is derived from the parameters. Passing one fails to compile. If the type is bypassed, the constructor throws if the class passes the name on to `super()`, as TSSV's modules do. TSSV's own interface classes don't pass it on, so for them it has no effect. A class opts in to `name` with `static takesName = true` and parameters that extend [NamedParameters](#namedparameters) |

***

### NamedParameters

The parameters of a class that takes a `name`: one that sets `static takesName = true`
([Module.takesName](#takesname-1), [Interface.takesName](#takesname)). A class opts in when something outside
TSSV refers to it by name, or when the class builds a short name itself because the derived one
is unwieldy. Either way the name must differ for each set of parameter values that the class's
instances in one design take (`doc/framework/concepts.md` §2).

#### Extended by

- [`RegisterBlockParameters`](Registers.md#registerblockparameters)

#### Indexable

```ts
[name: string]: ParameterValue | undefined
```

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="name-1"></a> `name?` | `string` | the SystemVerilog module name, or the SV interface's name, as given. Without it, the name is derived from the class name and the other parameters' values (`doc/framework/concepts.md` §2); a module's constructor then sets it |

***

### baseSignal

signal parameters, shared by [Signal](#signal) and [IOSignal](#iosignal)

#### Extended by

- [`IOSignal`](#iosignal)
- [`Signal`](#signal)

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="type"></a> `type?` | \| `"logic"` \| `"reg"` \| `"wire"` \| [`SVType`](Types.md#abstract-svtype) \| `"const logic"` | the declaration's SystemVerilog type; default `'logic'`. `'const logic'` is a constant's, set by [Module.addConstSignal](#addconstsignal). A type of an interface's package, such as `{ type: bus.types.word_t }`, is declared by its full name, `PacketBus_d8::word_t`, and the module's file includes the package's file (types-and-blasted-ports spec §5.1). A module's own type ([Module.addType](#addtype-1)), which only its signals take, is declared by its bare name. A type sets the width: a typed signal takes no `width` or `isSigned` |
| <a id="width-1"></a> `width?` | `number` | the width in bits; default 1. A width over 1 is declared `[width-1:0]`. A typed signal's is its type's |
| <a id="isclock"></a> `isClock?` | `"posedge"` \| `"negedge"` | marks a clock and its active edge. [Module.addRegister](#addregister) and [Module.addSequentialAlways](#addsequentialalways) need it on their `clk` |
| <a id="isreset"></a> `isReset?` | `"lowasync"` \| `"highasync"` \| `"lowsync"` \| `"highsync"` | marks a reset: its active level, and whether it is asynchronous (in the `always_ff` event control) or synchronous. The builders that take a `reset` read its polarity from here |
| <a id="issigned"></a> `isSigned?` | `boolean` | declares the signal `signed` |
| <a id="isarray"></a> `isArray?` | `bigint` | makes an internal signal an unpacked array of this many entries, `name [0:N-1]`. Ports can't be arrays |
| <a id="description"></a> `description?` | `string` | a description of the signal for readers and tools; the core doesn't emit it |
| <a id="attributes"></a> `attributes?` | [`SVAttributes`](#svattributes) | attributes emitted in front of the declaration, as `(* name = value *)`. Not supported on interface signals. |

***

### IOSignal

defines an IO signal (a.k.a port of the the TSSV module)

#### Extends

- [`baseSignal`](#basesignal)

#### Properties

| Property | Type | Description | Inherited from |
| ------ | ------ | ------ | ------ |
| <a id="type-1"></a> `type?` | \| `"logic"` \| `"reg"` \| `"wire"` \| [`SVType`](Types.md#abstract-svtype) \| `"const logic"` | the declaration's SystemVerilog type; default `'logic'`. `'const logic'` is a constant's, set by [Module.addConstSignal](#addconstsignal). A type of an interface's package, such as `{ type: bus.types.word_t }`, is declared by its full name, `PacketBus_d8::word_t`, and the module's file includes the package's file (types-and-blasted-ports spec §5.1). A module's own type ([Module.addType](#addtype-1)), which only its signals take, is declared by its bare name. A type sets the width: a typed signal takes no `width` or `isSigned` | [`baseSignal`](#basesignal).[`type`](#type) |
| <a id="width-2"></a> `width?` | `number` | the width in bits; default 1. A width over 1 is declared `[width-1:0]`. A typed signal's is its type's | [`baseSignal`](#basesignal).[`width`](#width-1) |
| <a id="isclock-1"></a> `isClock?` | `"posedge"` \| `"negedge"` | marks a clock and its active edge. [Module.addRegister](#addregister) and [Module.addSequentialAlways](#addsequentialalways) need it on their `clk` | [`baseSignal`](#basesignal).[`isClock`](#isclock) |
| <a id="isreset-1"></a> `isReset?` | `"lowasync"` \| `"highasync"` \| `"lowsync"` \| `"highsync"` | marks a reset: its active level, and whether it is asynchronous (in the `always_ff` event control) or synchronous. The builders that take a `reset` read its polarity from here | [`baseSignal`](#basesignal).[`isReset`](#isreset) |
| <a id="issigned-1"></a> `isSigned?` | `boolean` | declares the signal `signed` | [`baseSignal`](#basesignal).[`isSigned`](#issigned) |
| <a id="isarray-1"></a> `isArray?` | `bigint` | makes an internal signal an unpacked array of this many entries, `name [0:N-1]`. Ports can't be arrays | [`baseSignal`](#basesignal).[`isArray`](#isarray) |
| <a id="description-1"></a> `description?` | `string` | a description of the signal for readers and tools; the core doesn't emit it | [`baseSignal`](#basesignal).[`description`](#description) |
| <a id="attributes-1"></a> `attributes?` | [`SVAttributes`](#svattributes) | attributes emitted in front of the declaration, as `(* name = value *)`. Not supported on interface signals. | [`baseSignal`](#basesignal).[`attributes`](#attributes) |
| <a id="direction"></a> `direction` | [`PortDirection`](#portdirection) | the port's direction, seen from inside the module | - |

***

### SVImportOptions

options for `Module.addSystemVerilogSubmodule()`

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="modulename"></a> `moduleName` | `string` | the module to instantiate, which one of the files must declare. Required: it's never inferred |

***

### Signal

An internal signal of a module: the second argument of [Module.addSignal](#addsignal)

#### Extends

- [`baseSignal`](#basesignal)

#### Properties

| Property | Type | Description | Inherited from |
| ------ | ------ | ------ | ------ |
| <a id="type-4"></a> `type?` | \| `"logic"` \| `"reg"` \| `"wire"` \| [`SVType`](Types.md#abstract-svtype) \| `"const logic"` | the declaration's SystemVerilog type; default `'logic'`. `'const logic'` is a constant's, set by [Module.addConstSignal](#addconstsignal). A type of an interface's package, such as `{ type: bus.types.word_t }`, is declared by its full name, `PacketBus_d8::word_t`, and the module's file includes the package's file (types-and-blasted-ports spec §5.1). A module's own type ([Module.addType](#addtype-1)), which only its signals take, is declared by its bare name. A type sets the width: a typed signal takes no `width` or `isSigned` | [`baseSignal`](#basesignal).[`type`](#type) |
| <a id="width-3"></a> `width?` | `number` | the width in bits; default 1. A width over 1 is declared `[width-1:0]`. A typed signal's is its type's | [`baseSignal`](#basesignal).[`width`](#width-1) |
| <a id="isclock-2"></a> `isClock?` | `"posedge"` \| `"negedge"` | marks a clock and its active edge. [Module.addRegister](#addregister) and [Module.addSequentialAlways](#addsequentialalways) need it on their `clk` | [`baseSignal`](#basesignal).[`isClock`](#isclock) |
| <a id="isreset-2"></a> `isReset?` | `"lowasync"` \| `"highasync"` \| `"lowsync"` \| `"highsync"` | marks a reset: its active level, and whether it is asynchronous (in the `always_ff` event control) or synchronous. The builders that take a `reset` read its polarity from here | [`baseSignal`](#basesignal).[`isReset`](#isreset) |
| <a id="issigned-2"></a> `isSigned?` | `boolean` | declares the signal `signed` | [`baseSignal`](#basesignal).[`isSigned`](#issigned) |
| <a id="isarray-2"></a> `isArray?` | `bigint` | makes an internal signal an unpacked array of this many entries, `name [0:N-1]`. Ports can't be arrays | [`baseSignal`](#basesignal).[`isArray`](#isarray) |
| <a id="description-2"></a> `description?` | `string` | a description of the signal for readers and tools; the core doesn't emit it | [`baseSignal`](#basesignal).[`description`](#description) |
| <a id="attributes-2"></a> `attributes?` | [`SVAttributes`](#svattributes) | attributes emitted in front of the declaration, as `(* name = value *)`. Not supported on interface signals. | [`baseSignal`](#basesignal).[`attributes`](#attributes) |
| <a id="value-1"></a> `value?` | `bigint` \| `bigint`[] | a constant's value, set by [Module.addConstSignal](#addconstsignal) and [Module.addConstSignals](#addconstsignals) | - |

***

### OperationIO

The `io` of [Module.addAdder](#addadder), [Module.addSubtractor](#addsubtractor) and [Module.addMultiplier](#addmultiplier)

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="a"></a> `a` | `string` \| `bigint` \| [`Sig`](#sig) | the first operand: a signal, or a literal written at its own width |
| <a id="b"></a> `b` | `string` \| `bigint` \| [`Sig`](#sig) | the second operand: a signal, or a literal written at its own width |
| <a id="result"></a> `result?` | `string` \| [`Sig`](#sig) | the output, an existing signal or port; the operation is computed at its width. Default: a new signal sized to hold every result, named `prod_<a>x<b>`, `sum_<a>x<b>` or `diff_<a>x<b>`, with each `.` of an operand such as `bus.len` written `_` |

***

### MuxIO

The `io` of [Module.addMux](#addmux): the inputs, the select, the output and the default

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="in"></a> `in` | (`string` \| [`Sig`](#sig) \| [`Expr`](#expr))[] | the inputs, at least two: input `i` is selected when `sel` is `i`. A signal input narrower than `out` is extended to it, with the input's signedness; one wider than `out` is an error. An `Expr` input is used as given |
| <a id="sel"></a> `sel` | `string` \| [`Sig`](#sig) \| [`Expr`](#expr) | the select. A signal needs at least `ceil(log2(in.length))` bits; a wider one is sliced to its low bits. An `Expr` is used as given |
| <a id="out"></a> `out` | `string` \| [`Sig`](#sig) | the output, an existing signal or port. A `wire` or untyped one becomes `logic` |
| <a id="default"></a> `default?` | `string` \| [`Sig`](#sig) \| [`Expr`](#expr) | what `out` takes for a `sel` past the last input; default all X |

***

### RegisterIO

The `io` of [Module.addRegister](#addregister): the register's inputs, its output, and its reset value

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="d"></a> `d` | `string` \| [`Sig`](#sig) \| [`Expr`](#expr) | the D input: a signal, or an expression. With an expression, `q` is required |
| <a id="clk"></a> `clk` | `string` \| [`Sig`](#sig) | the clock; it must carry `isClock` metadata, whose edge the register uses |
| <a id="reset"></a> `reset?` | `string` \| [`Sig`](#sig) | the reset; it must carry `isReset` metadata, which gives its polarity and whether it is asynchronous. Without it, the register has no reset, and needs a reset waiver ([Module.addResetWaiver](#addresetwaiver)); so does a register with a sync reset (SV guide RST-5) |
| <a id="resetval"></a> `resetVal?` | `bigint` | the value `q` takes on reset; default 0, written as `'0`. Any other value is written as a literal sized to `q`. It must be a bigint constant (SV guide SEQ-6) |
| <a id="en"></a> `en?` | `string` \| [`Sig`](#sig) \| [`Expr`](#expr) | the clock enable: `q` loads `d` only while it is high. Without it, `q` loads `d` on every clock edge |
| <a id="q"></a> `q?` | `string` \| [`Sig`](#sig) | the Q output, an existing signal or port. Default: a new internal signal `<d>_q` with `d`'s width, signedness and other metadata, except its attributes. A `.` in `<d>` is written `_`: `word.head.dest` gives `word_head_dest_q` |

***

### FormatterConfig

How [Module.writeSystemVerilogFiles](#writesystemverilogfiles) formats the SV it writes: [Module.setFormatterConfig](#setformatterconfig)

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="engine"></a> `engine` | `"internal"` \| `"off"` \| `"verible"` | `'verible'` runs `verible-verilog-format`; `'internal'` and `'off'` leave the text as generated |
| <a id="veriblepath"></a> `veriblePath?` | `string` | the formatter binary; default `verible-verilog-format` on `PATH` |
| <a id="veribleflags"></a> `veribleFlags?` | `string`[] | extra command-line flags for the formatter |
| <a id="failonformaterror"></a> `failOnFormatError?` | `boolean` | on a formatter failure (Verible missing, a timeout, a crash, or a syntax error), throw rather than warn and return the text unformatted. It covers only the formatter: a syntax error in a module fails the check `writeSystemVerilogFiles()` runs on that module first, whatever this says. |
| <a id="formattimeoutms"></a> `formatTimeoutMs?` | `number` | how long the formatter may run on one file, in milliseconds; default 60000 |

***

### LocalparamRequest

What a class asks of its localparams beyond the default, as [Module.localparams](#localparams-1) sets it
(types-and-blasted-ports spec §4.3). By default each parameter whose value is a whole number, a
bigint, a [Bits](#bits) or a boolean is written, and no other.

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="add"></a> `add?` | readonly `string`[] | parameters written that aren't by default: a string, or an array of whole numbers and bigints |
| <a id="omit"></a> `omit?` | readonly `string`[] | parameters left out, such as one whose name clashes with a port's, or a number that isn't whole, which no localparam holds (`omit` wins over `add`) |

***

### PackageRef

What [Module.usePackage](#usepackage) returns: the full names of what a package holds

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="ref"></a> `ref` | (`name`) => `string` | The full name, `<package>::<name>`, of one of the package's constants, types or enum members. Throws on a name the package doesn't hold. |

***

### ResetWaiver

A flop that may go without an async reset (SV guide RST-5), and why.

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="register"></a> `register` | `string` | the register as the SV writes it, with any member selects: `data_q`, `mem`, `bus.DATA_RD` |
| <a id="reason"></a> `reason` | `string` | why it needs no async reset |

***

### ViewOptions

How a view's RTL is checked

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="lint"></a> `lint?` | `boolean` | whether the view's RTL is linted and checked against the SV guide (default true). A simulation-only view (#232) sets it false: the modules reached only through it are written unchecked, and builds that leave its macro undefined never read them. |

## Type Aliases

### IntRange

```ts
type IntRange<START, END, ARR, ACC> = ARR["length"] extends END ? ACC | START | END : IntRange<START, END, [...ARR, 1], ARR[START] extends undefined ? ACC : ACC | ARR["length"]>;
```

IntRange type allows specifify a type that allows a range of integer values
Used in Parameter types on TSSV modules where the parameters have range restrictions

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| `START` *extends* `number` | - |
| `END` *extends* `number` | - |
| `ARR` *extends* `unknown`[] | \[\] |
| `ACC` *extends* `number` | `never` |

***

### ParameterValue

```ts
type ParameterValue = 
  | string
  | boolean
  | bigint
  | IntRange<number, number>
  | bigint[]
  | string[]
  | IntRange<number, number>[]
  | Bits
  | object;
```

A value a module parameter can take: an entry of [TSSVParameters](#tssvparameters)

***

### SVAttributes

```ts
type SVAttributes = Record<string, string | number | bigint | true>;
```

SystemVerilog attributes for a signal or port declaration, keyed by attribute name.
A string value is emitted quoted, a number or bigint bare, and `true` as the name alone.

#### Example

```typescript
this.addSignal('mem', { width: 8, isArray: 4n, attributes: { ram_style: 'distributed' } })
// (* ram_style = "distributed" *) logic [7:0] mem[0:3];
```

***

### PortDirection

```ts
type PortDirection = "input" | "output" | "inout";
```

The direction of a port, or of an interface signal in a modport

***

### IOSignals

```ts
type IOSignals = Record<string, IOSignal>;
```

The IO interface bundle of a TSSV Module

***

### ExprParams

```ts
type ExprParams = Record<string, string | number | bigint>;
```

The parameters of an [Expr](#expr) built from a function: the function's argument

***

### Signals

```ts
type Signals = Record<string, Signal | undefined>;
```

A module's internal signals, by name

***

### Interfaces

```ts
type Interfaces = Record<string, Interface>;
```

A module's interface instances, by instance name

***

### ViewCondition

```ts
type ViewCondition = 
  | {
  anyOf: readonly string[];
}
  | {
  noneOf: readonly string[];
};
```

The condition one view scope adds to its enclosing scope: any of `anyOf` defined, or, for the
`default` branch of [Module.views](#views), none of `noneOf` defined.

#### Union Members

##### Type Literal

```ts
{
  anyOf: readonly string[];
}
```

| Name | Type | Description |
| ------ | ------ | ------ |
| `anyOf` | readonly `string`[] | the views, any one of which selects the RTL |

***

##### Type Literal

```ts
{
  noneOf: readonly string[];
}
```

| Name | Type | Description |
| ------ | ------ | ------ |
| `noneOf` | readonly `string`[] | the views of a `default` branch's group: the RTL is selected when none is defined |
