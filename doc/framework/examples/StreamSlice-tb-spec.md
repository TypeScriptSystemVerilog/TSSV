# TB Specification: `StreamSlice`

> **DUT:** `StreamSlice`, a test-only valid/ready register slice (`ts/test/tb/streamDuts.ts`). It
> has no module spec; its class comment is its spec.
> **Testbenches:** `SliceOrder` (harness `SliceOrderHarness`, `ts/test/tb/RecordStreamHarness.ts`)
> **Runner:** `ts/test/tb/test_SliceOrderTB.ts`, writing `sv-examples/tb/StreamSlice/SliceOrder/`
> **Status:** Example. The testbench generator's example (TSSV#200), written from
> [the TB spec template](../../templates/tb-spec-template.md).

StreamSlice's other testbench, SliceCycle (`SliceCycleHarness`, `ts/test/tb/test_SliceCycleTB.ts`),
checks the slice cycle by cycle against a table. The generator builds it too, in both modes, with
a table for each configuration ([testbench.md](../testbench.md#a-testcase-for-some-configurations)).
This example spec covers SliceOrder only.

---

## Overview

SliceOrder checks that a StreamSlice of 2 or 3 stages carries every record once, in order,
unchanged, while traffic phases throttle both ends: at full rate, at random rates, under heavy
backpressure, with occasional stalls, and with sparse traffic. It is the generator's example, so
the harness holds no test content: the stages and depths come from configuration files, and the
records from testcase files, in either run mode.

| What the class comment promises | Testcases | Checks |
|---|---|---|
| Nothing is lost, duplicated or reordered | `seeded_packets`, `continued` | `order` |
| The output holds while `out_ready` is low, and `in_ready` falls once the stages fill | `seeded_packets`, `continued` (phases R1–R4) | `order`, `progress` |
| A word every cycle at full rate | `seeded_packets`, `continued` (phases F1, F2) | `progress` (rate is not checked; see Limitations) |

---

## Block diagram

```mermaid
flowchart LR
  subgraph clk["clk (period 10)"]
    inj["inj_s_in<br/>RecordInjector<br/>h.inj_s_in.pattern<br/>LFSR: data from seed"] -->|"s_in: valid, ready, {last, data}"| dut["dut<br/>StreamSlice<br/>stages from the configuration"]
    dut -->|"m_out: valid, ready, {last, data}"| chk["chk_m_out<br/>RecordChecker, inOrder<br/>h.chk_m_out.pattern<br/>LFSR: data from seed"]
    phases["traffic_phases<br/>TrafficPhases<br/>6 phases, depth / 6 records each"] -->|"valid_rate, limit"| inj
    phases -->|"ready_rate, limit"| chk
    chk -->|drained| phases
  end
  load(["load port: load_en, load_sel, load_addr, load_data, records<br/>(reloaded only, from SimTop's loader)"]) -.->|"load_sel 0"| inj
  load -.->|"load_sel 1"| chk
```

`done` is `inj_done && phases_done`: every record sent, every phase drained, then 16 quiet cycles.

---

## Clocks and resets

One clock, `clk`, period 10, and one reset, `rst_b`, held for 4 cycles. In reloaded mode the reset
is also held until SimTop's loader has loaded both memories on `clk`.

---

## Configurations

| Configuration | `parameters` | `depths` | `maxCycles` |
|---|---|---|---|
| `stages2` | `{ "stages": 2 }` | `h.inj_s_in.pattern`: 48, `h.chk_m_out.pattern`: 48 | 2000 |
| `stages3` | `{ "stages": 3 }` | `h.inj_s_in.pattern`: 48, `h.chk_m_out.pattern`: 48 | 2000 |

`stages` is the only parameter (`sliceOrderParameters()` refuses any other). Both memories need
one depth, a multiple of 6, since each phase sends depth / 6 records.

Fixed in every configuration:

- **The record:** `last` (1 bit) and `data` (32 bits), `SLICE_FIELDS`, carried as a 33-bit word.
- **LFSR payloads:** `SLICE_LFSR`, a 64-bit [LFSR](../../modules/LFSR/LFSR-spec.md) with the
  library's polynomial, x^64 + x^63 + x^61 + x^60 + 1, and reset seed `0x5eed5eed5eed5eed`, fills
  `data`, stepping 32 shifts per record. A record stores a `seed`: non-zero restarts the LFSR
  there, 0 continues it.
- **Traffic:** the standard phases without `full_rate` (F1 full rate, R1 random, R2 heavy
  backpressure, R3 occasional stalls, R4 sparse, F2 full rate), depth / 6 records each, a phase
  timeout of 25 cycles per record, and throttle seed `0xC0FFEE`.

---

## Interfaces and pattern formats

Both memories hold the same record: `last` in one hex digit, then the 64-bit `seed` in four groups,
a 68-bit word. The slice changes nothing, so a testcase's expected file holds the same packets as
its stimulus.

### `s_in`

| | |
|---|---|
| Component | `inj_s_in`, RecordInjector, throttled by `valid_rate`, stopped at `limit` |
| Memory | `h.inj_s_in.pattern` |
| Record | `last` (1 bit), `seed` (64 bits), in place of `data` |
| Radix | `$readmemh` |
| Payload | `data` from the LFSR, restarted at each non-zero seed |

```text
// StreamSlice, testcase seeded_packets: stimulus for s_in, a seed per packet
// $readmemh, one record per line: last _ seed[63:48] _ seed[47:32] _ seed[31:16] _ seed[15:0]
//   last: 1 bit, one hex digit; seed: 64 bits
// 48 records in 22 packets
// packet 0: 1 record
1_3c1e_ba8b_4dcc_c148
```

### `m_out`

| | |
|---|---|
| Component | `chk_m_out`, RecordChecker in inOrder mode, ready at `ready_rate`, `drained` at `limit` |
| Memory | `h.chk_m_out.pattern` |
| Record | as `s_in` |
| Radix | `$readmemh` |
| Payload | `data` regenerated by the checker's own LFSR from the expected seeds |

```text
// StreamSlice, testcase continued: expected on m_out: the packets as sent
// $readmemh, one record per line: last _ seed[63:48] _ seed[47:32] _ seed[31:16] _ seed[15:0]
//   last: 1 bit, one hex digit; seed: 64 bits
// 44 records in 21 packets
// packet 0: 4 records
0_0000_0000_0000_0000
```

---

## Testcases

| Testcase | Records | Made by | Exercises |
|---|---|---|---|
| `seeded_packets` | 48 in both memories | `sliceOrderTestcase(48)` | Packets of 1 to 4 records, each packet's first record seeded: every phase gets its 8 records |
| `continued` | 44 in both memories | `sliceContinuedTestcase(44)` | Packets of other lengths, a seed on every third packet from packet 1 only. Record 0 continues from the LFSR's reset seed, and payloads continue across packets. Fewer records than the depth, so the last phase sends 4 |

---

## Checks

| Check | Component | Requires | Detail line |
|---|---|---|---|
| `order` | `chk_m_out` | the slice carries every record once, in order, unchanged | `record %0d: got %h, expected %h` |
| `progress` | `traffic_phases` | every phase drains within its timeout | `phase %0d did not drain within its timeout` |

StreamSlice declares no port contracts: its ready chain is combinational by design.

---

## How outputs are matched across interfaces

One output, matched in order: the checker compares each record on `m_out` with the next expected
record, `last` and `data`, the data regenerated from the expected seeds. A record after the last
expected one, a missing record, and a reordered record all fail `order` or, if a record never
arrives, `progress`. Timing is not checked: the cycle a record appears in is SliceCycle's job.

---

## Run modes

| Mode | Supported | Builds | Notes |
|---|---|---|---|
| `preloaded` | yes | one per configuration and testcase: 4 | each testcase's files and counts compiled in |
| `reloaded` | yes | one per configuration: 2, each run with both testcases | SimTop loads `patterns/load.txt` |

A testcase may hold up to 48 records per memory, the configured depth.

---

## Running

```bash
npx tsc && node out/test/tb/test_SliceOrderTB.js   # writes sv-examples/tb/StreamSlice/SliceOrder/
make -C verilatorTB tb_regression_sim              # builds and runs every line of its regression.txt
```

Each run passes in the same number of cycles in both modes:

| Run | preloaded | reloaded |
|---|---|---|
| `stages2 seeded_packets` | 151 | 151 |
| `stages2 continued` | 147 | 147 |
| `stages3 seeded_packets` | 153 | 153 |
| `stages3 continued` | 149 | 149 |

The runner also generates each build's FPGATop ([fpga-top.md](../fpga-top.md)), and those runs take the
same number of cycles.

---

## Evidence

Each break was seen to fail, on `reloaded stages2 seeded_packets`. The pattern-file and load-list
breaks need no rebuild.

| Break | Result |
|---|---|
| Expected record 0's lowest digit changed | `FAIL order`, record 0: got `14dccc148`, expected `14dccc140` |
| The injector's count in the load list one short, 47 | `FAIL progress`, phase 5 |
| The checker's count in the load list one short, 47 | `FAIL order`, record 47 |
| The load list's two memory lines swapped | `$fatal`: line 2 of `patterns/load.txt` isn't for `h.inj_s_in.pattern` |
| SimTop's loader writes the checker's record i at address i + 1 | `FAIL order`, record 0 |

---

## Limitations and open points

- **Rate isn't checked.** No phase raises `full_rate`, so the full-rate phases show only that the
  records get through, not that one arrives every cycle.
- **No stored payloads.** Every record's data comes from an LFSR. Stored payloads are covered by
  `tb_RecordStream_tied` and `tb_AFIFOStream_two_domains`.
- **A loader shifting every memory alike goes unseen.** Loading every record at i + 1 shifts the
  stimulus and the expected records together, and both read the same unwritten word 0.
- **The high bits of a seed don't reach its own record's payload.** The data is the LFSR's low 32
  bits, so changing a seed's top 32 bits leaves the seeded record's data as it was. They reach the
  next record's, through the feedback.
