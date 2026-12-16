# TB Specification: `AXI4Lite_to_Memory`

> **DUT:** `AXI4Lite_to_Memory`, [module spec](AXI4Lite_to_Memory-spec.md)
> **Testbenches:** `BridgeTable` (harness `BridgeTableHarness`, `ts/test/tb/BridgeTableHarness.ts`)
> **Runner:** `ts/test/tb/test_BridgeTableTB.ts`, writing `sv-examples/tb/AXI4Lite_to_Memory/BridgeTable/`
> **Status:** Review

---

## Overview

BridgeTable is a directed table. It drives the bridge's AXI4-Lite port, plays the slave on its Memory port, and checks every output cycle by cycle. Each row names every control output, so a pulse that comes early, late or twice fails.

| Test Plan row | Cases in the table |
|---|---|
| A write whose address and data arrive together, address first, and data first | `write, address and data together`; `write, address two cycles before data`; `write, data a cycle before address` |
| A read | `read` |
| Wait states | `read with two wait states ...`; `write with two wait states` |
| A response that isn't taken at once | `write response held until it is taken ...`; `read with two wait states ...` |
| A write and a read that are both ready | `a write and a read together, twice ...` |
| A read that arrives while a write is in flight | `a read that arrives while a write is in flight ...` |
| An address inside a word | `an address inside a word names the whole word` |
| A slave that is busy before the request | `a request waits for a slave that is busy on its own account` |
| No combinational path to an AXI4-Lite output | `npm run check:port-contracts` |
| A `DATA_WIDTH` that AXI4-Lite doesn't allow | `assert.throws` in the runner |

---

## Block diagram

```text
play ──s_axil_* inputs, mem_ready, mem_data_rd──▶ dut ──s_axil_* outputs, mem_*──▶ chk
  └────────────────────────── row, fetch, run ──────────────────────────────────────┘
```

The harness ties each `mem_*` net to the Memory bundle between the bridge and the table.

---

## Clocks and resets

One clock, `clk`, period 10, and one reset, `rst_b`.

---

## Configurations

| Configuration | `parameters` | `depths` | `maxCycles` |
|---|---|---|---|
| `d32_a32` | `{ "dataWidth": 32, "addrWidth": 32 }` | `h.play.pattern`: 128, `h.chk.pattern`: 128 | 200 |
| `d64_a40` | `{ "dataWidth": 64, "addrWidth": 40 }` | `h.play.pattern`: 128, `h.chk.pattern`: 128 | 200 |

---

## Interfaces and pattern formats

A record is a row, one cycle. `bridgeLanes()` gives both memories' lanes: `h.play.pattern` holds every bridge input but the clock and reset, then the slave's `mem_ready` and `mem_data_rd`. `h.chk.pattern` holds every bridge output, each with its care bit.

---

## Testcases

| Testcase | Configuration | Made by | Exercises |
|---|---|---|---|
| `directed32` | `d32_a32` | `bridgeCases()` | The cases above, with 4-byte words |
| `directed64` | `d64_a40` | `bridgeCases()` | The same cases, with 8-byte words |

The expected values come from the module spec's rules and timing diagram.

---

## Checks

One check per output, named after it (`s_axil_awready`, `mem_we`, ...), by the `VectorChecker` `chk`: the output follows the testcase's table. Its detail line is `first differs in cycle %0d: %h, expected %h`. Every build makes every check.

---

## How outputs are matched across interfaces

By cycle: every output is compared with the same row of the table.

---

## Run modes

| Mode | Supported | Builds | Notes |
|---|---|---|---|
| `preloaded` | yes | one per configuration and testcase | |
| `reloaded` | not generated | | Each configuration has one testcase, so a reloaded build would add nothing |

---

## Running

```bash
npx tsc && node out/test/tb/test_BridgeTableTB.js   # writes sv-examples/tb/AXI4Lite_to_Memory/BridgeTable/
make -C verilatorTB tb_regression_sim               # builds and runs every line of regression.txt
```

---

## Evidence

Each break was made in the generated bridge of `d32_a32`, and then undone:

| Break | Caught by |
|---|---|
| `awready` high while the channel is full | `s_axil_awready`, cycle 3 |
| A write goes out without its data | `mem_we`, cycle 8 |
| The request repeats while its access is in flight | `mem_we`, cycle 4 |
| A request doesn't wait for a response to be taken | `mem_we`, cycle 22 |
| `bvalid` isn't held | `s_axil_bvalid`, cycle 22 |
| The strobes are ignored | `mem_wstrb`, cycle 24 |
| Wait states are ignored | `mem_re`, cycle 36 |
| `rvalid` isn't held | `s_axil_rvalid`, cycle 38 |
| `rdata` follows the slave after the access | `s_axil_rdata`, cycle 38 |
| The address follows a read that arrives while a write is in flight | `mem_addr`, cycle 49 |
| Reads always go first | `mem_we` and `mem_re`, cycle 64 |
| The address keeps its byte bits | `mem_addr`, cycle 71 |
| A request ignores `mem.READY` | `mem_re`, cycle 79 |

---

## Limitations and open points

- The table is directed, so it has no random traffic. `FPGATop`'s testbenches send the bridge several hundred accesses with varied gaps between the channels.
