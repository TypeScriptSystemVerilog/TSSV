#!/usr/bin/env bash
# Parameters as localparams, for types-and-blasted-ports-spec.md §4.3 and §6: an interface's in its
# package, each kind of value, named from a module's own text; and a module's own, with and without
# the waiver. Needs verible-verilog-syntax and verilator on PATH, and Docker with the ORFS image
# named below. Prints one line per check.
set -u
cd "$(dirname "$0")"
ORFS=openroad/orfs@sha256:1293f4c35c3035974dbd9cc4ef9e78796e78ccc28eb513ab1e351f24573c7490
YOSYS=/OpenROAD-flow-scripts/tools/install/yosys/bin/yosys
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
ok () { [ "$1" = 0 ] && echo pass || echo "fail: $(grep -m1 -i -E '^%|error' "$2" | cut -c1-90)"; }
line () { printf '%-58s %s\n' "$1" "$2"; }
ys () { local top=$1 rd=$2; docker run --rm -v "$PWD":/p:ro -w /p "$ORFS" "$YOSYS" -q -p "$rd; synth -noabc -top $top" > "$OUT/y.log" 2>&1; ok $? "$OUT/y.log"; }
check () {   # name, top, files in compile order
  local name=$1 top=$2; shift 2
  verible-verilog-syntax "$@" > "$OUT/v.log" 2>&1; line "$name: Verible" "$(ok $? "$OUT/v.log")"
  verilator --lint-only -Wall --top-module "$top" "$@" > "$OUT/l.log" 2>&1; line "  Verilator lint -Wall" "$(ok $? "$OUT/l.log")"
  line "  Yosys read_slang" "$(ys "$top" "read_slang --top $top $*")"
  line "  Yosys's own reader" "$(ys "$top" "read_verilog -sv $*; hierarchy -top $top")"
}
check "A number, a boolean, a 64-bit value, an enum" ConstsUse Consts_d8.sv ConstsUse.sv
check "A string, in a generate if" ConstsStrUse ConstsStr.sv ConstsStrUse.sv
check "An array of numbers, indexed" ConstsArrUse ConstsArr.sv ConstsArrUse.sv
verilator --lint-only -Wall +define+USE_INCLUDES -I. --top-module ConstsUse ConstsUse.sv > "$OUT/l.log" 2>&1
line "With USE_INCLUDES, naming only ConstsUse.sv: Verilator" "$(ok $? "$OUT/l.log")"
check "A module's own localparams, in the waiver" ModConsts ModConsts.sv
sed '/UNUSEDPARAM/d' ModConsts.sv > "$OUT/ModConsts.sv"
verilator --lint-only -Wall --top-module ModConsts "$OUT/ModConsts.sv" > "$OUT/l.log" 2>&1
line "  without the waiver: Verilator lint -Wall" "$(ok $? "$OUT/l.log")"
