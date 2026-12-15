#!/usr/bin/env bash
# Spike #255: runs Yosys, with its own reader and with read_slang, on what test_spike255 wrote, and
# prints each synthesized top's netlist ports. Run node out/test/test_spike255.js first. Needs
# Docker and the OpenROAD flow scripts image below.
set -u
cd "$(dirname "$0")/../../.."
ORFS=openroad/orfs@sha256:1293f4c35c3035974dbd9cc4ef9e78796e78ccc28eb513ab1e351f24573c7490
YOSYS=/OpenROAD-flow-scripts/tools/install/yosys/bin/yosys
OUT=sv-examples/test_spike255
for ex in types:PacketTop types:PacketParse nesting:NestTop constants:ConstsUse constants_module:ModConsts_false_32_16_sram_1rw blasting:MemTop blasting:RegFile blasting_typed:ParseTile; do
  dir=${ex%%:*}; top=${ex#*:}
  for rd in slang own; do
    if [ $rd = slang ]; then r="read_slang -D USE_INCLUDES -I . --top $top $top.sv"; else r="read_verilog -sv -DUSE_INCLUDES -I. $top.sv; hierarchy -top $top"; fi
    log=$(docker run --rm -v "$PWD/$OUT/$dir":/p:ro -w /p "$ORFS" bash -c "$YOSYS -q -p '$r; synth -top $top; write_verilog -noattr /tmp/n.v' 2>&1 && grep -E '^ *(input|output)' /tmp/n.v | tr -s ' ' | sed 's/^ *//' | tr '\n' ' '")
    status=$?
    if [ $status = 0 ]; then echo "$dir $top $rd: pass | ports: $log"; else echo "$dir $top $rd: FAIL | $(echo "$log" | grep -m1 -i error | cut -c1-150)"; fi
  done
done
