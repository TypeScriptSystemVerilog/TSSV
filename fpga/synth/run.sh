#!/usr/bin/env bash
# Synthesizes every FPGA top that prep.sh staged in gen/, each on its own, and fails if Vivado gives an
# error or a critical warning for one. results/summary.txt has each top's message counts, the warnings by
# ID, its memories, its utilization and its slack; results/<top>/ has Vivado's log and reports.
#
# Usage: run.sh
#
# $FPGA_PART picks the part (default: the one on AWS F2). Vivado comes from PATH, or from its usual
# install folders.
set -uo pipefail
cd "$(dirname "$0")" || exit 1
here="$PWD"
part="${FPGA_PART:-xcvu47p-fsvh2892-2-e}"

if ! command -v vivado > /dev/null; then
  settings="$(ls /opt/Xilinx/*/Vivado/settings64.sh /tools/Xilinx/*/Vivado/settings64.sh \
    /tools/Xilinx/Vivado/*/settings64.sh 2> /dev/null | tail -1)"
  [ -n "$settings" ] || { echo "vivado not found" >&2; exit 1; }
  # settings64.sh reads unset variables
  # shellcheck disable=SC1090
  set +u; source "$settings"; set -u
fi

rm -rf results; mkdir -p results
summary="$here/results/summary.txt"
vivado -version | head -1 | tee "$summary"
echo "part $part" | tee -a "$summary"

failed=0
for dir in gen/*/; do
  top="$(basename "$dir")"
  out="$here/results/$top"
  log="$out/vivado.log"
  mkdir -p "$out"
  start=$SECONDS
  # From the build folder, where the paths in a preloaded memory's $readmemh lead
  (cd "$dir/build" && vivado -mode batch -nojournal -log "$log" -source "$here/run.tcl" \
    -tclargs "$top" "$part" "$out" > /dev/null 2>&1)
  status=$?
  errors=$(grep -c '^ERROR' "$log"); critical=$(grep -c '^CRITICAL WARNING' "$log"); warnings=$(grep -c '^WARNING' "$log")
  {
    echo
    echo "== $top: vivado exit $status, $((SECONDS - start)) s"
    echo "messages: $errors errors, $critical critical warnings, $warnings warnings"
    # Each message's severity and ID, such as `WARNING: [Synth 8-7129]`, counted
    grep -ho '^\(ERROR\|CRITICAL WARNING\|WARNING\): \[[A-Za-z_]* [0-9-]*\]' "$log" | sort | uniq -c
    grep -h '^RESULT: ' "$log" | sed 's/^RESULT: //'
  } | tee -a "$summary"
  if [ "$status" -ne 0 ] || [ "$errors" -ne 0 ] || [ "$critical" -ne 0 ]; then failed=1; echo "FAIL: $top" | tee -a "$summary"; else echo "PASS: $top" | tee -a "$summary"; fi
done
[ -n "${top:-}" ] && [ -d "gen/$top" ] || { echo "nothing in gen/; run prep.sh first" >&2; exit 1; }
exit "$failed"
