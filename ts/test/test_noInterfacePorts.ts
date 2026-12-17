/**
 * Self-checking test for noInterfacePorts, the module side (#265, types-and-blasted-ports spec
 * §7.1, §7.2 and §7.5). A module with setNoInterfacePorts() writes each interface port as one
 * plain port per member of its modport, `<port>_<member>`, and inside, a local instance of the
 * interface named `<port>`, with one assign per member; its own text keeps naming
 * `<port>.<member>`.
 *
 * Test 1: the spec's RegFile writes its Memory port as plain ports, with the local instance and
 *         its assigns, while its own text names regs.<member>; ports() gives the plain ports
 * Test 2: the setting is on for one object, set by the code that builds it; set after
 *         addSubmodule(), ports() or writeSystemVerilogFiles(), it throws
 * Test 3: a member of a type of an interface's package stays one port, of its type
 * Test 4: a parent that leaves a blasted port unbound ties each input member to 0, a typed one to
 *         its type's 0 value, and writes each output member open; binding one throws until #266
 * Test 5: a port contract that names <port>.<member>, declared before the setting, maps to the
 *         plain ports: check-port-contracts passes the kept contract and finds the broken one
 * Test 6: a plain port's name that clashes with a port, a signal or an interface instance throws
 * Test 7: clocks and resets inside an interface: the AMBA classes mark them, a blasted APB port's
 *         PCLK and PRESETn clock and reset registers, and the reset checks see apb.PRESETn
 * Test 8: a null view of a blasted module writes the plain ports, and a tie names <port>.<member>
 * Test 9: Verilator lints each module written here under -Wall as its own top: RegFile, the
 *         typed and APB modules, and the null view
 */
import { Interface, Module, Expr, TSSV_ROOT, type IOSignals, type Signals } from 'tssv/lib/core/TSSV'
import { Enum, PackedStruct } from 'tssv/lib/core/Types'
import { Memory } from 'tssv/lib/interfaces/Memory'
import { APB } from 'tssv/lib/interfaces/AMBA/AMBA3/APB/r2p0_0/APB'
import { emittedFiles } from 'tssv/test/models/emitted'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { spawnSync } from 'child_process'

const OUT = 'sv-examples/test_noInterfacePorts'
const WAIVERS = `${TSSV_ROOT}/doc/rtl-style/sv-style/common_waivers.vlt`
rmSync(OUT, { recursive: true, force: true })
const verilator = spawnSync('verilator', ['--version'], { encoding: 'utf8' }).status === 0

let passed = 0
let failed = 0

function check (label: string, ok: boolean, detail?: string): void {
  if (ok) {
    console.log(`PASS: ${label}`)
    passed++
  } else {
    console.error(`FAIL: ${label}${detail !== undefined ? `\n  ${detail}` : ''}`)
    failed++
  }
}

// The error a function throws, or '' if it throws none
function thrown (f: () => unknown): string {
  try {
    f()
  } catch (e) {
    return (e as Error).message
  }
  return ''
}

function throws (label: string, f: () => unknown, match: RegExp): void {
  const msg = thrown(f)
  check(label, match.test(msg), msg === '' ? 'did not throw' : msg)
}

const clk = (): IOSignals => ({ clk: { direction: 'input', isClock: 'posedge' } })
const clkRst = (): IOSignals => ({ ...clk(), rst_n: { direction: 'input', isReset: 'lowasync' } })

// SV text without comments, with its spaces collapsed and none beside punctuation
function squash (sv: string): string {
  return sv.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, '')
    .replace(/\s+/g, ' ').replace(/ (?=[^\w$])|(?<=[^\w$]) /g, '').trim()
}
const own = (m: Module): string => squash(emittedFiles(m).get(`${m.name}.sv`) ?? '')

// The modules Test 9 lints as their own tops: each is written to its own folder under OUT
const toLint: Module[] = []

const memParams = { DATA_WIDTH: 32, ADDR_WIDTH: 16 } as const

// ---- Test 1: the spec's RegFile --------------------------------------------------------------
// examples/blasting/RegFile.sv: a register file with a Memory port named regs, role inward. Its
// flops have no reset, as in the example, so a reset waiver names them.
class RegFile extends Module {
  static takesName = true
  constructor (blast = true) {
    super({ name: 'RegFile' }, clk())
    this.addInterface('regs', new Memory(memParams, 'inward'))
    this.addSignal('word', { width: 32, isArray: 4n })
    this.addSignal('unused_addr', {})
    this.addBody(`
  assign unused_addr = ^{regs.ADDR[15:4], regs.ADDR[1:0]};
  always_ff @(posedge clk) begin : word_write
    if (regs.WE) begin
      for (int b = 0; b < 4; b++) begin
        if (regs.WSTRB[b]) word[regs.ADDR[3:2]][8*b +: 8] <= regs.DATA_WR[8*b +: 8];
      end
    end
  end
  assign regs.DATA_RD = word[regs.ADDR[3:2]];
  assign regs.READY   = regs.RE || regs.WE;`)
    this.addResetWaiver('word', 'a register file, written before it is read (RST-3)')
    if (blast) this.setNoInterfacePorts()
  }
}
{
  const m = new RegFile()
  check('Test 1: the noInterfacePorts getter is on', m.noInterfacePorts)
  const sv = own(m)
  check('Test 1: RegFile writes its Memory port as one plain port per member of inward, in its order and direction',
    sv.includes(squash('module RegFile(input logic clk,input logic [15:0] regs_ADDR,input logic [31:0] regs_DATA_WR,output logic [31:0] regs_DATA_RD,' +
      'input logic regs_WE,input logic regs_RE,output logic regs_READY,input logic [3:0] regs_WSTRB);')), sv)
  check('Test 1: inside, a local instance of the interface takes the port\'s name', sv.includes('memory_bidi_32_16_intf regs();'), sv)
  check('Test 1: one assign per member, into the instance for an input and out of it for an output',
    sv.includes('assign regs.ADDR=regs_ADDR;assign regs.DATA_WR=regs_DATA_WR;assign regs_DATA_RD=regs.DATA_RD;assign regs.WE=regs_WE;' +
      'assign regs.RE=regs_RE;assign regs_READY=regs.READY;assign regs.WSTRB=regs_WSTRB;'), sv)
  check('Test 1: the module\'s own text still names regs.<member>',
    sv.includes('assign regs.DATA_RD=word[regs.ADDR[3:2]];') && sv.includes('assign regs.READY=regs.RE||regs.WE;'), sv)
  check('Test 1: without the setting, the port is an interface port', own(new RegFile(false)).includes('module RegFile(input logic clk,memory_bidi_32_16_intf.inward regs);'))
  const ports = new RegFile().ports()
  check('Test 1: ports() gives the plain ports after the module\'s own, and no interface port',
    ports.plain.map(p => `${p.direction} ${p.name}[${p.width}]`).join(', ') ===
      'input clk[1], input regs_ADDR[16], input regs_DATA_WR[32], output regs_DATA_RD[32], input regs_WE[1], input regs_RE[1], output regs_READY[1], input regs_WSTRB[4]' &&
      ports.interfaces.length === 0, JSON.stringify(ports))
  check('Test 1: ports() says which interface port the plain ports came from',
    JSON.stringify(ports.blasted) === '[{"port":"regs","members":["ADDR","DATA_WR","DATA_RD","WE","RE","READY","WSTRB"]}]', JSON.stringify(ports.blasted))
  toLint.push(m)
}

// ---- Test 2: when the setting may be turned on -----------------------------------------------
{
  const host = (): Module => {
    const top = new Module({ name: 'RegHost' }, clk())
    top.addInterface('regs', new Memory(memParams))
    return top
  }
  const one = new RegFile(false)
  one.setNoInterfacePorts()
  check('Test 2: the code that builds an object turns the setting on for that object', one.noInterfacePorts && !new RegFile(false).noInterfacePorts)
  throws('Test 2: setNoInterfacePorts() after addSubmodule() throws', () => {
    const r = new RegFile(false)
    host().addSubmodule('u_regs', r, { regs: 'regs' })
    r.setNoInterfacePorts()
  }, /^RegFile: setNoInterfacePorts\(\) after the module's ports were read, by addSubmodule\(\), ports\(\) or writeSystemVerilogFiles\(\)/)
  throws('Test 2: setNoInterfacePorts() after ports() throws', () => {
    const r = new RegFile(false)
    r.ports()
    r.setNoInterfacePorts()
  }, /after the module's ports were read/)
  throws('Test 2: setNoInterfacePorts() after writeSystemVerilogFiles() throws', () => {
    const r = new RegFile(false)
    emittedFiles(r)
    r.setNoInterfacePorts()
  }, /after the module's ports were read/)
}

// ---- Test 3: a typed member ------------------------------------------------------------------
// An interface whose package holds an enum and a struct, and whose word member has the struct type
class TagBus extends Interface {
  static takesName = true
  constructor (role?: 'source' | 'sink') {
    super('TagBus', { name: 'TagBus_t4' }, role)
    const kind = new Enum('kind_e', 2, { IDLE: 0, READ: 1, WRITE: 2 })
    const word = new PackedStruct('word_t', [{ name: 'kind', type: kind }, { name: 'tag', width: 4 }])
    this.types = { kind_e: kind, word_t: word }
    this.signals = { word: { type: word }, kind: { type: kind }, valid: { width: 1 } }
    this.modports = {
      source: { word: 'output', kind: 'output', valid: 'output' },
      sink: { word: 'input', kind: 'input', valid: 'input' }
    }
  }
}
// A blasted sink that registers the word's tag and the kind
class TagSink extends Module {
  static takesName = true
  constructor () {
    super({ name: 'TagSink' }, { ...clkRst(), tag_q: { direction: 'output', width: 4 }, busy: { direction: 'output' } })
    this.addInterface('in', new TagBus('sink'))
    this.addSignal('unused_kind', { width: 2 })
    this.addBody(`
  assign unused_kind = in.word.kind;`)
    this.addRegister({ d: 'in.word.tag', q: 'tag_q', clk: 'clk', reset: 'rst_n', en: 'in.valid' })
    this.addAssign({ in: new Expr('in.valid && in.kind != TagBus_t4::IDLE'), out: 'busy' })
    this.usePackage(new TagBus())
    this.setNoInterfacePorts()
  }
}
{
  const m = new TagSink()
  const sv = own(m)
  check('Test 3: a struct member is one port of its type, and an enum member one of its',
    sv.includes('input TagBus_t4::word_t in_word,input TagBus_t4::kind_e in_kind,input logic in_valid);'), sv)
  check('Test 3: its assigns carry the typed members whole', sv.includes('assign in.word=in_word;assign in.kind=in_kind;assign in.valid=in_valid;'), sv)
  const typed = m.ports().plain.filter(p => p.type !== undefined).map(p => `${p.name}:${p.type ?? ''}`).join(', ')
  check('Test 3: ports() gives each typed plain port its type', typed === 'in_word:TagBus_t4::word_t, in_kind:TagBus_t4::kind_e', typed)
  toLint.push(m)
}

// ---- Test 4: an unbound port in a parent -----------------------------------------------------
// A parent that binds only the children's clocks and resets, with autoBind off
class Unbound extends Module {
  static takesName = true
  constructor () {
    super({ name: 'Unbound' }, { ...clkRst(), tag_q: { direction: 'output', width: 4 }, busy: { direction: 'output' } })
    this.addSubmodule('u_regs', new RegFile(), { clk: 'clk' }, false)
    this.addSubmodule('u_tags', new TagSink(), { clk: 'clk', rst_n: 'rst_n', tag_q: 'tag_q', busy: 'busy' }, false)
  }
}
{
  const files = emittedFiles(new Unbound())
  const sv = squash(files.get('Unbound.sv') ?? '')
  check('Test 4: an unbound port ties each input member to \'0 and leaves each output member open, in its instance',
    sv.includes("RegFile u_regs(.clk(clk),.regs_ADDR('0),.regs_DATA_WR('0),.regs_DATA_RD(),.regs_WE('0),.regs_RE('0),.regs_READY(),.regs_WSTRB('0));"), sv)
  check('Test 4: a typed input member is tied to its type\'s 0 value: \'0 for a struct, the member with value 0 for an enum',
    sv.includes(".in_word('0),.in_kind(TagBus_t4::IDLE),.in_valid('0));"), sv)
  // Verilator -Wall reports each open output as PINCONNECTEMPTY, as it reports an output left out
  // of an instance as PINMISSING, so the parent lints without that warning, outside sv-examples
  if (verilator) {
    const dir = mkdtempSync(join(tmpdir(), 'tssv-noInterfacePorts-'))
    for (const [file, text] of files) writeFileSync(join(dir, file), text)
    const run = spawnSync('verilator', ['--lint-only', '-Wall', '-Wno-PINCONNECTEMPTY', WAIVERS, '--top-module', 'Unbound', '+define+USE_INCLUDES', `+incdir+${dir}`, join(dir, 'Unbound.sv')], { encoding: 'utf8' })
    check('Test 4: the parent\'s ties lint under -Wall, but for PINCONNECTEMPTY on the open outputs', run.status === 0, run.stderr)
    rmSync(dir, { recursive: true, force: true })
  }
  throws('Test 4: binding a blasted port throws until the parent side is built (#266)', () => {
    const top = new Module({ name: 'Bound' }, clk())
    top.addInterface('bus', new Memory(memParams))
    top.addSubmodule('u_regs', new RegFile(), { regs: 'bus' })
    return emittedFiles(top)
  }, /^Bound: u_regs binds regs, an interface port of RegFile, which has noInterfacePorts; binding it member by member is not built yet/)
}

// ---- Test 5: contracts at the boundary -------------------------------------------------------
// A memory whose read data is a flop and whose READY follows RE and WE through logic. The class
// declares its contracts; the code that builds it turns the setting on afterwards.
class RegRead extends Module {
  static takesName = true
  constructor (broken: boolean) {
    super({ name: broken ? 'RegReadLoop' : 'RegRead' }, clkRst())
    this.addInterface('regs', new Memory(memParams, 'inward'))
    this.addSignal('unused_in', {})
    this.addBody(`
  assign unused_in    = ^{regs.ADDR, regs.DATA_WR, regs.WSTRB};
  assign regs.READY   = regs.RE || regs.WE;`)
    this.addRegister({ d: 'regs.DATA_WR', q: 'regs.DATA_RD', clk: 'clk', reset: 'rst_n', en: 'regs.WE' })
    if (broken) {
      this.addNoCombinationalPathContract('regs.RE', 'regs.READY')
    } else {
      this.addNoCombinationalPathContract('regs.DATA_WR[3]', 'regs.DATA_RD[3]')
      this.addNoCombinationalPathContract('regs.WE', 'regs.DATA_RD[0]')
    }
  }
}
{
  const dir = `${OUT}/contracts`
  const kept = new RegRead(false)
  kept.setNoInterfacePorts()
  kept.writeSystemVerilogFiles(dir)
  const manifest = JSON.parse(readFileSync(`${dir}/RegRead.contracts.json`, 'utf8')) as { contracts: Array<{ contract: string, sv: string }> }
  const closed = squash(manifest.contracts[0].sv)
  check('Test 5: a contract keeps naming <port>.<member>', manifest.contracts[0].contract === 'no combinational path from regs.DATA_WR[3] to regs.DATA_RD[3]', manifest.contracts[0].contract)
  check('Test 5: its wrapper closes the loop through the plain ports',
    closed.includes('assign contract_from={regs_DATA_WR[31],') && closed.includes('regs_DATA_RD[3],regs_DATA_WR[2],') && closed.includes('.regs_DATA_WR(contract_from)'), closed)
  check('Test 5: the module\'s SV names its contracts by <port>.<member>',
    readFileSync(`${dir}/RegRead.sv`, 'utf8').includes('// no combinational path from regs.WE to regs.DATA_RD[0]'))
  const broken = new RegRead(true)
  broken.setNoInterfacePorts()
  const brokenDir = mkdtempSync(join(tmpdir(), 'tssv-noInterfacePorts-'))
  broken.writeSystemVerilogFiles(brokenDir)
  if (verilator) {
    const run = spawnSync('node', [`${TSSV_ROOT}/scripts/check-port-contracts.mjs`, dir], { encoding: 'utf8' })
    check('Test 5: check-port-contracts passes the two contracts at the plain ports', run.status === 0 && run.stdout.includes('2 passed, 0 failed'), `${run.stdout}${run.stderr}`)
    const bad = spawnSync('node', [`${TSSV_ROOT}/scripts/check-port-contracts.mjs`, brokenDir], { encoding: 'utf8' })
    check('Test 5: check-port-contracts finds the path from regs_RE to regs_READY, named by <port>.<member>',
      bad.status === 1 && bad.stderr.includes('FAIL: RegReadLoop: no combinational path from regs.RE to regs.READY: broken'), `${bad.stdout}${bad.stderr}`)
  } else {
    console.log('SKIP: Test 5: check-port-contracts (verilator not found)')
  }
  rmSync(brokenDir, { recursive: true, force: true })
  throws('Test 5: a contract on a member the modport doesn\'t list throws, after the setting too', () => {
    const r = new RegRead(false)
    r.setNoInterfacePorts()
    r.addNoCombinationalPathContract('regs.NOPE', 'regs.READY')
  }, /^RegRead: no combinational path from regs\.NOPE to regs\.READY: interface port regs has no signal NOPE$/)
}

// ---- Test 6: name clashes --------------------------------------------------------------------
throws('Test 6: a plain port that clashes with a port of the module throws', () => {
  const r = new Module({ name: 'ClashPort' }, { ...clk(), regs_WE: { direction: 'input' } })
  r.addInterface('regs', new Memory(memParams, 'inward'))
  r.setNoInterfacePorts()
  return r.ports()
}, /^ClashPort: noInterfacePorts writes regs\.WE as port regs_WE, but regs_WE is already a port; rename one of them/)
throws('Test 6: a plain port that clashes with a signal of the module throws when it is written', () => {
  const r = new RegFile()
  r.addSignal('regs_READY', {})
  return emittedFiles(r)
}, /^RegFile: noInterfacePorts writes regs\.READY as port regs_READY, but regs_READY is already a signal/)
throws('Test 6: a plain port that clashes with a local interface instance throws', () => {
  const r = new Module({ name: 'ClashBundle' }, clk())
  r.addInterface('a', new TagBus('sink'))
  r.addInterface('a_word', new Memory(memParams))
  r.setNoInterfacePorts()
  return r.ports()
}, /^ClashBundle: noInterfacePorts writes a\.word as port a_word, but a_word is already an interface instance/)

// ---- Test 7: clocks and resets inside an interface -------------------------------------------
// An APB slave whose flops run on the interface's own PCLK and PRESETn
class ApbRegs extends Module {
  static takesName = true
  constructor (bodyFlop = false) {
    super({ name: bodyFlop ? 'ApbRegsBad' : 'ApbRegs' }, { irq: { direction: 'output' } })
    this.addInterface('apb', new APB({ DATA_WIDTH: 32, ADDR_WIDTH: 16 }, 'inward'))
    this.addSignal('wr', {})
    this.addSignal('unused_in', {})
    this.addBody(`
  assign wr          = apb.PSELx && apb.PENABLE && apb.PWRITE;
  assign unused_in   = ^{apb.PADDR, apb.PCLKEN};
  assign apb.PREADY  = 1'b1;
  assign apb.PSLVERR = 1'b0;`)
    this.addRegister({ d: 'apb.PWDATA', q: 'apb.PRDATA', clk: 'apb.PCLK', reset: 'apb.PRESETn', en: 'wr' })
    this.addRegister({ d: 'wr', q: 'irq', clk: 'apb.PCLK', reset: 'apb.PRESETn' })
    if (bodyFlop) {
      // A flop clocked by apb.PCLK that the reset branch misses: RST-5 must name apb.PRESETn
      this.addSignal('seen', {})
      this.addBody(`
  always_ff @(posedge apb.PCLK or negedge apb.PRESETn) begin : seen_reg
    if (!apb.PRESETn) begin
    end else begin
      seen <= wr;
    end
  end`)
    }
    this.setNoInterfacePorts()
  }
}
{
  const apb = new APB({}, 'inward')
  const marked = Object.entries(apb.signals as Signals).flatMap(([name, sig]) => [sig?.isClock, sig?.isReset].filter(k => k !== undefined).map(k => `${name}:${k ?? ''}`)).join(', ')
  check('Test 7: the AMBA classes mark their clock isClock and their reset isReset, and nothing else', marked === 'PCLK:posedge, PRESETn:lowasync', marked)
  const m = new ApbRegs()
  const sv = own(m)
  check('Test 7: the clock and reset are plain ports, carried into the local instance',
    sv.includes('input logic apb_PCLK,input logic apb_PRESETn,') && sv.includes('assign apb.PCLK=apb_PCLK;assign apb.PRESETn=apb_PRESETn;'), sv)
  check('Test 7: the registers run on apb.PCLK and reset on apb.PRESETn', sv.includes('always_ff@(posedge apb.PCLK or negedge apb.PRESETn)') && sv.includes('if(!apb.PRESETn)'), sv)
  throws('Test 7: the reset checks see apb.PRESETn as a reset: a flop its reset branch misses fails RST-5', () => emittedFiles(new ApbRegs(true)),
    /seen isn't assigned in the reset branch of apb\.PRESETn \(RST-5/)
  toLint.push(m)
}

// ---- Test 8: a null view ---------------------------------------------------------------------
// The module goes to <OUT>/null_views/gen and its null view to null/, with a filelist that lints
// the null view, as test_views.ts lays them out; the stub includes the interface's file from gen/
const NULL_DIR = `${OUT}/null_views/null`
const GEN_DIR = `${OUT}/null_views/gen`
{
  const m = new RegFile()
  m.setNullView({ ties: { 'regs.READY': 1n } })
  m.writeSystemVerilogFiles(GEN_DIR, { nullViewDir: NULL_DIR })
  writeFileSync(`${OUT}/null_views/RegFile.f`, `// Generated by ts/test/test_noInterfacePorts.ts. Lints RegFile's null view:
//   verilator --lint-only -F ${OUT}/null_views/RegFile.f
--top-module RegFile
+define+USE_INCLUDES
+incdir+gen
null/RegFile.sv
`)
  const stub = squash(readFileSync(`${NULL_DIR}/RegFile.sv`, 'utf8'))
  check('Test 8: the null view writes the plain ports', stub.includes(squash('module RegFile(input logic clk,input logic [15:0] regs_ADDR,')), stub)
  check('Test 8: a tie that names regs.READY ties regs_READY, and the other outputs are tied to 0',
    stub.includes("assign regs_DATA_RD='0;assign regs_READY=1'd1;"), stub)
  throws('Test 8: a tie on an input member throws, named by <port>.<member>', () => {
    const r = new RegFile()
    r.setNullView({ ties: { 'regs.WE': 1n } })
    return r.writeSystemVerilogFiles(mkdtempSync(join(tmpdir(), 'tssv-noInterfacePorts-')), { nullViewDir: mkdtempSync(join(tmpdir(), 'tssv-noInterfacePorts-')) })
  }, /^RegFile: null view: regs\.WE is not an output signal of an interface port$/)
}

// ---- Test 9: lint ----------------------------------------------------------------------------
if (verilator) {
  const lint = (label: string, top: string, args: string[]): void => {
    const run = spawnSync('verilator', ['--lint-only', '-Wall', WAIVERS, '--top-module', top, ...args], { encoding: 'utf8' })
    check(label, run.status === 0, run.stderr)
  }
  for (const m of toLint) {
    const dir = `${OUT}/${m.name}`
    m.writeSystemVerilogFiles(dir)
    lint(`Test 9: ${m.name} lints under -Wall as its own top`, m.name, ['+define+USE_INCLUDES', `+incdir+${dir}`, `${dir}/${m.name}.sv`])
  }
  lint('Test 9: RegFile\'s null view lints under -Wall as its own top', 'RegFile', ['+define+USE_INCLUDES', `+incdir+${GEN_DIR}`, `${NULL_DIR}/RegFile.sv`])
} else {
  console.log('SKIP: Test 9: lint (verilator not found)')
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
