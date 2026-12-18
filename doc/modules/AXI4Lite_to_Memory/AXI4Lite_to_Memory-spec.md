# Module Specification: `AXI4Lite_to_Memory`

> **Source:** `ts/src/modules/AXI4Lite_to_Memory/`
> **Status:** Review

---

## Overview

Converts an AXI4-Lite subordinate port into a [`Memory`](../../reference/Memory.md#memory) master port, so that an AXI4-Lite host can reach a `RegisterBlock`, or any slave that follows the Memory contract. It does one access at a time: it takes a request, issues one Memory request, waits until the access settles, and responds. `FPGATop` ([fpga-top.md](../../framework/fpga-top.md)) uses it to put a testbench's registers on a board's MMIO bus.

It is built for a control bus, not for throughput. Every AXI4-Lite output comes from a flop, as AXI asks of a subordinate. [`APB_to_Memory`](../APB_to_Memory/APB_to_Memory-spec.md) is the same bridge for APB4.

---

## Parameters

Defined in `AXI4Lite_to_Memory_Parameters extends TSSVParameters`.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `DATA_WIDTH` | `32 \| 64` | `32` | Data bus width in bits. AXI4-Lite allows only these two; any other value throws |
| `ADDR_WIDTH` | `IntRange<16, 64>` | `32` | Address bus width in bits |

The module takes no `name`: TSSV derives its module name from the parameters, `AXI4Lite_to_Memory_<ADDR_WIDTH>_<DATA_WIDTH>`, so bridges of different widths are different modules (PARAM-2) ([concepts.md §2](../../framework/concepts.md#opting-in-to-name)).

---

## IO Ports

| Port | Direction | Width | Clock/Reset | Description |
|---|---|---|---|---|
| `clk` | `input` | 1 | `isClock: 'posedge'` | The clock of both buses |
| `rst_b` | `input` | 1 | `isReset: 'lowasync'` | Active-low asynchronous reset |
| `s_axil_awaddr`, `_awvalid`, `_awready` | `input`, `input`, `output` | `ADDR_WIDTH`, 1, 1 | — | Write address channel |
| `s_axil_wdata`, `_wstrb`, `_wvalid`, `_wready` | `input` ×3, `output` | `DATA_WIDTH`, `DATA_WIDTH / 8`, 1, 1 | — | Write data channel |
| `s_axil_bresp`, `_bvalid`, `_bready` | `output` ×2, `input` | 2, 1, 1 | — | Write response channel |
| `s_axil_araddr`, `_arvalid`, `_arready` | `input`, `input`, `output` | `ADDR_WIDTH`, 1, 1 | — | Read address channel |
| `s_axil_rdata`, `_rresp`, `_rvalid`, `_rready` | `output` ×3, `input` | `DATA_WIDTH`, 2, 1, 1 | — | Read data channel |

`axi4LitePorts(addrWidth, dataWidth)`, exported beside the class, gives the `s_axil_*` ports, for a module that brings them out.

There is no `AxPROT`: the bridge would ignore it, and a host that drives it leaves it unconnected.

### Interfaces

| Interface | Role | Description |
|---|---|---|
| `mem` | `Memory`, `bidi`, outward (master) | Drives a `RegisterBlock`, or any slave that follows the Memory contract |

### Port contracts

AXI allows no combinational path from a subordinate's inputs to its outputs. The bridge declares the paths that a faster one would be tempted by, and `npm run check:port-contracts` checks them: within each channel (`awvalid` to `awready`, `wvalid` to `wready`, `bready` to `bvalid`, `arvalid` to `arready`, `rready` to `rvalid`), and from a response to the next request (`bready` to `awready`, `rready` to `arready`).

---

## Functional Description

### Normal operation

1. **Taking a request.** Each of the three request channels (write address, write data, read address) holds one transfer. A channel's `READY` is high while it is empty. A write's address and data may arrive in either order, or together.
2. **Choosing an access.** A read is ready to go when its address is held; a write, when both its address and its data are. If both are ready, the one that didn't go last goes first. After reset that is the read.
3. **The Memory request.** `mem.RE` or `mem.WE` is high for one cycle, when no access is in flight, no response is waiting to be taken, and `mem.READY` is high. `mem.ADDR`, and for a write `mem.DATA_WR` and `mem.WSTRB`, hold from that cycle until the access settles.
4. **Settling.** From the next cycle on, the first cycle with `mem.READY` high ends the access. A read captures `mem.DATA_RD` in that cycle. The request's channels become empty.
5. **The response.** `s_axil_bvalid` or `s_axil_rvalid` rises in the cycle after, and holds until the host takes it. `BRESP` and `RRESP` are always `OKAY`, because a Memory bus has no errors.

**Addresses.** An address names a whole word. `mem.ADDR` is the AXI address with the bits that pick a byte set to 0. `WSTRB` says which bytes a write changes, and a read returns every byte of the word.

### Reset behavior

The channels are empty, so the three `READY` outputs are high. No response is valid, and no Memory request goes out.

### Edge cases

- **A second request while one is in flight.** A read can be taken while a write is in flight, and the other way round. It goes out once the first one's response has been taken. A second write isn't taken until the first has settled.
- **A response that isn't taken.** It blocks the next access, of either kind, but not the taking of a request.
- **A slave that is busy when a request arrives.** The request waits until `mem.READY` is high.
- **A slave that never raises `READY`.** The access never completes, and the host waits for its response.

---

## Timing

A write, then a read, against a zero-wait slave. The response comes 3 cycles after the request is taken. Each wait state adds one.

<!-- wavedrom AXI4Lite_to_Memory-timing-zero-wait.svg
{
  "signal": [
    {"name": "clk",            "wave": "p.........", "node": "..C...D"},
    {"name": "s_axil_awvalid", "wave": "10........"},
    {"name": "s_axil_awready", "wave": "10.1......"},
    {"name": "s_axil_wvalid",  "wave": "10........"},
    {"name": "s_axil_wready",  "wave": "10.1......"},
    {"name": "s_axil_bvalid",  "wave": "0..10....."},
    {"name": "s_axil_bready",  "wave": "1........."},
    {"name": "s_axil_arvalid", "wave": "0...10...."},
    {"name": "s_axil_arready", "wave": "1....0.1.."},
    {"name": "s_axil_rvalid",  "wave": "0......10."},
    {"name": "s_axil_rdata",   "wave": "x......=x.", "data": ["Q"]},
    {"name": "mem.WE",         "wave": "010.......", "node": ".A"},
    {"name": "mem.RE",         "wave": "0....10...", "node": ".....B"},
    {"name": "mem.ADDR",       "wave": "x=.x.=.x..", "data": ["A1", "A2"]},
    {"name": "mem.DATA_RD",    "wave": "x.....=x..", "data": ["Q"]},
    {"name": "mem.READY",      "wave": "1........."}
  ],
  "edge": ["A~>C capture", "B~>D capture"]
}
-->

![AXI4Lite_to_Memory timing: a write and a read, zero-wait slave](AXI4Lite_to_Memory-timing-zero-wait.svg)

At best the bridge carries an access every 3 cycles.

---

## Internal Architecture

No sub-blocks.

| Signal | Width | Description |
|---|---|---|
| `aw_full_q`, `w_full_q`, `ar_full_q` | 1 | The channel holds a transfer |
| `aw_word_q`, `ar_word_q` | `ADDR_WIDTH` less the byte bits | The held word addresses |
| `w_data_q`, `w_strb_q` | `DATA_WIDTH`, `DATA_WIDTH / 8` | The held write data and strobes |
| `go`, `pick_rd` | 1 | A request goes out in this cycle; it is a read |
| `busy_q`, `is_rd_q` | 1 | An access is in flight; the last access was a read |
| `wr_settled`, `rd_settled` | 1 | The access in flight ends in this cycle |

---

## Dependencies

| Import | Source | Purpose |
|---|---|---|
| `Module`, `TSSVParameters`, `IntRange`, `Expr` | `tssv/lib/core/TSSV` | Base class and types |
| `Memory` | `tssv/lib/interfaces/Memory` | Memory master interface |

---

## Test Plan

[The TB spec](AXI4Lite_to_Memory-tb-spec.md) says how each row is tested. `FPGATop`'s testbenches also run the bridge in front of a `RegisterBlock` ([fpga-top.md](../../framework/fpga-top.md)).

| Test case | Checked |
|---|---|
| A write whose address and data arrive together, address first, and data first | One request, with its address, data and strobes |
| A read | One request, and the data the slave returned |
| Wait states | The address and data hold, and the response waits |
| A response that isn't taken at once | It holds, and the next access waits |
| A write and a read that are both ready | They take turns |
| A read that arrives while a write is in flight | The write's address doesn't change |
| An address inside a word | `mem.ADDR` is the word's |
| A slave that is busy before the request | The request waits |
| No combinational path to an AXI4-Lite output | The port contracts |
| A `DATA_WIDTH` that AXI4-Lite doesn't allow | Throws |

---

## Implementation Notes

- **Plain ports, not the `AXI4_Lite` interface.** The bridge sits at the edge of a chip or of an FPGA design, where a board's tools connect flat signals. The `AXI4_Lite` class also carries full-AXI signals, such as `AWLEN` and `AWID`.
- **Style-guide deviations** (SHOULD rules of the [TSSV guide](../../rtl-style/tssv-style/tssv-coding-style.md)), the same as `APB_to_Memory`'s: the reset is `rst_b` (MOD-4), and the parameters are `DATA_WIDTH` and `ADDR_WIDTH`, after the `Memory` parameters they set (IDENT-2).
