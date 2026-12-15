#!/usr/bin/env bash
# Type nesting, for types-and-blasted-ports-spec.md §4.4, §4.5 and §5.1: inside one package, and
# across packages in three spellings, with a file list and with USE_INCLUDES naming only the top
# file; and a cycle between two packages. Verilator runs with -Wall but not UNUSEDSIGNAL, because
# the modules read only some fields. Needs verible-verilog-syntax and verilator on PATH, and Docker
# with the ORFS image named below. Prints one line per check.
set -u
cd "$(dirname "$0")"
ORFS=openroad/orfs@sha256:1293f4c35c3035974dbd9cc4ef9e78796e78ccc28eb513ab1e351f24573c7490
YOSYS=/OpenROAD-flow-scripts/tools/install/yosys/bin/yosys
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
ok () { [ "$1" = 0 ] && echo pass || echo "fail: $(grep -m1 -i -E '^%|error' "$2" | cut -c1-90)"; }
line () { printf '%-58s %s\n' "$1" "$2"; }
vb () { verible-verilog-syntax "$@" > "$OUT/v.log" 2>&1; ok $? "$OUT/v.log"; }
vl () { verilator --lint-only -Wall -Wno-UNUSEDSIGNAL "$@" > "$OUT/l.log" 2>&1; ok $? "$OUT/l.log"; }
ys () { local top=$1 rd=$2; docker run --rm -v "$PWD":/p:ro -w /p "$ORFS" "$YOSYS" -q -p "$rd; synth -noabc -top $top" > "$OUT/y.log" 2>&1; ok $? "$OUT/y.log"; }
check () {   # name, top, files in compile order
  local name=$1 top=$2; shift 2
  line "$name: Verible" "$(vb "$@")"
  line "  Verilator lint -Wall" "$(vl -Wno-DECLFILENAME --top-module "$top" "$@")"
  line "  Yosys read_slang" "$(ys "$top" "read_slang --top $top $*")"
  line "  Yosys's own reader" "$(ys "$top" "read_verilog -sv $*; hierarchy -top $top")"
}
check "Inside one package" InnerUse Inner_d16.sv InnerUse.sv
check "Across packages, named in full (what TSSV writes)" NestTop Inner_d16.sv Outer_d16.sv NestTop.sv
check "Across packages, aliased by a typedef" NestTop Inner_d16.sv alias/Outer_d16.sv NestTop.sv
check "Across packages, import inside the package" NestTop Inner_d16.sv import/Outer_d16.sv NestTop.sv
line "With USE_INCLUDES, naming only NestTop.sv: Verilator" "$(vl +define+USE_INCLUDES -I. --top-module NestTop NestTop.sv)"
line "  Yosys read_slang" "$(ys NestTop 'read_slang -D USE_INCLUDES -I . --top NestTop NestTop.sv')"
line "A cycle between two packages: Verilator" "$(vl -Wno-DECLFILENAME --top-module CycTop cycle/CycA.sv cycle/CycB.sv cycle/CycTop.sv)"
line "  Yosys read_slang" "$(ys CycTop 'read_slang --top CycTop cycle/CycA.sv cycle/CycB.sv cycle/CycTop.sv')"
