# FPGATop: running a harness on an FPGA

> **Code:** `ts/src/tb/FPGATop.ts`, `ts/src/tb/fpgaRegisterMap.ts`, and the simulation top
> `ts/src/tb/FPGASimTop.ts`, imported as `tssv/lib/tb/<file>`
> **Examples:** SliceOrder, SFIFOWave and LoadBus (`ts/test/tb/`), run by `make -C verilatorTB tb_regression_sim`
> **Synthesis:** [`fpga/synth/`](../../fpga/synth/README.md)

`FPGATop` is the top of a block testbench on an FPGA, as `SimTop` is in simulation
([testbench.md](testbench.md)). It takes any harness, unchanged, and gives a host one AXI4-Lite port.
Over that port the host loads the pattern memories, starts a run, waits for its end and reads the
result.

```mermaid
flowchart LR
  HOST["Host"]
  subgraph TOP["FPGATop"]
    subgraph MMIO["host's clock: clk_mmio"]
      REG["registers<br/>AXI4Lite_to_Memory,<br/>RegisterBlock"]
    end
    subgraph HCLK["harness's clocks: clk, or clk_‹d›"]
      H["h: the harness<br/>pattern memories, injectors,<br/>DUT, checkers"]
    end
    REG -- "records to load" --> H
    REG -- "START releases its resets" --> H
    H -- "done, fail, first-error records" --> REG
  end
  HOST <-- "AXI4-Lite<br/>s_axil_*" --> REG

  classDef t1 fill:#e8e4f8,stroke:#5b4fa8,color:#111
  classDef t3 fill:#fff4e0,stroke:#c77700,color:#111
  classDef off fill:#eeeeee,stroke:#666666,color:#111
  class REG t1
  class H t3
  class HOST off
  style TOP fill:#f6f4fd,stroke:#5b4fa8,color:#111
  style MMIO fill:#ffffff,stroke:#999999,color:#111,stroke-dasharray:4 3
  style HCLK fill:#ffffff,stroke:#999999,color:#111,stroke-dasharray:4 3
```

The registers run on the host's clock and the harness on its own, so everything between them crosses
clocks ([How signals cross](#how-signals-cross)). The board supplies both.

---

## Build one

Pass `fpga: true` to the testbench generator:

```ts
generateTestbenches({ dut, testbench, ..., harness: build => new SliceOrderHarness(build), fpga: true })
```

Each build folder then holds two tops around the same harness file, and the map of the second:

| File | What it is |
|---|---|
| `tb_<harness>.sv` | The `SimTop` |
| `fpga_<harness>.sv` | The `FPGATop`, which a board's top instantiates |
| `fpga_<harness>.map.json` | Its register map, for the host's driver |
| `tb_fpga_<harness>.sv` | `FPGASimTop`, which simulates the board and the host |

The regression index lists a run for each `tb_fpga_<harness>`. A reloaded one runs all of its
configuration's testcases, one after the other, so its testcase in the index is `all_testcases`.

`new FPGATop({ name, harness })` does the same for a harness built without the generator.

---

## Run a testcase

**Reloaded.** One image runs any testcase that fits its memories.

1. Wait until `STATUS.READY` is 1.
2. For each pattern memory, write its records to its load window, and the number of records to its
   `LENGTH`.
3. Write 1 to `CTRL.START`.
4. Read `STATUS` until `DONE` is 1.
5. Read the result: `PASS` or `FAIL`, `CYCLES`, and for a failure the `FAIL_<i>` words and the
   first-error record of each check whose bit is set.
6. Write 0 to `CTRL.START`. For the next testcase, go to step 2.

**Preloaded.** The bitstream fills the memories, and `START` is 1 after reset, so the run starts by
itself. Do steps 4 and 5. To run it again, write 0 and then 1 to `CTRL.START`.

**The end of a run** is where `SimTop` ends one: the report domain's first cycle with a `fail` bit or
`done` high. `FPGATop` keeps the `fail` bits and the cycle number of that cycle. So a run gives the same
checks, records and cycle on an FPGA as in simulation. With several clock domains the cycle can differ
by a few, because the clocks line up differently when their resets are released.

A run that never ends leaves `DONE` at 0. The host decides how long to wait: the configuration's
`maxCycles`, in the report domain's clock.

---

## The register map

Registers are 32 bits wide, at byte offsets from the start of the port's address range. The offsets in
the first two tables are the same for every harness. `<top>.map.json` has the rest.

| Offset | Register | Access | Contents |
|---|---|---|---|
| `0x00` | `ID` | read | `0x46504754`, `FPGT` in ASCII |
| `0x04` | `VERSION` | read | The version of this map: 1 |
| `0x08` | `CONFIG` | read | `[11:0]` the number of checks; `[23:12]` of pattern memories; `[31]` 1 for a reloaded build |
| `0x0c` | `CTRL` | read, write | `[0]` `START`: 1 lets the harness run, 0 holds it in reset |
| `0x10` | `STATUS` | read | The bits below |
| `0x14` | `CYCLES` | read | The cycle in which the run ended, counted from reset in the report domain. 0 until `DONE`. It wraps after 2³² cycles |
| `0x18` | `LOAD_STRIDE` | read | The bytes from one record to the next in a load window. 0 when preloaded |
| `0x100 + 4·i` | `FAIL_<i>` | read | The `fail` bits of checks 32·i to 32·i + 31. 0 until `DONE` |
| `0x200 + 4·i` | `SIM_ONLY_<i>` | read | The same bits, set for a check that only a simulation build makes |
| `0x1000 + 16·k` | `MEM_<k>` | | Pattern memory k's four registers, below |
| `0x10000` | `RECORDS` | read | The first-error records |
| `0x100000` | `LOAD` | write | The load windows, reloaded only |

| `STATUS` bit | Name | 1 when |
|---|---|---|
| 0 | `DONE` | The run has ended |
| 1 | `PASS` | It has ended, and no check failed |
| 2 | `FAIL` | It has ended, and a check failed |
| 3 | `RUNNING` | The harness is out of reset, and the run hasn't ended |
| 4 | `READY` | Every clock of the harness has run since the board's reset |

| Offset in `MEM_<k>` | Register | Access | Contents |
|---|---|---|---|
| `0x0` | `BASE` | read | The offset of the memory's load window in this map. 0 when preloaded |
| `0x4` | `DEPTH` | read | The most records it holds |
| `0x8` | `WORD_WIDTH` | read | The bits in a record's word |
| `0xc` | `LENGTH` | read, write | The number of records in the testcase. Read-only when preloaded |

Memory k is the harness's memory with `load_sel` k, in the order in which the harness registers its
components. An offset that isn't in the map reads 0, and a write to it does nothing.

**`SIM_ONLY` matters when reading a pass.** A check made in `simOnly()`
([testbench.md](testbench.md#simulation-only-checks)) isn't in the synthesizable harness, so its
`FAIL` bit is always 0 there. Report it as not checked.

### Load windows

Record `i` of memory k starts at `BASE + i · LOAD_STRIDE`. Its word is the one a line of the pattern file
holds, as `PatternMemory` stores it, padding included. Write it as 32-bit words, the lowest first.
The last one, number ⌈`WORD_WIDTH` / 32⌉, puts the record in the memory.

- Write whole words only. A write with a byte strobe low is ignored.
- Writes while `START` is 1 are ignored.
- Don't write past `DEPTH`: the window is as large as the deepest memory needs, and in a
  shallower one the address wraps.
- `LENGTH` can be written at any time. A run uses the value from before its `START`.
- A window can't be read: it reads 0.

### First-error records

A check's record is the values that its detail line prints ([testbench.md](testbench.md#pass-and-fail)),
in order. Each value takes ⌈width / 32⌉ words, the lowest first. The map file gives the signal, width and
offset of each value, and the `$display` format that prints them:

```json
{
  "name": "order",
  "description": "the slice carries every record once, in order, unchanged",
  "fail": { "offset": 256, "bit": 0 },
  "simOnly": false,
  "record": {
    "format": "record %0d: got %h, expected %h",
    "values": [
      { "signal": "chk_m_out.err_index", "width": 6, "offset": 65536 },
      { "signal": "chk_m_out.err_got", "width": 33, "offset": 65540 },
      { "signal": "chk_m_out.err_want", "width": 33, "offset": 65548 }
    ]
  }
}
```

A record is valid once its check's `FAIL` bit is 1, until `START` is cleared. So a component's detail
signals must hold from the cycle its check fails. Every tier-1 component's do.

### What tssv-noc's `NP_VIP_REQ_033` asks for

| It names | Here |
|---|---|
| Sequence base and length, per stream | `MEM_<k>_BASE` and `MEM_<k>_LENGTH`. The base is where the host writes the records. A memory is always read from its record 0, so there is no start pointer |
| Start | `CTRL.START` |
| Done | `STATUS.DONE` |
| Pass or fail | `STATUS.PASS`, `STATUS.FAIL`, and a bit per check in `FAIL_<i>` |
| The first mismatch | The first-error records |

---

## On a board

**Connect the port.** `s_axil_*` is a plain AXI4-Lite subordinate port, 32 bits of data and 32 of
address, without `AxPROT`. On AWS F2 it connects to the Shell's OCL port signal by signal, with
`clk_mmio` on `clk_main_a0` and `rst_b_mmio` on `rst_main_n`. The map's `size` is the address space it
needs. F2's OCL window is 64 MiB.

**Supply the clocks.** Give each `clk_<d>` a clock of any frequency. The board's top makes them, for
example with an MMCM, because that is specific to the part. The harness's `period` and `phase` are for
simulation only.

**Release `rst_b_mmio` on `clk_mmio`.** It is the only reset to supply. `FPGATop` releases each of the
harness's resets on its own clock, and honours `releaseAfter`.

**Tell the tools that the clocks are unrelated:**

```tcl
set_clock_groups -asynchronous -group [get_clocks clk_mmio] -group [get_clocks clk_wr] -group [get_clocks clk_rd]
```

### How signals cross

Every signal between `clk_mmio` and a harness clock is one of these two:

- **One bit from a flop,** through a `CDCSynchronizer`.
- **A value that holds while it is read.** A synchronized bit says when it may be read: the loaded word and
  its address hold while their request goes to the memory's domain and back; a record's address and its
  word do the same; the result and the cycle count hold from the end of the run, which crosses first;
  the record counts hold while the harness is out of reset. This is the one exception to SYN-3 of the
  [SV guide](../rtl-style/sv-style/sv-coding-style.md): the value itself goes through no synchronizer.
  `report_cdc` lists these paths, since it can't see the protocol.

### Limits

- **A clock that stops.** The registers answer whatever the harness's clocks do. A load or a read of a
  record waits for the harness's clock, so it hangs the bus if that clock is dead. `READY` shows that each
  clock has run, not that it still does.
- **Test length.** A testcase fits in the memories. Pausing a run to refill them is
  [#286](https://github.com/TypeScriptSystemVerilog/TSSV/issues/286).
- **Size.** The map has room for 2048 checks, 3840 memories and 245,760 words of records. All records go
  through one multiplexer, in one cycle of the report domain.

---

## Testing it

`FPGASimTop` plays the board and the host. It does everything through the AXI4-Lite port, as a driver
would: it checks the constant registers, loads each testcase of its load list, `fpga_load.txt`, runs it and
prints `SimTop`'s PASS or FAIL lines. It then runs each testcase a second time without loading it, after
writing over the memories and a `LENGTH` while the first run was going. So a pass also shows that a run
ignores those writes, and that the memories keep their contents through a reset.

| Command | What it shows |
|---|---|
| `make -C verilatorTB tb_regression_sim` | SliceOrder and SFIFOWave (a cycle table), in both modes, and LoadBus, with two clock domains and four memories, pass through `FPGATop` |
| `make -C verilatorTB tb_failing_sim` | Two testcases that must fail give the same FAIL lines, records and cycle from `SimTop` and from `FPGATop`'s registers |
| `node out/test/tb/test_FPGATop.js` | The map's offsets, and the harnesses that `FPGATop` refuses |
| `fpga/synth/` | Vivado builds it without an error or a critical warning |

### Evidence

Each break was made in the generated `FPGATop` of SliceOrder's `stages2`, reloaded, or of LoadBus where
named, and then undone.

| Break | Result |
|---|---|
| A record is committed a word early | `order`, record 0 |
| Load address off by one (LoadBus) | `order`, source 2, record 0 |
| A memory's write goes to the wrong domain (LoadBus) | `order`, source 2, record 0 |
| A memory is enabled by another domain's `load_en` (LoadBus) | `order`, source 0, record 0 |
| The bus doesn't wait for a load to finish (LoadBus) | `order`, source 1, record 2 |
| Loads aren't ignored while running | `order`, record 0, in the second run |
| A run takes a `LENGTH` written while it is going | `progress`, phase 0 |
| `START` is ignored | `STATUS` after `START` is cleared |
| The run never ends | Timeout |
| `CYCLES` doesn't hold | `CYCLES` moved after the run |
| `releaseAfter` is ignored (LoadBus) | `rst_b_wr` is released before `rst_b_rd` |
| A load list count one short: the injector's, the checker's | `progress`, phase 5; `order`, record 47 |
| A load list with two lines swapped, or more records than the depth | `FPGASimTop`'s `$fatal`, naming the line |
| With a testcase that must fail: the `fail` bits are lost | The run passes, which `tb_failing_sim` rejects |
| The same: the run ends only at `done` | Cycle 151 for `SimTop`'s 50 |
| The same: a record read doesn't wait for its word | Record 0 for `SimTop`'s 20 |

Two breaks pass. Committing every word of a record, not only the last, leaves the same contents. Reading
the `fail` bits before the end of the run has crossed is a fault of timing between clocks, which a
simulation without delays doesn't show.
