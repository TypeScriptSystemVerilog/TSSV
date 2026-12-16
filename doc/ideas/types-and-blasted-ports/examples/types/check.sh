#!/usr/bin/env bash
# Checks the packet bus example of types-and-blasted-ports-spec.md §5.3: Verible, Verilator lint, a
# short simulation, and Yosys's two readers. Needs verible-verilog-syntax and verilator on PATH,
# and Docker with the ORFS image named below.
set -u
cd "$(dirname "$0")"
F="PacketBus_d8.sv PacketParse.sv PacketGen.sv PacketTop.sv"
ORFS=openroad/orfs@sha256:1293f4c35c3035974dbd9cc4ef9e78796e78ccc28eb513ab1e351f24573c7490
YOSYS=/OpenROAD-flow-scripts/tools/install/yosys/bin/yosys
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
ok () { [ "$1" = 0 ] && echo pass || echo "fail: $(grep -m1 -i -E '^%|error' "$2" | cut -c1-100)"; }
verible-verilog-syntax $F tb_types.sv > "$OUT/v.log" 2>&1; echo "Verible syntax: $(ok $? "$OUT/v.log")"
for top in PacketTop PacketParse; do
  verilator --lint-only -Wall --top-module $top $F > "$OUT/l.log" 2>&1; echo "Verilator lint -Wall, $top as top: $(ok $? "$OUT/l.log")"
done
verilator --binary --timing -Wall -Mdir "$OUT/obj" --top-module tb_types $F tb_types.sv > "$OUT/b.log" 2>&1 \
  && "$OUT/obj/Vtb_types" | grep -v '^-' | sed 's/^/Simulation: /' || echo "Simulation: build failed"
for rd in "read_slang --top PacketTop $F" "read_verilog -sv $F; hierarchy -top PacketTop"; do
  docker run --rm -v "$PWD":/p:ro -w /p "$ORFS" "$YOSYS" -q -p "$rd; synth -noabc -top PacketTop" > "$OUT/y.log" 2>&1
  echo "Yosys ${rd%% *}: $(ok $? "$OUT/y.log")"
done
