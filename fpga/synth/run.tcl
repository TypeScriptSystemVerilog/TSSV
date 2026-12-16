# Synthesizes one FPGATop out of context, and reports what run.sh summarizes.
#
#   vivado -mode batch -source run.tcl -tclargs <top> <part> <results folder>
#
# It runs in the top's build folder: the SV is there and in ../dut.
lassign $argv top part out
set here [file dirname [file normalize [info script]]]
proc result {what} { puts "RESULT: $what" }

# Vivado prints at most 100 of each message by default. Print them all, so the counts are real
set_param messaging.defaultLimit 100000

# One file per module and interface. The top's includes bring in the rest
read_verilog -sv $top.sv
read_xdc -unmanaged -mode out_of_context $here/clocks.tcl
set dirs [list .]
if {[file isdirectory ../dut]} { lappend dirs ../dut }
synth_design -top $top -part $part -mode out_of_context -flatten_hierarchy rebuilt \
  -include_dirs $dirs -verilog_define USE_INCLUDES

report_utilization -file $out/utilization.rpt
report_timing_summary -file $out/timing.rpt
report_cdc -details -file $out/cdc.rpt
write_checkpoint -force $out/synth.dcp

set util [report_utilization -return_string]
foreach row {{CLB LUTs} {CLB Registers} {LUT as Memory} {Block RAM Tile}} {
  # A row of the table, `| <row>* | <used> |`, capturing <used>
  if {[regexp "\\|\\s*$row\\*?\\s*\\|\\s*(\\d+(?:\\.\\d+)?)" $util -> n]} { result "$row: $n" }
}

# Each pattern memory: what it became, as the primitives in its instance, and for block RAM how many hold
# data from the bitstream
foreach cell [get_cells -quiet -hierarchical -filter {NAME =~ h/*pattern*/* && IS_PRIMITIVE}] {
  # The path up to its pattern memory's instance, `h/<component>/pattern` or `.../pattern_<k>`
  if {![regexp {^(h/.*?pattern(?:_\d+)?)/} $cell -> memory]} { continue }
  switch -glob [get_property REF_NAME $cell] {
    RAMB*   { set kind "block RAM" }
    URAM*   { set kind "UltraRAM" }
    RAM*    { set kind "LUT RAM" }
    LUT*    { set kind "LUT" }
    default { continue }
  }
  dict incr kinds $memory,$kind
  if {$kind ne "block RAM"} { continue }
  foreach init [list_property $cell -regexp {INITP?_[0-9A-F]+}] {
    # A value with a hex digit that isn't 0 after its width, `256'h...`
    if {[regexp {'h[0-9a-fA-F]*[1-9a-fA-F]} [get_property $init $cell]]} { dict incr kinds "$memory,block RAM with contents"; break }
  }
}
if {[info exists kinds]} {
  foreach key [lsort [dict keys $kinds]] { lassign [split $key ,] memory kind; result "$memory: [dict get $kinds $key] $kind" }
}

result "first-error flops: [llength [get_cells -hierarchical -filter {NAME =~ h/*err_* && IS_SEQUENTIAL}]]"
foreach clk [get_clocks] {
  set path [get_timing_paths -from $clk -to $clk -max_paths 1]
  if {[llength $path] > 0} { result "$clk: period [get_property PERIOD $clk] ns, slack [get_property SLACK $path] ns" }
}
