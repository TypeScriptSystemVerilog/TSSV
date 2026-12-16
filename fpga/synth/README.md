# Synthesizing an FPGATop in Vivado

These scripts synthesize an [`FPGATop`](../../doc/framework/fpga-top.md) on its own, out of context, and
fail if Vivado gives an error or a critical warning. They need no board files. CI doesn't run them, because
it has no Vivado.

1. Generate a testbench with `fpga: true`.
2. Stage the tops to build. Without arguments this generates and stages SliceOrder, TSSV's example, in both
   run modes:

   ```bash
   fpga/synth/prep.sh
   fpga/synth/prep.sh <build folder>/fpga_<harness>.sv ...
   ```

3. Synthesize them. This needs Vivado, and nothing else from the repo but this folder, so it can be copied
   to the machine that has it:

   ```bash
   fpga/synth/run.sh
   ```

4. Read `results/summary.txt`. `results/<top>/` has the log, the utilization, timing and CDC reports, and a
   checkpoint.

| Variable | Default | What it sets |
|---|---|---|
| `FPGA_PART` | `xcvu47p-fsvh2892-2-e`, the part on AWS F2 | The part |
| `FPGA_TOPS` | | The tops for `prep.sh`, separated by spaces, when it gets no arguments |

`clocks.tcl` gives the host's clock 4 ns and each of the harness's 8 ns, and declares them unrelated.

## What the summary shows

- The errors, critical warnings and warnings, and each message ID's count.
- What each pattern memory became: block RAM, UltraRAM, LUT RAM or logic. For block RAM, also how many
  hold contents from the bitstream: a preloaded memory's do, and a reloaded one's don't. Look for a large
  memory that became logic, which no warning reports. Two preloaded memories with the same
  contents can share their block RAMs, a port each: then only one of them is listed.
- The flops of the first-error records. If Vivado had removed them, a host would read nothing.
- The utilization, and the slack of each clock.
