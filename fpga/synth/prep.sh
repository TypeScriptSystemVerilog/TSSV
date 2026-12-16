#!/usr/bin/env bash
# Stages FPGA tops for run.sh, which needs only this directory and Vivado: so it can run on a machine
# without Node or this repo. Each top is an fpga_<harness>.sv that the testbench generator wrote with
# `fpga: true` (doc/framework/fpga-top.md).
#
# Usage: prep.sh [<path to fpga_<harness>.sv> ...]
#
# Without arguments it takes the paths in $FPGA_TOPS, separated by spaces, and without those it generates
# SliceOrder, TSSV's example, and stages its 2-stage slice in both modes.
#
# For each top, gen/<top>/ gets build/ (the SV of the top's build folder, and its pattern files), and
# dut/ (the configuration's DUT, when the generator wrote one).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"

tops=("$@")
if [ ${#tops[@]} -eq 0 ]; then read -r -a tops <<< "${FPGA_TOPS:-}"; fi
if [ ${#tops[@]} -eq 0 ]; then
  (cd "$root" && npx tsc && node out/test/tb/test_SliceOrderTB.js > /dev/null)
  d="$root/sv-examples/tb/StreamSlice/SliceOrder"
  tops=("$d/preloaded/stages2/seeded_packets/fpga_SliceOrder_stages2_seeded_packets.sv" "$d/reloaded/stages2/fpga_SliceOrder_stages2_reloaded.sv")
fi

rm -rf "$here/gen"
for sv in "${tops[@]}"; do
  top="$(basename "$sv" .sv)"
  build="$(cd "$(dirname "$sv")" && pwd)"
  out="$here/gen/$top"
  mkdir -p "$out/build"
  cp "$build"/*.sv "$out/build/"
  # A preloaded top reads its pattern files while it is synthesized. A reloaded one has none
  if [ -d "$build/patterns" ]; then cp -r "$build/patterns" "$out/build/"; fi
  # <dir>/preloaded/<configuration>/<testcase> or <dir>/reloaded/<configuration>, capturing <dir> and
  # <configuration>: the DUT is in <dir>/dut/<configuration> (TSSV's dutDirOf())
  if [[ $build =~ ^(.*)/(preloaded|reloaded)/([^/]+)(/.*)?$ ]]; then
    dut="${BASH_REMATCH[1]}/dut/${BASH_REMATCH[3]}"
    if [ -d "$dut" ]; then mkdir -p "$out/dut"; cp "$dut"/*.sv "$out/dut/"; fi
  fi
  echo "staged gen/$top"
done
