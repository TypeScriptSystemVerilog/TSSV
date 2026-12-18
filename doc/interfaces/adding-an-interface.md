# Adding an interface

An interface class describes a signal bundle, such as an AXI4 bus or the simple `Memory` bus,
and the directions each side of a connection sees. Modules use it to declare a whole bus as one
port and bind it with one connection. This guide shows how to write one by hand, where the
file goes, and how to generate a first draft from an IP-XACT XML description with
`xml_interface_build`.

How the core uses interfaces (roles, SV type names, the checks `addSubmodule` makes when
binding them) is in [concepts.md §4](../framework/concepts.md#4-interfaces). The `Interface`
base class's signature is in [`doc/reference/Base.md`](../reference/Base.md#interface).

## 1. The pattern

An interface class extends `Interface` and sets three things in its constructor: its
parameters, its `signals` and its `modports`. `Memory` (`ts/src/interfaces/Memory.ts`) is the
smallest complete example. `AXI4` (`ts/src/interfaces/AMBA/AMBA4/AXI4/r0p0_0/AXI4.ts`) shows the
full pattern, with parameters that add and remove signals. Its parts, in file order:

**A parameter type.** Every parameter is optional and typed as narrowly as the spec allows:

```typescript
export interface AXI4_Parameters extends TSSVParameters {
  DATA_WIDTH?: 32 | 64 | 128 | 256 | 512 | 1024
  ADDR_WIDTH?: IntRange<16, 64>
  ID_WIDTH?: IntRange<1, 16>
  USER_WIDTH?: IntRange<0, 64>
  QOS?: 'withQOS' | 'noQOS'
  REGION?: 'withREGION' | 'noREGION'
}
```

**A signal type** (optional, but it gives `this.signals` precise types). Signals that only
exist for some parameter values are optional:

```typescript
export interface AXI4_Signals extends Signals {
  AWID: { width: number }
  AWADDR: { width: number }
  AWLEN: { width: 8 }
  // ...
  AWQOS?: { width: 4 }
}
```

**A role type** naming the modports a port instance may take. `undefined` is a local bundle:

```typescript
export type AXI4_Role = 'outward' | 'inward' | undefined
```

**The class**, with `declare` to narrow the inherited fields and the spec's VLNV
(vendor, library, name, version) as static metadata:

```typescript
export class AXI4 extends Interface {
  declare params: AXI4_Parameters
  declare signals: AXI4_Signals
  static readonly VLNV = {
    vendor: 'amba.com',
    library: 'AMBA4',
    name: 'AXI4',
    version: 'r0p0_0'
  }

  constructor (params: AXI4_Parameters = {}, role: AXI4_Role = undefined) {
    // Each default is given once, here. The name, the signals and the modports all use these values
    const DATA_WIDTH = params.DATA_WIDTH || 32
    const ADDR_WIDTH = params.ADDR_WIDTH || 32
    const ID_WIDTH = params.ID_WIDTH || 4
    const USER_WIDTH = params.USER_WIDTH || 0
    const QOS = params.QOS || 'withQOS'
    const REGION = params.REGION || 'noREGION'
    super(
      'AXI4',
      { DATA_WIDTH, ADDR_WIDTH, ID_WIDTH, USER_WIDTH, QOS, REGION },
      role
    )
```

The constructor resolves every default first, and nothing after that reads `params` (rule 2 below).
The first argument to `super()` is the SV name. The second is the **complete, defaulted**
parameter set; it becomes `this.params`. Together they make the expanded name,
`AXI4_32_32_4_0_withQOS_noREGION`, which names the interface's file and the package in it, if it
has one. The SV interface in that file is the expanded name followed by `_intf`,
`AXI4_32_32_4_0_withQOS_noREGION_intf` ([concepts.md §4](../framework/concepts.md#4-interfaces)).

An interface class takes no `name` unless it opts in, with `static takesName = true` and
parameters that extend `NamedParameters`. A class that opts in passes the caller's `name` on to
`super()`, and it is then the expanded name as given
([concepts.md §4](../framework/concepts.md#4-interfaces)). The bundled classes don't opt in.

**The signals**, sized from the resolved parameters, with optional ones added conditionally:

```typescript
    this.signals = {
      AWID: { width: ID_WIDTH },
      AWADDR: { width: ADDR_WIDTH },
      AWLEN: { width: 8 },
      // ...
    }
    if (USER_WIDTH > 0) {
      this.signals.AWUSER = { width: USER_WIDTH }
      // ...
    }
```

**The modports.** Write the initiator's view (`outward`) by hand and derive the responder's
(`inward`) by flipping every direction, so the two can't drift apart. Add each optional signal under
the same condition as its declaration, before the flip:

```typescript
    this.modports = {
      outward: {
        AWID: 'output',
        AWADDR: 'output',
        // ...
        AWREADY: 'input',
        // ...
      }
    }
    if (USER_WIDTH > 0) {
      this.modports.outward = {
        ...this.modports.outward,
        AWUSER: 'output',
        // ...
      }
    }
    this.modports.inward = Object.fromEntries(
      Object.entries(this.modports.outward).map(([key, value]) =>
        [key, (value === 'input') ? 'output' : 'input']))
  }
}
```

**A bus that carries its own clock or reset.** The clock, the clock enable and the reset are inputs
on both sides, so leave them out of the flip, as `AXI.ts` (AMBA3) does:

```typescript
    // The bus clock, clock enable and reset are inputs on both modports
    const busInputs = ['ACLK', 'ACLKEN', 'ARESETn']
    this.modports.inward = Object.fromEntries(
      Object.entries(this.modports.outward).map(([key, value]) =>
        [key, (value === 'input' && !busInputs.includes(key)) ? 'output' : 'input']))
```

Flipped, they would be outputs of the responder, and with `setNoInterfacePorts()` its clock would
be an output port that nothing drives. Lint in the parent doesn't report that.
`ts/test/test_ambaModports.ts` checks every AMBA class that `ts/src/tools/index.ts` exports.

`AXI4.ts` also exports `AXI4_inward` and `AXI4_outward`, which are `AXI4` with `role` narrowed
to one value. A module can use them to type a port.

### Types and constants

An interface's file holds a package, named with the expanded name, beside the SV interface. The
package holds the interface's constants and its types, and a module can use both with no instance
of the interface. An interface with neither writes no package
([concepts.md §4](../framework/concepts.md#constants-and-types-in-an-interfaces-package)).
`PacketBus`, the example on `usePackage()` in
[`ts/doc-examples/core/usePackage.ts`](../../ts/doc-examples/core/usePackage.ts), declares both:

```typescript
import { Interface, type TSSVParameters } from 'tssv/lib/core/TSSV'
import { Enum, PackedStruct } from 'tssv/lib/core/Types'

interface PacketBus_Parameters extends TSSVParameters {
  /** the width of a data beat */
  dataWidth?: 8 | 16
}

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
    // ... the modports, as above
  }
}
```

Its file, `PacketBus_d8.sv`, holds `package PacketBus_d8` with `localparam longint dataWidth =
8;`, `kind_e` and `head_t`, then `interface PacketBus_d8_intf`, whose `head` is a
`PacketBus_d8::head_t`. The generated file is
[`doc/examples/core/usePackage/PacketBus_d8.sv`](../examples/core/usePackage/PacketBus_d8.sv).

**Declaring the types.** In the constructor:

1. Resolve each parameter's default, and pass every parameter to `super()`.
2. Build each type with `Enum`, `PackedStruct` or `PackedUnion`, from the resolved parameters,
   each before the types that use it.
3. Add each type with `this.addType()`, after the types of this interface that it uses. It
   returns the type, so one line can build and add it: `const kind = this.addType(new Enum(...))`.
4. Set `this.signals`. Give a typed signal `{ type: head }` and no `width`. Mark each clock with
   its edge, `isClock: 'posedge'`, and each reset with its kind, such as `isReset: 'lowasync'`,
   from the protocol's spec (rule 6 below).
5. Set `this.modports`.
6. Compile, write a module for each role, and lint it, as in
   ["Checking a new interface"](#checking-a-new-interface).

`addType()` links the type to the interface: TSSV writes it in this package, in the order added,
names it `PacketBus_d8::head_t` everywhere else, and includes this file wherever it is used. The
interface's `types` then holds it by name, as `bus.types.head_t`. The rules, for reference:

- **The types are `Enum(name, width, members)`, `PackedStruct(name, fields)` and
  `PackedUnion(name, members)`,** from `tssv/lib/core/Types`. Every type is packed. A field or
  member is `{ name, width }` for plain `logic`, or `{ name, type }` for another type. A struct's
  first field is its most significant.
- **Names.** A struct's or union's name ends in `_t`, an enum's in `_e`. Type, field and member
  names are legal SV identifiers and not keywords, and the package's type names, enum members
  and constants are all different. The constructors and `addType()` throw on a bad name, and on
  two types or enum members of one name. A constant named as a type or an enum member throws
  when the file is written, or at `ref()`.
- **Add a type after the types it uses.** Adding one that uses a type that belongs to no
  interface yet throws; add that type first. A type of another interface needs no adding. A type
  belongs to one interface only, and `addType()` throws on one that already belongs to another.
- **A union pads a narrower struct member** with a `pad` field at its top, in place, and reports
  it in `padding`. So build such a union before you add the struct, since a struct that belongs
  to an interface can't change. A struct used in two unions of different widths throws; give each
  union its own.
- **A subclass adds its own types** with `addType()` after `super()`, and they may use the types
  its base class added. The package holds both.
- **A signal takes a type as `{ type: head }`,** with no `width` or `isSigned`: its width is the
  type's. Size every other signal from the parameters, as before.
- **A type that only one module's logic uses,** such as a state machine's state enum, belongs to
  that module, not to an interface: the module adds it with its own `addType()`
  ([concepts.md §4](../framework/concepts.md#a-modules-own-types), TSSV guide MOD-7).

**Another interface's types.** A field or signal may have a type of another interface's package.
Build that interface in the constructor from your own parameters, and take the type from its
`types`. Its file then comes first, and this one's includes it:

```typescript
    const inner = new Inner({ dataWidth }) // its package, Inner_d16, holds frame_t
    this.signals = { frame: { type: inner.types.frame_t }, ready: {} }
```

The other interface's parameters are then among yours (rule 1 below). Two packages whose types
use each other's have no file order, so writing them throws. A design whose types use another
package's needs Yosys's slang front end
([concepts.md §4](../framework/concepts.md#which-yosys-front-end-a-design-needs)).

**Choosing the constants.** TSSV writes each parameter that you pass to `super()` as a constant
in the package, if its value is a whole number, a bigint, a `Bits` or a boolean, with its TypeScript name:
`PacketBus_d8::dataWidth`. A module's own parameters follow the same rules
([concepts.md §2](../framework/concepts.md#systemverilog-parameters)). So:

- **Name each parameter as SV text should read it.** It can't be an SV keyword or a name of one
  of the package's types or enum members: that throws. Rename the parameter, or leave it out with
  `static localparams = { omit: ['type'] }`. `Memory`'s `type` parameter is a string, which isn't
  written, so it needs no `omit`.
- **A string or an array is written only if you ask,** with
  `static localparams = { add: ['mode'] }`. Ask only when SV text needs it: Yosys's own reader
  rejects a string or array constant, and some such parameters are whole data sets. A number that
  isn't whole throws, since no constant is `real`, so leave it out with `omit`.
- **A choice among a few names is better as an enum type** than as a string parameter. SV text
  can compare with the enum's members, `PacketBus_d8::WRITE`, and a typed signal holds one.
- **A constant names a value; it sizes nothing.** A whole number or bigint is a 64-bit `longint`,
  and a `Bits` has its own width. Signals are still sized with numbers from the parameters.

**A short name.** The expanded name joins the base name and every parameter value. A class that
builds a shorter, clearer one, as `PacketBus` does with `PacketBus_d8`, opts in with
`static takesName = true` and passes its name to `super()`. It must give a different name to each
set of parameter values ([concepts.md §2](../framework/concepts.md#one-name-one-definition)). If
callers should pass the name, the parameters type extends `NamedParameters` instead of
`TSSVParameters`.

### Rules for a correct interface

The core doesn't check any of these, unlike the type and constant rules above. The test in
[Checking a new interface](#checking-a-new-interface) checks rules 2 and 3 for the classes in
`ts/src/interfaces/`. Breaking rule 7 shows up as an unclear `TypeError`.

1. **Every parameter that changes a signal, a width, a type or a constant goes into the
   parameter set passed to `super()`.** That set is the SV type name, and the type name is what
   `addSubmodule` compares when it binds two instances, and what names the package's types. A
   parameter left out of it lets two different bundles pass as the same type.
2. **Resolve defaults before `super()`, and build signals and modports from the resolved
   values.** Then `new AXI4({})` and `new AXI4({ DATA_WIDTH: 32 })` are the same type with the
   same signals. `AXI4` does it with one constant per parameter, and `Memory` reads `this.params`
   after `super()`. A second copy of a default, or a test of the raw `params.QOS`, can disagree with
   the name: the SV type then says `withQOS` while the bundle has no `AWQOS`, and TSSV binds it to
   one that has, because the two names match.
3. **Modports and signals must agree.** Every modport entry must name a signal in `signals`,
   and a signal missing from a modport isn't reachable through a port of that role. So every
   signal is in at least one modport: don't declare one that isn't on this side of the bus, such as
   `HSELx` on an AHB initiator's. When a parameter adds a signal, add it to the modport in the same
   condition.
4. **Use `outward`/`inward` for the roles.** `outward` is the initiator, `inward` the responder;
   that is what `Memory`, `AXI4` and the role checks in `IpXactComponent` use. The generated
   AMBA5 files (`*_rtl.ts`) use `master`/`slave`, from an older version of the XML tool. Don't
   copy that into new files.
5. **The SV name must be a legal identifier.** Use the spec's name with `-` and `.` replaced by
   `_`: the class `AXI4_Lite` in `AXI4-Lite.ts` passes `'AXI4_Lite'`.
6. **Widths default to 1.** Set `isSigned` on a signal only if the bundle really carries a signed
   value. The emitted declarations are `logic`, unless a signal takes one of the package's types
   or another interface's (above). Mark the clocks and resets, as step 4 of "Declaring the
   types" says: without the mark, `addRegister({ clk: 'bus.ACLK' })` throws `bus.ACLK is not a
   clock signal`, and the reset checks don't see the reset
   ([concepts.md §4](../framework/concepts.md#interface-ports-as-plain-ports-nointerfaceports)).
7. **Make a field of your own `private`, never `#private`.** With `createMissing`, `addSubmodule`
   gives a parent a copy of a child's port
   ([concepts.md §5](../framework/concepts.md#autobind-default-true)), and a copy doesn't get the
   `#` fields. If `interfaceName()` reads one, the copy throws `TypeError: Cannot read private
   member ... from an object whose class did not declare it`, which names neither the port nor
   the class. TypeScript's `private` fields are copied.

### Checking a new interface

`ts/test/test_interfaceClasses.ts` checks every interface class under `ts/src/interfaces/`. It finds
the classes itself, so a new one needs no change there:

```bash
npx tsc && node out/test/test_interfaceClasses.js
```

It builds each class with `{}`, with each value of each parameter that adds or removes signals, and
with all of those signals on. For each build it checks rules 2 and 3, and lints a module that has the
interface as a port in each role.

**If your class has a new parameter that adds or removes signals,** add it to `signalParameters` at
the top of the test, with its values. The test knows `USER_WIDTH`, `QOS`, `REGION` and `Memory`'s
`type`.

To look at the SystemVerilog, write a module with the interface as a port, and lint it:

```typescript
import { Module } from 'tssv/lib/core/TSSV'
import { AXI4 } from 'tssv/lib/interfaces/AMBA/AMBA4/AXI4/r0p0_0/AXI4'

for (const role of ['outward', 'inward'] as const) {
  const m = new Module({ name: `check_AXI4_${role}` })
  m.addInterface('bus', new AXI4({}, role))
  m.writeSystemVerilogFiles('sv-examples/AXI4')   // check_AXI4_<role>.sv, and the interface's file
}
```

```bash
npx tsc && node out/test/<your test>.js
verilator --lint-only +define+USE_INCLUDES +incdir+sv-examples/AXI4 sv-examples/AXI4/check_AXI4_outward.sv
```

## 2. Where the file goes

**AMBA interfaces** follow the spec's VLNV:

```
ts/src/interfaces/AMBA/<library>/<protocol>/<version>/<protocol>.ts
```

| Part | From the VLNV | Example |
|---|---|---|
| `<library>` | `library` | `AMBA4` |
| `<protocol>` | `name`, spelled exactly as the spec does, hyphens included | `AXI4-Lite` |
| `<version>` | `version` | `r0p0_0` |

So `AXI4-Lite` r0p0_0 is `ts/src/interfaces/AMBA/AMBA4/AXI4-Lite/r0p0_0/AXI4-Lite.ts`, with
class `AXI4_Lite`, and modules import it as
`tssv/lib/interfaces/AMBA/AMBA4/AXI4-Lite/r0p0_0/AXI4-Lite`. A new revision of a protocol is a
new version directory next to the old one (`AMBA3/LPI` has `r2p0_0`, `r2p1_0` and `r3p0_0`).
Files generated from Arm's XML keep the XML's abstraction name, which ends in `_rtl`, for the
file and the class: `AMBA5/CXS/r0p0_0/CXS_rtl.ts` holds `CXS_rtl`.

**Other interfaces** (`Memory`, `TileLink`) are single files directly under
`ts/src/interfaces/`.

`IpXactComponent` maps the bus interfaces in an IP-XACT component file to TSSV classes with a
lookup table, `IpXactComponent.knownInterfaces`. The table is keyed by a path built from the
bus type's VLNV, and its classes come from the re-exports in `ts/src/tools/index.ts`. If
`IpXactComponent` should recognize a new interface, add it to both.

## 3. Generating a draft from XML: `xml_interface_build`

`ts/src/tools/xml_interface_build.ts` reads an IP-XACT **abstraction definition**, an XML file
whose root is `<abstractionDefinition>`, and writes an interface class. Arm publishes these
files for the AMBA protocols. The AMBA5 classes in the repo, the `*_rtl.ts` files, were generated
from them. None of the XML files are in the repo.

```bash
npx tsc
node out/src/tools/xml_interface_build.js <abstraction-definition.xml> [<output.ts>]
```

Without an output path, the file is written next to the XML and named after the definition's
`<name>`, with `-` and `.` replaced by `_`. The class takes the same name.

How the XML maps to the class:

| XML | Generated |
|---|---|
| `vendor`, `library`, `name`, `version` | `static readonly VLNV` |
| Each `<port>`'s `logicalName` (`.` becomes `_`) | A signal |
| `wire/onMaster/width`, else `wire/onSlave/width` | The signal's width |
| No width given | A parameter chosen by the port's qualifier: `isAddress` → `AW`, `isData` → `DW`, `isClock`/`isReset`/`isClockEnable` → `AIW`, anything else → `DIW` |
| `wire/qualifier/isClock`, `wire/qualifier/isReset` | `isClock: 'posedge'`, `isReset: 'lowasync'` on the signal |
| `wire/onMaster/direction` | The `outward` modport (`in` → `input`, otherwise `output`) |
| `wire/onSlave/direction` | The `inward` modport |

The output is a draft. Before committing it:

- **Replace the parameters.** Every generated class gets the same four parameters (`AIW`,
  `AW`, `DIW`, `DW`) with defaults 8, 32, 8 and 32, whatever the protocol. Replace them with the
  protocol's real parameters, and give clocks and resets width 1 rather than `AIW`.
- **Check each clock's edge and each reset's kind.** The XML says only that a port is a clock or
  a reset, so the tool writes `isClock: 'posedge'` and `isReset: 'lowasync'`, which is right for
  AMBA's `ACLK` and `ARESETn`. Correct any mark that the protocol's spec contradicts, such as an
  active-high reset, and mark a clock or reset that the XML doesn't qualify (step 4 of
  "Declaring the types", in §1).
- **Make optional signals conditional.** Every port in the XML becomes a signal, including those
  the spec marks optional. Add parameters for them as `AXI4.ts` does, and follow the rules in §1.
- **Move the file** to its AMBA path (§2) and check that its imports resolve.
- **Run `npx eslint --fix`** on it, then `npx eslint .` and the test from §1, "Checking a new interface".

The tool also has gaps of its own:

- A definition with a single `<port>` fails with
  `abstractionDefinition.ports?.port.map is not a function`, because the XML parser returns a
  lone element as an object rather than an array.
- It doesn't check its input. A file whose root isn't `<abstractionDefinition>` prints
  `Error mapping AMBA interface from parsed JSON.` and writes nothing.

## Where to go next

| To | Read |
|---|---|
| Use an interface in a module: roles, binding checks, local bundles | [concepts.md §4](../framework/concepts.md#4-interfaces) |
| Use its types and constants in a module, or write its ports as plain ports | [concepts.md §4](../framework/concepts.md#typed-signals-and-ports), and the [types-and-blasted-ports spec](../ideas/types-and-blasted-ports/types-and-blasted-ports-spec.md) |
| Look up `Interface` and `addInterface` | [`doc/reference/Base.md`](../reference/Base.md#interface) |
| Wrap an existing SV module described by IP-XACT | [`IpXactComponent-spec.md`](../modules/IpXactComponent/IpXactComponent-spec.md) |
