# Register blocks: `RegisterBlock`, YAML and RALF

`RegisterBlock` (`ts/src/core/Registers.ts`) generates a memory-mapped register block. You give
it a register map; it builds a module with a bus port on one side and one port per register on
the other. It contains the address decoder, the register flops and the read multiplexer. The
same definition also produces a RALF description for UVM register models.

This guide covers defining a block by hand or from YAML, what the generated module contains,
and the RALF output. Signatures are in [`doc/reference/Registers.md`](../reference/Registers.md).
The FIR module is a worked example that uses a block: [FIR tutorial, Part 4](../tutorials/fir.md#part-4--parameterized-register-block-via-repeatedregister-yaml).

> **Read "Current limitations" before relying on RO, WO, RAM or ROM registers.** The generated logic has gaps that the earlier docs didn't mention. The
> register-type table below describes what the code emits today, not what the type names
> suggest.

`RegisterBlock` is unrelated to `Module.addRegister()`, which adds a single flop to any module
(see [concepts.md §6](concepts.md#6-registers-how-addregister-builds-always_ff-blocks)).

## 1. Defining a block

A block is defined by a [`RegisterBlockDef`](../reference/Registers.md#registerblockdef):

```typescript
import { type RegisterBlockDef, RegisterBlock, RegisterType } from 'tssv/lib/core/Registers'
import { Memory } from 'tssv/lib/interfaces/Memory'

const myRegMap = {
  REG0: BigInt('0x00000000'),
  REG1: BigInt('0x00000004'),
  REG2: BigInt('0x00000008')
} as const

const myRegs: RegisterBlockDef<typeof myRegMap> = {
  wordSize: 32,
  addrMap: myRegMap,
  registers: {
    REG0: { type: RegisterType.RW, reset: 0n, description: 'Register 0' },
    REG1: { type: RegisterType.RO, width: 16, isSigned: true, description: 'Register 1' },
    REG2: {
      type: RegisterType.RW,
      fields: {
        REG2_field0: { bitRange: [15, 0], reset: BigInt('0x10') },
        REG2_field1: { bitRange: [31, 16], reset: BigInt('0x20') }
      }
    }
  }
}

const block = new RegisterBlock<typeof myRegMap>(
  { name: 'testRegBlock', busAddressWidth: 32 },
  myRegs,
  new Memory()
)
```

(From `ts/test/testRegisters.ts`.)

- **`addrMap`** lists every register and its byte address. Declare it `as const` and pass
  `typeof addrMap` as the type parameter, so `registers` only accepts names from the map.
- **`registers`** describes each register. An entry is optional: a register in `addrMap` with
  no entry here becomes a full-width `RW` register with reset `0`.
- **`wordSize`** is `32` or `64`; it is the bus data width and the default register width.
- **`baseAddress`** is accepted but not used. Addresses in `addrMap` are absolute.

Each register entry has these fields:

| Field | Meaning |
|---|---|
| `type` | A [`RegisterType`](../reference/Registers.md#registertype): `RW`, `RWU`, `RO`, `WO`, `RAM` or `ROM` (§3) |
| `reset` | Reset value (bigint); default `0n`. Used by `RW` without fields and by `RWU` |
| `width` | Bit width, 1–64; default `wordSize` |
| `isSigned` | Declares the register's port `signed` |
| `fields` | Named bit fields, `{ bitRange: [msb, lsb], reset?, description?, isSigned? }`; used by `RW` and in RALF |
| `size` | `RAM`/`ROM` only: the window size in words |
| `updatePriority` | `RWU` only: `'hw'` (default) or `'sw'`, which update wins when both happen in one cycle. With `'sw'`, software wins only the bytes it strobes (§3) |
| `description` | Free text; appears in the YAML-generated JSDoc, not in the SV or RALF |

[`RegAddr`](../reference/Registers.md#regaddr) hands out consecutive addresses if you'd rather
not write them: `const a = new RegAddr(0n, 32)`, then `a.next()` returns `0x0`, `0x4`,
`0x8`, ….

### The constructor

`new RegisterBlock(params, regDefs, busInterface)`:

- **`params.name`**: optional. `RegisterBlock` opts in to `name`
  ([concepts.md §2](concepts.md#opting-in-to-name)), since software and a parent such as `FIR`
  refer to a block by name. Set it when something outside TSSV does. Without it, the derived name
  holds the bus address width, the bus, the endianness and a hash of the register map, so blocks
  with different maps get different names.
- **`params.busAddressWidth`**: the bus address width (default 32).
- **`busInterface`**: an instance that only selects the bus type. A `Memory` gives the block a
  `Memory` port; an `APB4` gives it an `APB4` port and an `APB_to_Memory` bridge inside. Any
  other interface throws `Unsupported interface`. The instance's own parameters are ignored:
  the port is built from `wordSize` and `busAddressWidth`.
- `params.busInterface` can be left out: the third argument picks the bus, and the parameters
  record it as `'Memory'` or `'APB'`. If it is set and disagrees, the constructor throws.
  `params.endianess` only appears in the parameter comment and the module name.
- The parameter comment gives the register map as its register count and its hash, the same
  hash as in a derived name: `// regDefs = 3 registers, hash <hash>`.

## 2. The generated module

Every block has these ports. The register ports from §3 go between `rst_b` and the bus port,
and each `RAM` or `ROM` window's `Memory` port goes after it:

| Port | Kind |
|---|---|
| `clk` | input, rising edge |
| `rst_b` | input, active-low asynchronous reset |
| `regs` | `memory_bidi_<DATA>_<ADDR>.inward`, with a `Memory` bus |
| `apb` | `APB4_….inward`, with an `APB4` bus; `regs` is then an internal bundle driven by an `APB_to_Memory` instance ([spec](../modules/APB_to_Memory/APB_to_Memory-spec.md)) |

Inside, the block has three parts:

- **An address decoder**: each register gets `<R>_matchExpr`, which compares all of `regs.ADDR`
  with the register's address as a `busAddressWidth`-bit literal (`regs.ADDR == 32'h100`). A
  `RAM` or `ROM` with a `size` matches the window `[address, address + size × wordSize/8)`
  instead. `<R>_matchExpr` is combined with `regs.WE`/`regs.RE` into `<R>_wr_hit`/`<R>_rd_hit`,
  so reads and writes decode the same addresses. An address or window that doesn't fit in
  `busAddressWidth` bits throws when the block is constructed.
- **The register state**: flops built with `addRegister`, all on `clk`/`rst_b`, or a
  hand-written `always_ff` for `RWU`. Each window also has its request and response flops and
  `<R>_wait_q`, which is high while the memory has an access in flight (§3).
- **The read path**: an `always_comb` block named `read_mux` sets `rd_data_nxt` to 0, then, in
  `addrMap` order, to the read-back value (§3) of the first register whose `<R>_rd_hit` is high,
  zero-extended to the word. `rd_data_q` loads `rd_data_nxt` on the clock edge after the `RE`
  pulse and holds it, and drives `regs.DATA_RD`. A read of a `WO` register or of an address no
  register decodes returns 0. Each `RAM` or `ROM` window also has a flag, `<R>_last_q`, set when
  the last request was a read of the window or a write to a `RAM`. While it is set, an
  `always_comb` block named `read_out` drives `regs.DATA_RD` from the window's response:
  `<R>_rdata_q`, or `<R>.DATA_RD` without `registerResponse`. `regs.READY` is low while any
  window has an access in flight, and high otherwise.

The bus side is the `Memory` interface (`ts/src/interfaces/Memory.ts`): `ADDR`, `DATA_WR`,
`DATA_RD`, `WE`, `RE`, `READY`, `WSTRB`. Its contract and timing diagrams are in
[`doc/reference/Memory.md`](../reference/Memory.md#memory). In short:

- The master raises `WE` or `RE` for one cycle, and the block captures the request on the next
  rising `clk` edge. `ADDR` is a byte address.
- A register access has no wait states. `READY` stays high, a write takes effect on the capture
  edge, and read data is valid from the capture edge until the next request.
- An access to a `RAM` or `ROM` window has wait states: one for each of the window's
  `registerRequest` and `registerResponse` flops that is on, plus the memory's own (§3). The
  master holds `ADDR` and the write data until `READY` is high again, as the contract requires.

## 3. Register types

`<R>` is the register's name from `addrMap`, and `W` is its `width`, or `wordSize` when it has
none. `<R>_wr_hit` and `<R>_rd_hit` are the block's internal write and read decodes: the
register's address decode (§2) and `regs.WE` or `regs.RE`. This table lists every port each
type creates.

| Type | Ports created | Write | Read-back | RALF access |
|---|---|---|---|---|
| `RW`, no fields | output `<R>` [W] | Flop loads the strobed bytes of `regs.DATA_WR` on `<R>_wr_hit` | `<R>` | `rw` |
| `RW`, with fields | output `<R>_field<i>` per field, numbered in declaration order | Each field's flop loads the strobed bytes of `regs.DATA_WR[msb:lsb]` on `<R>_wr_hit`; reset from the field | Each field at its `bitRange`, other bits 0. A reversed range, a bit past the word or two overlapping fields throws | `rw` |
| `RWU` | output `<R>` [W]; inputs `<R>_hw_update`, `<R>_hw_update_val` [W] | Software write of the strobed bytes on `<R>_wr_hit`, hardware update of the whole register on `<R>_hw_update`. When both are high, `updatePriority: 'hw'` gives the whole register to the hardware update; `'sw'` gives the strobed bytes to the software write and the others to the hardware update | `<R>` | `rw` |
| `RO`, no fields | input `<R>` [W] | None | `<R>` | `ro` |
| `RO`, with fields | input `<R>_field<i>` per field, numbered in declaration order | None | Each field at its `bitRange`, other bits 0, with the same checks as `RW` | `ro` |
| `RO`, `constant: true` | None | None | `reset`, or each field's `reset` at its `bitRange`; 0 where none is given | `ro` |
| `WO`, no fields | outputs `<R>` [W], `<R>_we` | `<R>` loads the strobed bytes of `regs.DATA_WR` on `<R>_wr_hit`, and resets to `reset`. `<R>_we` is high for one cycle, the first cycle `<R>` shows the new value, after a write with a strobe set in one of `<R>`'s bytes | None: reads 0 | `wo` |
| `WO`, with fields | outputs `<R>_field<i>` per field, numbered in declaration order; `<R>_we` | Each field's flop loads the strobed bytes of `regs.DATA_WR[msb:lsb]` on `<R>_wr_hit`, as for `RW`; reset from the field. One `<R>_we` for the whole register, timed as above, after a write with a strobe set in a byte that any field covers | None: reads 0. The field ranges get the same checks as `RW` | `wo` |
| `RAM` | `Memory` port `<R>`, `bidi`, `outward` (below) | Sent to the memory on `<R>`; completes when the memory's `READY` comes back | The memory's `DATA_RD` | `rw` |
| `ROM` | `Memory` port `<R>`, `rd_only`, `outward` (below) | Dropped, and completes at once: a `rd_only` port has no `WE` | The memory's `DATA_RD` | `ro` |

**Write strobes.** `WSTRB` has one bit per byte of `regs.DATA_WR`, and bit `i` enables
`DATA_WR[8*i+7:8*i]`. A write to an `RW`, `WO` or `RWU` register changes only the bytes whose
strobe is set; the others keep their value. The rule is per byte, not per field: a field that
spans two bytes can take one byte from a write and keep the other. A write with no strobe set in
the register's bytes changes nothing, and doesn't pulse a `WO`'s `<R>_we`.

`RWU` is for status registers that hardware updates and software can also write (for example
to clear them). `ts/test/test_RWU.ts` generates one block of each priority.

`constant` is only allowed on `RO`, and any other type with it throws. Without `constant`, an
`RO` register's `reset` (or a field's) doesn't change the logic: the input stays, and the
value goes only into the RALF, where UVM's reset test checks it. Use `constant` for ID, version
and capability registers.

### `RAM` and `ROM` windows

A `RAM` or `ROM` register with `size` N covers the window `[address, address + N × wordSize/8)`.
It gets its own `Memory` port named `<R>`, with the role `outward`. The block is the master on
it, and the memory behind it is the slave. Both follow the `Memory` contract
([`doc/reference/Memory.md`](../reference/Memory.md#memory)). The port's `type` sets which
signals it has:

| Type | `<R>` port | Signals |
|---|---|---|
| `RAM` | `memory_bidi_<wordSize>_<busAddressWidth>.outward` | `ADDR`, `RE`, `WE`, `DATA_WR`, `WSTRB`, `DATA_RD`, `READY` |
| `ROM` | `memory_rd_only_<wordSize>_<busAddressWidth>.outward` | `ADDR`, `RE`, `DATA_RD`, `READY` |

The block sends each access in the window to `<R>` as one `Memory` request:

| `<R>` signal | Value |
|---|---|
| `ADDR` | `regs.ADDR - address`: the byte offset inside the window. A slave that stores words uses `ADDR / (wordSize/8)` as the word index |
| `RE`, `WE` | One cycle high for each read or write of the window |
| `DATA_WR`, `WSTRB` | `regs.DATA_WR` and `regs.WSTRB` of the write, unchanged. The memory writes only the strobed bytes |
| `DATA_RD` | Returned on `regs.DATA_RD` after a read of the window |
| `READY` | The access completes when it is high. `regs.READY` is low from the cycle after the request until then |

`regs.READY` and `regs.DATA_RD` follow the window for a `RAM` read or write, or a `ROM` read. Any
other request, including a dropped `ROM` write, completes with no wait states, as a register
access does.

#### Timing: `registerRequest` and `registerResponse`

By default the block puts a flop between `regs` and `<R>` in each direction. No path goes
combinationally through the block, so the window costs no timing on either bus. Each `RAM` or
`ROM` register can turn either flop off, to save a cycle:

| Option (default) | `true` | `false` |
|---|---|---|
| `registerRequest` (`true`) | `<R>`'s `ADDR`, `RE`, `WE`, `DATA_WR` and `WSTRB` come from flops, loaded on the edge that captures the `regs` request. They hold until the access completes | They are driven combinationally from `regs` in the request cycle |
| `registerResponse` (`true`) | The block captures `<R>.DATA_RD` on the edge where `<R>.READY` completes the access. `regs.READY` and `regs.DATA_RD` come from flops | `regs.READY` and `regs.DATA_RD` follow `<R>.READY` and `<R>.DATA_RD` combinationally |

A window access adds one wait state on `regs` for each flop that is on, plus the slave's own:

| `registerRequest` | `registerResponse` | Window access with a zero-wait slave | Paths through the block |
|---|---|---|---|
| `true` | `true` | 2 wait states | None |
| `true` | `false` | 1 wait state | `<R>.READY`, `<R>.DATA_RD` → `regs` |
| `false` | `true` | 1 wait state | `regs` → `<R>` request signals |
| `false` | `false` | 0 wait states | Both directions |

A path through the block continues through whatever drives `regs`. For example, `APB_to_Memory`
drives `apb.PREADY` from `regs.READY` combinationally.

An idle slave must keep `READY` high, including after reset, because the block only raises
`RE` or `WE` while the master on `regs` sees `READY` high.

`width` must equal `wordSize` for `RAM` and `ROM`, and any other value throws, because the
`Memory` port's data width is `wordSize`. `fields` and `isSigned` are ignored. `registerRequest`
and `registerResponse` on any other type throw.

## 4. From YAML: `scripts/gen_regblock.sh`

For a fixed register map, describe it in YAML and generate the TypeScript:

```bash
./scripts/gen_regblock.sh path/to/my_regs.yaml
# wrote path/to/regs-my_regs.ts
```

The script writes `regs-<yaml-basename>.ts` next to the YAML file, marked autogenerated. Commit
it with the YAML, as `ts/src/modules/FIR/regs-fir_coeffs.ts` is. Rerun the script after every
YAML edit, never edit the output by hand. The script needs `node` and `js-yaml`. `js-yaml`
isn't a declared dependency of TSSV: it is in `node_modules` because ESLint depends on it.

The YAML has one of two shapes.

### A fixed map: `registers:`

`scripts/example_regblock.yaml` is the reference:

```yaml
name: myRegs
wordSize: 32
busInterface: Memory      # Memory | TL_UL
busAddressWidth: 32

registers:
  CTRL:
    address: "0x000"
    type: RW
    reset: "0x00000000"
    description: Control register
    fields:
      ENABLE:  { bits: "0:0",  reset: "0x0", description: Enable }
      MODE:    { bits: "3:1",  reset: "0x0", description: Mode select }

  STATUS:
    address: "0x004"
    type: RO
    description: Status register
```

| Key | Meaning |
|---|---|
| `name` | Prefix for the generated names; default `regBlock` |
| `wordSize` | `32` (default) or `64` |
| `busInterface` | `Memory` (default). `TL_UL` is listed but doesn't work (§5) |
| `busAddressWidth` | Default 32 |
| `registers.<R>.address` | Byte address, as a string (`"0x004"`) |
| `registers.<R>.type` | `RW` (default), `RWU`, `RO`, `WO`, `RAM` or `ROM` |
| `registers.<R>.reset` | Reset value; negative values are allowed. Dropped for `RAM`/`ROM` |
| `registers.<R>.width` | Written out only when it differs from `wordSize`; dropped for `RAM`/`ROM` |
| `registers.<R>.isSigned`, `.description` | As in `RegisterBlockDef` |
| `registers.<R>.size` | `RAM`/`ROM` only |
| `registers.<R>.constant` | `RO` only (§3) |
| `registers.<R>.registerRequest`, `.registerResponse` | `RAM`/`ROM` only (§3) |
| `registers.<R>.fields.<F>` | `bits: "msb:lsb"` (or `bitRange: [msb, lsb]`), optional `reset` and `description` |

The output exports three things: `<name>AddrMap` (the `as const` map), `<name>Def` (the
`RegisterBlockDef`), and `<name>`, a ready-made `RegisterBlock` on a `Memory` bus. Above them a
JSDoc comment holds a markdown table of the registers and one of each register's fields.

### A repeated register: `repeatedRegister:`

Use this when the register count is a module parameter, like FIR's one coefficient per tap.
The script then generates a factory function instead of constants:

```yaml
name: firCoeffs
wordSize: 32
busInterface: Memory
busAddressWidth: 32
repeatedRegister:
  namePrefix: COEFF_
  countParam: numTaps
  widthParam: coefficientsWidth
  addressStride: 4
  type: RW
  isSigned: true
  description: "FIR tap {i} coefficient"
```

(`ts/src/modules/FIR/fir_coeffs.yaml`.) It generates
`createFirCoeffsDef(numTaps: number, coefficientsWidth: IntRange<1, 64> = 32, resetValues?: bigint[])`,
which returns `{ addrMap, def }`:

| Key | Meaning |
|---|---|
| `namePrefix` | Register names are the prefix plus the index (`COEFF_0`, `COEFF_1`, …); default `REG_` |
| `countParam` | Name of the factory's first argument, the register count; default `count` |
| `widthParam` | Optional. Makes the register width the factory's second argument (default `wordSize`). Without it the width is fixed at `width` |
| `width` | Fixed register width when there's no `widthParam`; default `wordSize` |
| `addressStride` | Bytes between registers, starting at address 0; default `wordSize / 8` |
| `type`, `isSigned` | Applied to every register; default `RW`, unsigned |
| `description` | `{i}` is replaced by the index |

Register `i` resets to `resetValues[i]`, default `0n`. FIR builds its block from the factory:

```typescript
const { def: coeffDef } = createFirCoeffsDef(numTaps, coefficientsWidth, coefficients)
this.addInterface('regs', new Memory({ DATA_WIDTH: regsWidth, ADDR_WIDTH: REGS_ADDR_WIDTH }, 'inward'))
...
const coeffRegBlock = new RegisterBlock<Record<string, bigint>>(
  { name: `${this.name}_coeffRegs`, busAddressWidth: REGS_ADDR_WIDTH },
  coeffDef,
  new Memory()
)
this.addSubmodule('u_coeff_regs', coeffRegBlock, coeffBindings)
```

(From `ts/src/modules/FIR/FIR.ts`.) `coeffBindings` binds the block's `regs` bus to FIR's own
inward `Memory` port, also named `regs`, so the coefficients can be written from outside FIR. To
reach a block's bus from outside, give the parent a port of the same interface type and bind
`regs` to it. `createMissing` would bind it to a new **internal** bundle instead (see
[concepts.md §5](concepts.md#5-submodules)), as FIR did until
[#83](https://github.com/TypeScriptSystemVerilog/TSSV/issues/83).

## 5. Current limitations

These are properties of the code on `main`. Check them before you depend on a block. Each one
links to the bug that tracks it.

- **`TL_UL` in YAML doesn't work** ([#86](https://github.com/TypeScriptSystemVerilog/TSSV/issues/86)). The generated file imports `TL_UL` from
  `tssv/lib/interfaces/AMBA/TL_UL`, which doesn't exist (the class is in
  `ts/src/interfaces/TileLink.ts`), and `RegisterBlock` accepts only `Memory` and `APB4`. For an APB block, generate with `Memory` and pass an `APB4` instance in
  your own code, as `ts/test/test_APB_Registers.ts` does.

## 6. RALF output: `writeRALF()`

[`writeRALF()`](../reference/Registers.md#writeralf) returns the block as a RALF (Synopsys
Register Abstraction Layer File) string, which UVM register-model generators read. Writing it
to a file is up to you:

```typescript
writeFileSync('sv-examples/test_writeRALF/MyRegBlock.ralf', block.writeRALF())
```

For a block with a fielded `RW` register `CTRL` and a plain `RO` register `STATUS`
(`ts/test/test_writeRALF.ts`), it produces:

```text
block MyRegBlock {
    bytes 4;
    register CTRL @0x4 {
        field enable {
            bits 1;
            reset 0x0;
            access rw;
        }
        field mode @ 1 {
            bits 2;
            reset 0x0;
            access rw;
        }
        field divisor @ 8 {
            bits 8;
            reset 0x1;
            access rw;
        }
    }
    register STATUS @0x8 {
        field status {
            bits 32;
            reset 0x0;
            access ro;
        }
    }
}
```

How a definition maps to RALF:

- `block` takes the module name; `bytes` is `wordSize / 8`.
- One `register` per `addrMap` entry **that has an entry in `registers`**. A register left at
  the default RW is in the SV but not in the RALF.
- A register with `fields` gets one `field` per field, with `@ <lsb>` when the LSB isn't 0, its
  width and reset. Field positions here are the declared ones, unlike the SV read-back (§5).
- A register without fields gets one field, named after the register in lower case, with the
  register's width and reset.
- `access` comes from the type: `RO` and `ROM` give `ro`, `WO` gives `wo`, everything else
  `rw`. `RAM`/`ROM` windows appear as a single register; `size` isn't represented.

## Where to go next

| To | Read |
|---|---|
| Look up `RegisterBlock`, `RegisterBlockDef` and `writeRALF` signatures | [`doc/reference/Registers.md`](../reference/Registers.md) |
| See a block used inside a module | [FIR tutorial, Part 4](../tutorials/fir.md#part-4--parameterized-register-block-via-repeatedregister-yaml) |
| Understand naming, binding and `createMissing` | [concepts.md](concepts.md) |
| Test a block in simulation | `ts/test/testRegisters.ts` (Memory bus; it generates a self-checking testbench from the block's definition with `ts/test/models/RegisterBlockTestbench.ts`, and `make -C verilatorTB registers_sim` runs it), `ts/test/test_APB_Registers.ts` (APB) |
