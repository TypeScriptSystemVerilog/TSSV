#!/usr/bin/env bash
# The layout checks behind types-and-blasted-ports-spec.md §4.2. Needs verible-verilog-syntax and
# verilator on PATH, and Docker with the ORFS image named below. Prints one line per check.
set -u
cd "$(dirname "$0")"
ORFS=openroad/orfs@sha256:1293f4c35c3035974dbd9cc4ef9e78796e78ccc28eb513ab1e351f24573c7490
YOSYS=/OpenROAD-flow-scripts/tools/install/yosys/bin/yosys
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
r () { [ "$1" = 0 ] && echo pass || echo fail; }
vb () { verible-verilog-syntax "$@" > "$OUT/v.log" 2>&1; r $?; }
vl () { verilator --lint-only -Wall "$@" > "$OUT/l.log" 2>&1; r $?; }
ys () { local dir=$1 top=$2 rd=$3; docker run --rm -v "$PWD/$dir":/p:ro -w /p "$ORFS" "$YOSYS" -q -p "$rd; synth -noabc -top $top" > "$OUT/y.log" 2>&1; r $?; }
line () { printf '%-62s %s\n' "$1" "$2"; }

line "Interface inside a package (should fail): Verible" "$(vb interface_in_package.sv)"
line "  Verilator" "$(vl interface_in_package.sv)"
line "One file, package Stream_d8 + Stream_d8_intf: Verible" "$(vb Stream_d8.sv Sink.sv Top.sv)"
line "  Verilator lint -Wall, Top (includes the one file)" "$(vl +define+USE_INCLUDES -I. --top-module Top Top.sv)"
line "  Verilator lint -Wall, Sink (uses only the types)" "$(vl +define+USE_INCLUDES -I. --top-module Sink Sink.sv)"
line "  read_slang" "$(ys . Top 'read_slang -D USE_INCLUDES -I . --top Top Top.sv')"
line "  Yosys's own reader" "$(ys . Top 'read_verilog -sv -DUSE_INCLUDES -I. Top.sv; hierarchy -top Top')"
line "No package: Wires_intf alone, a guard-only file: Verible" "$(vb Wires.sv Nothing.sv UsesWires.sv)"
line "  Verilator lint -Wall, UsesWires (instances Wires_intf)" "$(vl +define+USE_INCLUDES -I. --top-module UsesWires UsesWires.sv)"
line "  read_slang" "$(ys . UsesWires 'read_slang -D USE_INCLUDES -I . --top UsesWires UsesWires.sv')"
line "  Yosys's own reader" "$(ys . UsesWires 'read_verilog -sv -DUSE_INCLUDES -I. UsesWires.sv; hierarchy -top UsesWires')"
cd typedef-in-interface
for t in "T1:T1:typedef used for the interface's own signals" "T2:T2:named from outside as Bus_if::word_t" "T3:T3top:typedef i.word_t through an interface port" "T4:T4:i.word_t in a port list"; do
  IFS=: read -r f top what <<< "$t"
  line "Typedef in an interface, $what" ""
  line "  Verilator" "$(vl -Wno-DECLFILENAME -Wno-MULTITOP --top-module $top Bus_if.sv $f.sv)"
  ( cd .. ; line "  read_slang" "$(ys typedef-in-interface $top "read_slang --top $top Bus_if.sv $f.sv")" )
  ( cd .. ; line "  Yosys's own reader" "$(ys typedef-in-interface $top "read_verilog -sv Bus_if.sv $f.sv; hierarchy -top $top")" )
done
