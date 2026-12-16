import TSSV from 'tssv/lib/core/TSSV'
import { axi4LitePorts } from 'tssv/lib/modules/AXI4Lite_to_Memory'
import { type FPGATop } from './FPGATop.js'
import { FPGA_BLOCKS, FPGA_ID, FPGA_MAP_VERSION, FPGA_REGISTERS, MEMORY_REGISTERS, STATUS_BITS, WORD_BYTES, type FPGACheck } from './fpgaRegisterMap.js'
import { clockLines, svFormat, svString } from './simText.js'
import { markTestbench } from './testbench.js'

export interface FPGASimTop_Parameters {
  /** The testbench's name: its top module, written to `<name>.sv`. */
  name: string
  fpga: FPGATop
  /** Cycles by which a run must end, in the harness's report domain. */
  maxCycles: number
  /** Reloaded mode only: the load list, relative to the directory the simulation runs in. Default `fpga_load.txt` (DEFAULT_FPGA_LOAD_LIST). */
  loadList?: string
}

/**
 * Where a reloaded FPGASimTop reads its load list. It holds the lists of several testcases, one after
 * the other, each as formatLoadList() writes it.
 */
export const DEFAULT_FPGA_LOAD_LIST = 'fpga_load.txt'

/** The host clock's period. Not a multiple of any harness clock's, or a divisor: the crossings see every alignment. */
const HOST_PERIOD = 6
const BITS = 32

const hex = (n: number): string => `32'h${n.toString(16)}`

/**
 * FPGASimTop — the simulation-only top of an FPGATop (doc/framework/fpga-top.md). It stands in for the
 * board and for the host: it generates the clocks and the board's reset, and does everything else
 * through the AXI4-Lite port, as a host's driver would. It looks inside the FPGATop for one thing that no
 * register shows: that a domain with `releaseAfter` has its reset released after the one it names.
 *
 *   1. It reads the constant registers, and stops if one isn't what the register map says.
 *   2. It waits for STATUS.READY.
 *   3. Reloaded: for each testcase of the load list, it loads the memories, sets their LENGTHs and
 *      START, waits for STATUS.DONE, and reports the result. So one simulation runs a configuration's
 *      testcases back to back, as one image does on a board. Preloaded: the first run has started by
 *      itself, so it only waits and reports.
 *   4. It clears START, sets it again without loading anything, and expects the same result: the
 *      memories keep their contents. While a reloaded run is going, it also writes to every
 *      load window, which must leave the contents alone, and to a LENGTH, which must not reach the run.
 *
 * It prints the PASS and FAIL lines that SimTop does, with the detail lines' values from the
 * first-error records, and ends a failed run with `$fatal`. The accesses vary in how the write
 * channels line up and in how late a response is taken.
 */
export class FPGASimTop extends TSSV.Module {
  /** A testbench top takes a `name`: the build and run scripts refer to it by name. */
  static takesName = true
  constructor (params: FPGASimTop_Parameters) {
    super({ name: params.name })
    const { fpga } = params
    const { harness: h, registerMap: map } = fpga
    const reloaded = map.mode === 'reloaded'
    this.IOs = {}
    const clocks = h.domains.length === 0 ? ['clk'] : h.domains.map(d => `clk_${d.name}`)
    const reportClock = h.reportDomain === undefined ? 'clk' : `clk_${h.reportDomain}`
    const axil = axi4LitePorts(BITS, BITS)
    const bindings: Record<string, string> = {}
    for (const net of ['clk_mmio', 'rst_b_mmio', ...clocks]) {
      this.addSignal(net, { width: 1 })
      bindings[net] = net
    }
    for (const [port, { width }] of Object.entries(axil)) {
      this.addSignal(port, { width })
      bindings[port] = port
    }
    this.addSubmodule('fpga', fpga, bindings, false)

    const top = params.name
    const { ID, VERSION, CONFIG, CTRL, STATUS, CYCLES, LOAD_STRIDE } = FPGA_REGISTERS
    const constants: Array<[string, number, number | bigint]> = [
      ['ID', ID, FPGA_ID],
      ['VERSION', VERSION, FPGA_MAP_VERSION],
      ['CONFIG', CONFIG, BigInt(map.checks.length) | BigInt(map.memories.length) << 12n | (reloaded ? 1n << 31n : 0n)],
      ['LOAD_STRIDE', LOAD_STRIDE, map.loadStride],
      ...Array.from({ length: Math.ceil(map.checks.length / BITS) }, (_, i): [string, number, bigint] => [
        `SIM_ONLY_${i}`, FPGA_BLOCKS.SIM_ONLY + i * WORD_BYTES,
        map.checks.slice(i * BITS, (i + 1) * BITS).reduce((mask, c) => c.simOnly ? mask | 1n << BigInt(c.fail.bit) : mask, 0n)
      ]),
      ...map.memories.flatMap((m, k): Array<[string, number, number]> => [
        [`MEM_${k}_BASE`, m.registers + MEMORY_REGISTERS.BASE, m.window ?? 0],
        [`MEM_${k}_DEPTH`, m.registers + MEMORY_REGISTERS.DEPTH, m.depth],
        [`MEM_${k}_WORD_WIDTH`, m.registers + MEMORY_REGISTERS.WORD_WIDTH, m.wordWidth],
        ...(reloaded ? [] : [[`MEM_${k}_LENGTH`, m.registers + MEMORY_REGISTERS.LENGTH, h.memories[k]?.records ?? 0] as [string, number, number]])
      ])
    ]
    // The checks in each FAIL word
    const failWords = Array.from({ length: Math.ceil(map.checks.length / BITS) }, (_, i) => Math.min(BITS, map.checks.length - i * BITS))
    const reportArgs = reloaded ? ', testcase' : ''
    const named = reloaded ? ', testcase %s' : ''

    this.addBody([
      '',
      `// The host's clock: period ${HOST_PERIOD}`,
      "initial clk_mmio = 1'b0;",
      `always #${HOST_PERIOD / 2} clk_mmio = ~clk_mmio;`,
      ...(h.domains.length === 0 ? [''] : []),
      ...clockLines(h.domains),
      ...h.domains.flatMap(d => d.releaseAfter === undefined
        ? []
        : [
            '',
        `// ${d.name}'s reset is released after ${d.releaseAfter}'s, which sets released_${d.releaseAfter}`,
        `always @(posedge fpga.rst_b_${d.name}) if (!fpga.released_${d.releaseAfter}) $fatal(1, "${top}: rst_b_${d.name} is released before rst_b_${d.releaseAfter}");`
          ]),
      ...hostTasks(),
      '',
      "// The harness's cycles, and the one in which the host started the run, for the timeout",
      'int unsigned now;',
      'int unsigned started;',
      `always @(posedge ${reportClock}) now <= now + 1;`,
      ...(reloaded ? ['string testcase;'] : []),
      'logic [31:0] value;',
      ...map.memories.flatMap((m, k) => reloaded ? [`logic [${m.wordWidth - 1}:0] words_${k} [${m.depth}];`, `int length_${k};`] : []),
      '',
      '// Waits for the end of the run, then reports it from the registers: FAIL lines, with each',
      "// check's first-error record, or one PASS line",
      'task automatic report(input string how);',
      '  logic [31:0] status;',
      '  logic [31:0] cycles;',
      ...failWords.map((width, i) => `  logic [${width - 1}:0] fail_${i};`),
      `  do begin`,
      `    host_read(${hex(STATUS)}, status);`,
      `    if (!status[${STATUS_BITS.DONE}] && now - started > ${params.maxCycles}) begin`,
      `      $display("FAIL timeout: the harness is not done after ${params.maxCycles} cycles");`,
      `      $fatal(1, "${top}${named}%s failed"${reportArgs}, how);`,
      '    end',
      `  end while (!status[${STATUS_BITS.DONE}]);`,
      `  host_read(${hex(CYCLES)}, cycles);`,
      `  if (status[${STATUS_BITS.PASS}] == status[${STATUS_BITS.FAIL}] || status[${STATUS_BITS.RUNNING}]) $fatal(1, "${top}: STATUS is %h after the run", status);`,
      `  if (status[${STATUS_BITS.FAIL}]) begin`,
      ...failWords.flatMap((width, i) => [`    host_read(${hex(FPGA_BLOCKS.FAIL + i * WORD_BYTES)}, value);`, `    fail_${i} = value[${width - 1}:0];`]),
      ...map.checks.flatMap(failLines),
      `    $fatal(1, "${top}${named}%s failed in cycle %0d"${reportArgs}, how, cycles);`,
      '  end',
      `  host_read(${hex(CYCLES)}, value);`,
      `  if (value != cycles) $fatal(1, "${top}: CYCLES moved from %0d to %0d after the run", cycles, value);`,
      `  $display("PASS: ${top}${named}%s in %0d cycles"${reportArgs}, how, cycles);`,
      'endtask',
      '',
      '// Puts the harness back in reset, and checks that the last result is gone',
      'task automatic stop_run();',
      `  host_write(${hex(CTRL)}, 32'd0);`,
      `  host_read(${hex(STATUS)}, value);`,
      `  if (value != 32'd${2 ** STATUS_BITS.READY}) $fatal(1, "${top}: STATUS is %h after START is cleared", value);`,
      'endtask',
      '',
      'task automatic start_run();',
      '  started = now;',
      `  host_write(${hex(CTRL)}, 32'd1);`,
      'endtask',
      ...(reloaded ? disturbTask(map.memories) : []),
      '',
      'initial begin',
      ...Object.entries(axil).filter(([, p]) => p.direction === 'input').map(([port]) => `  ${port} = '0;`),
      "  rst_b_mmio = 1'b0;",
      '  started = 0;',
      '  repeat (4) @(posedge clk_mmio);',
      "  @(negedge clk_mmio) rst_b_mmio = 1'b1;",
      ...constants.flatMap(([name, offset, want]) => [
        `  host_read(${hex(offset)}, value);`,
        `  if (value != 32'h${want.toString(16)}) $fatal(1, "${top}: ${name} is %h, expected ${want.toString(16)}", value);`
      ]),
      `  do host_read(${hex(STATUS)}, value); while (!value[${STATUS_BITS.READY}]);`,
      ...(reloaded
        ? reloadedBody(top, fpga, params.loadList ?? DEFAULT_FPGA_LOAD_LIST)
        : [
            '  report("");',
            '  stop_run();',
            '  start_run();',
            '  report(", restarted");'
          ]),
      '  $finish;',
      'end',
      ''
    ].join('\n'), { indentMode: 'relative' })
    markTestbench(this)
  }
}

/**
 * The host's two accesses. It drives at falling edges and looks at rising ones, so each handshake is
 * one rising edge. `accesses` counts them, and varies how many cycles the address comes before or after
 * the data, and how many the response waits.
 */
function hostTasks (): string[] {
  const channel = (valid: string, ready: string, delay: string, drive: string[]): string[] => [
    '    begin',
    `      repeat (${delay}) @(negedge clk_mmio);`,
    ...drive.map(l => `      ${l}`),
    `      ${valid} = 1'b1;`,
    `      do @(posedge clk_mmio); while (!${ready});`,
    `      @(negedge clk_mmio) ${valid} = 1'b0;`,
    '    end'
  ]
  const response = (valid: string, ready: string, delay: string, take: string[]): string[] => [
    `  repeat (${delay}) @(negedge clk_mmio);`,
    `  ${ready} = 1'b1;`,
    `  do @(posedge clk_mmio); while (!${valid});`,
    ...take.map(l => `  ${l}`),
    `  @(negedge clk_mmio) ${ready} = 1'b0;`
  ]
  return [
    '',
    "// The host's accesses",
    'int unsigned accesses;',
    'initial accesses = 0;',
    'task automatic host_write(input logic [31:0] addr, input logic [31:0] data);',
    '  int unsigned n;',
    '  n = accesses;',
    '  accesses = accesses + 1;',
    '  @(negedge clk_mmio);',
    '  fork',
    ...channel('s_axil_awvalid', 's_axil_awready', 'n % 3', ['s_axil_awaddr = addr;']),
    ...channel('s_axil_wvalid', 's_axil_wready', '(n / 3) % 3', ['s_axil_wdata = data;', "s_axil_wstrb = 4'hf;"]),
    '  join',
    ...response('s_axil_bvalid', 's_axil_bready', '(n / 9) % 4', []),
    "  if (s_axil_bresp != 2'b00) $fatal(1, \"a write to %h got response %b\", addr, s_axil_bresp);",
    'endtask',
    'task automatic host_read(input logic [31:0] addr, output logic [31:0] data);',
    '  int unsigned n;',
    '  n = accesses;',
    '  accesses = accesses + 1;',
    '  @(negedge clk_mmio);',
    '  s_axil_araddr = addr;',
    "  s_axil_arvalid = 1'b1;",
    '  do @(posedge clk_mmio); while (!s_axil_arready);',
    "  @(negedge clk_mmio) s_axil_arvalid = 1'b0;",
    ...response('s_axil_rvalid', 's_axil_rready', 'n % 5', ['data = s_axil_rdata;']),
    "  if (s_axil_rresp != 2'b00) $fatal(1, \"a read of %h got response %b\", addr, s_axil_rresp);",
    'endtask'
  ]
}

/** A check's FAIL line, and its detail line from its first-error record, in the body of `report` */
function failLines (c: FPGACheck): string[] {
  const word = Math.floor((c.fail.offset - FPGA_BLOCKS.FAIL) / WORD_BYTES)
  const values = c.record?.values ?? []
  return [
    `    if (fail_${word}[${c.fail.bit}]) begin`,
    ...values.map((v, i) => `      logic [${v.width - 1}:0] value_${i};`),
    `      $display("FAIL ${svFormat(c.name)}: ${svFormat(c.description)}");`,
    ...values.flatMap((v, i) => Array.from({ length: Math.ceil(v.width / BITS) }, (_, w) => {
      const lo = w * BITS
      const width = Math.min(BITS, v.width - lo)
      const bits = v.width === 1 ? '' : `[${lo + width - 1}:${lo}]`
      return [`      host_read(${hex(v.offset + w * WORD_BYTES)}, value);`, `      value_${i}${bits} = value[${width - 1}:0];`]
    }).flat()),
    ...(c.record === undefined ? [] : [`      $display("  ${svString(c.record.format)}", ${values.map((_, i) => `value_${i}`).join(', ')});`]),
    '    end'
  ]
}

/**
 * Writes that a run in progress must ignore: to each memory's first record, and to a LENGTH. Each memory
 * gets a value of its own: one value for all would change the stimulus and the expected record alike,
 * and no check would see it.
 */
function disturbTask (memories: FPGATop['registerMap']['memories']): string[] {
  const [first] = memories
  return [
    '',
    '// Writes over the first record of every memory while the run is going, each with a value of its',
    '// own. The memories must ignore them: the next run uses their contents as they are. LENGTH takes',
    '// its write, but the run keeps the count it started with, and the host puts LENGTH back after it',
    'task automatic disturb_run();',
    ...(first === undefined ? [] : [`  host_write(${hex(first.registers + MEMORY_REGISTERS.LENGTH)}, 32'd1);`]),
    ...memories.flatMap((m, k) => Array.from({ length: m.words }, (_, w) => `  host_write(${hex((m.window ?? 0) + w * WORD_BYTES)}, ${hex(0x5a5a5a5a + k)});`)),
    'endtask'
  ]
}

/** The host's work in reloaded mode: every testcase of the load list, loaded, run, and run again */
function reloadedBody (top: string, fpga: FPGATop, loadList: string): string[] {
  const map = fpga.registerMap
  const list = svFormat(loadList)
  return [
    '  begin : testcases',
    '    string path;',
    '    string file;',
    '    int fd;',
    '    int ran;',
    '    ran = 0;',
    `    fd = $fopen("${svString(loadList)}", "r");`,
    `    if (fd == 0) $fatal(1, "${top}: can't open ${list}");`,
    '    while ($fscanf(fd, "testcase %s\\n", testcase) == 1) begin',
    ...map.memories.flatMap((m, k) => [
      `      // ${m.memory}: ${m.depth} records of ${m.wordWidth} bits`,
      `      if ($fscanf(fd, "%s %d %s\\n", path, length_${k}, file) != 3 || path != "${m.memory}") begin`,
      `        $fatal(1, "${top}: ${list}, testcase %s: line ${k + 2} isn't for ${m.memory}", testcase);`,
      '      end',
      `      if (length_${k} < 0 || length_${k} > ${m.depth}) $fatal(1, "${top}: ${list} has %0d records for ${m.memory}, which holds ${m.depth}", length_${k});`,
      `      if (length_${k} > 0) $readmem${fpga.harness.memories[k]?.layout.radix ?? 'h'}(file, words_${k});`,
      `      for (int i = 0; i < length_${k}; i++) begin`,
      ...Array.from({ length: m.words }, (_, w) => {
        const width = Math.min(BITS, m.wordWidth - w * BITS)
        const bits = `words_${k}[i][${w * BITS + width - 1}:${w * BITS}]`
        return `        host_write(${hex((m.window ?? 0) + w * WORD_BYTES)} + 32'(i) * 32'd${map.loadStride}, ${width === BITS ? bits : `32'(${bits})`});`
      }),
      '      end',
      `      host_write(${hex(m.registers + MEMORY_REGISTERS.LENGTH)}, 32'(length_${k}));`
    ]),
    '      start_run();',
    '      disturb_run();',
    '      report("");',
    '      stop_run();',
    ...map.memories.slice(0, 1).map(m => `      host_write(${hex(m.registers + MEMORY_REGISTERS.LENGTH)}, 32'(length_0));`),
    '      start_run();',
    '      report(", restarted");',
    '      stop_run();',
    '      ran = ran + 1;',
    '    end',
    '    $fclose(fd);',
    `    if (ran == 0) $fatal(1, "${top}: ${list} has no testcase");`,
    '  end'
  ]
}

export default FPGASimTop
