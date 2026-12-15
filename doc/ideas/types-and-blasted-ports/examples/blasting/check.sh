#!/usr/bin/env bash
# Checks the noInterfacePorts example of types-and-blasted-ports-spec.md §7: Verible, Verilator
# lint (RegFile as its own top, and MemTop), a short simulation, and Yosys's two readers with
# RegFile as the synthesis top, listing its netlist ports. Needs verible-verilog-syntax and
# verilator on PATH, and Docker with the ORFS image named below.
set -u
cd "$(dirname "$0")"
F="memory_bidi_32_16.sv MemMaster.sv RegFile.sv MemTop.sv"
ORFS=openroad/orfs@sha256:1293f4c35c3035974dbd9cc4ef9e78796e78ccc28eb513ab1e351f24573c7490
YOSYS=/OpenROAD-flow-scripts/tools/install/yosys/bin/yosys
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
ok () { [ "$1" = 0 ] && echo pass || echo "fail: $(grep -m1 -i -E '^%|error' "$2" | cut -c1-100)"; }
verible-verilog-syntax $F tb_blasting.sv > "$OUT/v.log" 2>&1; echo "Verible syntax: $(ok $? "$OUT/v.log")"
for top in RegFile MemTop; do
  verilator --lint-only -Wall --top-module $top $F > "$OUT/l.log" 2>&1; echo "Verilator lint -Wall, $top as top: $(ok $? "$OUT/l.log")"
done
verilator --binary --timing -Wall -Mdir "$OUT/obj" --top-module tb_blasting $F tb_blasting.sv > "$OUT/b.log" 2>&1 \
  && "$OUT/obj/Vtb_blasting" | grep -v '^-' | sed 's/^/Simulation: /' || echo "Simulation: build failed"
for rd in "read_slang --top RegFile $F" "read_verilog -sv $F; hierarchy -top RegFile"; do
  docker run --rm -v "$PWD":/p:ro -w /p "$ORFS" "$YOSYS" -q -p "$rd; synth -noabc -top RegFile" > "$OUT/y.log" 2>&1
  echo "Yosys ${rd%% *}, RegFile as synthesis top: $(ok $? "$OUT/y.log")"
done
echo "RegFile's ports in read_slang's netlist:"
docker run --rm -v "$PWD":/p:ro -w /p "$ORFS" bash -c "$YOSYS -q -p 'read_slang --top RegFile $F; synth -noabc -top RegFile; write_verilog -noattr /tmp/n.v' && grep -E '^ *(input|output)' /tmp/n.v" | sed 's/^ */  /'
