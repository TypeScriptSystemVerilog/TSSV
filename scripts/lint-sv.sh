#!/usr/bin/env bash
# Run verilator --lint-only on the SV under sv-examples/.
#
# Module.writeSystemVerilogFiles() writes one guarded file per module and interface, and each
# file includes the files it needs inside `ifdef USE_INCLUDES. SV a test script writes by hand to
# instantiate a design (a lint wrapper, a testbench) includes the design the same way
# (ts/test/models/guardSV.ts). So every lint defines USE_INCLUDES and puts the unit's directory on
# the include path, and each .sv that no other file in its directory includes is a top, linted on
# its own: its lint reaches everything it includes. An included file is never linted alone, since
# one with interface ports can't be a top.
#
# A generated testbench's build folder, <dir>/preloaded/<configuration>/<testcase>/ or
# <dir>/reloaded/<configuration>/, finds its DUT in <dir>/dut/<configuration>/ when its runner gave
# the testbench generator a buildDut (dutDirOf() in doc/rtl-style/tools/verilator.mjs). Its
# includes are resolved there too, and its lint puts that folder on the include path.
#
# A Verilator filelist, <top>.f, ties generated SV to a testbench outside sv-examples/
# (ts/test/models/lintFilelist.ts). Each filelist is linted with -F, and the .sv files it names
# aren't tops.
#
# sv-examples/rtl_style_ts/ is left out. `npm run check:rtl-style` writes it, not the test
# scripts, from the TSSV guide's examples, and lints each one against what the example expects:
# a "Don't" example is meant to fail.
#
# Every lint passes the common waivers file, doc/rtl-style/sv-style/common_waivers.vlt (SV guide,
# section 8).
#
# A unit that reaches a module with views is linted once more for each set of macros in the
# <name>.views.json beside it (scripts/view-sets.mjs, doc/framework/concepts.md §9), and its label
# names the set.
#
# Prints Verilator's output for each failure. Exits 0 if all pass, 1 if any fail.

cd "$(dirname "$0")/.." || exit 1

COMMON_WAIVERS=doc/rtl-style/sv-style/common_waivers.vlt

if ! command -v verilator &>/dev/null; then
  echo "ERROR: verilator not found on PATH"
  exit 1
fi

passed=0
failures=()
declare -A grouped
# Each lint unit's label, in order, and its lint arguments, one per line, for the runs with views
units=()
declare -A unit_args

# dut_dir <dir>: the DUT folder of build folder <dir>, if it has one that exists
dut_dir() {
  if [[ $1 =~ ^(.*)/(preloaded|reloaded)/([^/]+)(/.*)?$ ]]; then
    local d="${BASH_REMATCH[1]}/dut/${BASH_REMATCH[3]}"
    [ -d "$d" ] && echo "$d"
  fi
  return 0
}

# lint <label> <verilator args...>
lint() {
  local label=$1 out
  shift
  if out=$(verilator --lint-only "$COMMON_WAIVERS" "$@" 2>&1); then
    echo "PASS: $label"
    ((passed++))
  else
    echo "FAIL: $label"
    sed 's/^/    /' <<<"$out"
    failures+=("$label")
  fi
}

while IFS= read -r -d '' filelist; do
  dir=$(dirname "$filelist")
  # The .sv files it names, relative to its own directory as -F reads them
  while IFS= read -r line; do
    [[ $line == *.sv ]] && grouped[$(realpath -m --relative-to=. "$dir/$line")]=1
  done < <(grep -v -e '^[[:space:]]*//' -e '^[[:space:]]*-' "$filelist")
  units+=("$filelist")
  unit_args[$filelist]=$(printf '%s\n' +define+USE_INCLUDES "+incdir+$dir" -F "$filelist")
  lint "$filelist" +define+USE_INCLUDES "+incdir+$dir" -F "$filelist"
done < <(find sv-examples -path sv-examples/rtl_style_ts -prune -o -name "*.f" -print0 | sort -z)

svfiles=()
while IFS= read -r -d '' file; do svfiles+=("$file"); done \
  < <(find sv-examples -path sv-examples/rtl_style_ts -prune -o -name "*.sv" -print0 | sort -z)

# The files another file includes, each from the including file's directory, or from its DUT
# folder if it isn't there
declare -A included
for file in "${svfiles[@]}"; do
  dir=$(dirname "$file")
  dut=$(dut_dir "$dir")
  # sed prints <file> from each include line, `include "<file>"
  while IFS= read -r inc; do
    path="$dir/$inc"
    [[ ! -e $path && -n $dut && -e "$dut/$inc" ]] && path="$dut/$inc"
    included[$(realpath -m --relative-to=. "$path")]=1
  done < <(sed -n 's/^[[:space:]]*`include[[:space:]]*"\([^"]*\)".*/\1/p' "$file")
done

for file in "${svfiles[@]}"; do
  [[ -n ${grouped[$file]} || -n ${included[$file]} ]] && continue
  dut=$(dut_dir "$(dirname "$file")")
  units+=("$file")
  unit_args[$file]=$(printf '%s\n' +define+USE_INCLUDES "+incdir+$(dirname "$file")" ${dut:+"+incdir+$dut"} "$file")
  lint "$file" +define+USE_INCLUDES "+incdir+$(dirname "$file")" ${dut:+"+incdir+$dut"} "$file"
done

# Each unit again, with each set of views it reaches
if [ ${#units[@]} -gt 0 ]; then
  while IFS=$'\t' read -r unit label defines; do
    mapfile -t args <<<"${unit_args[$unit]}"
    read -ra define_args <<<"$defines"
    lint "$unit ($label)" "${args[@]}" "${define_args[@]}"
  done < <(node scripts/view-sets.mjs "${units[@]}")
fi

echo ""
echo "$passed passed, ${#failures[@]} failed"

if [ ${#failures[@]} -gt 0 ]; then
  echo ""
  echo "Failing files:"
  printf '  %s\n' "${failures[@]}"
  exit 1
fi
