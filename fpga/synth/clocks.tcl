# The clocks of an FPGATop, for synthesis on its own: 250 MHz for the host, which is what AWS F2's Shell
# gives, and 125 MHz for each of the harness's. No two are related, so each is a group of its own: that is
# what FPGATop's crossings are built for (doc/framework/fpga-top.md, "On a board").
set groups {}
foreach port [get_ports clk*] {
  create_clock -name $port -period [expr {$port eq "clk_mmio" ? 4.0 : 8.0}] $port
  lappend groups -group [get_clocks $port]
}
set_clock_groups -asynchronous {*}$groups
