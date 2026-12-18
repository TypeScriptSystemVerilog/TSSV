// The SV-guide rules writeSystemVerilogFiles() enforces on each module it emits, whether its SV
// came from a builder or is raw SV: COMB-2, COMB-3, SEQ-1, SEQ-4, SEQ-5, SEQ-6, RST-2, RST-4 and
// RST-5. ModuleBody.ts reads the module's SV. The module's signal table says which signals are
// resets, of which kind, and which are constants; its reset waivers say which flops may go
// without an async reset. RST-5 follows the members of a signal of an interface's type, bit by bit:
// a register passes if resets and waivers of members together take every bit of it.
import { type AlwaysBlock, readModuleBody } from './ModuleBody.js'
import { SVType } from './Types.js'

type ResetKind = 'lowasync' | 'highasync' | 'lowsync' | 'highsync'

/**
 * The comment that marks a module as a testbench: a test harness or a simulation model, not RTL.
 * `markTestbench()` (`tssv/lib/tb/testbench`) puts it on a line of its own in the module's body.
 * SYN-1 and RST-5 skip a module that carries it.
 */
export const TESTBENCH_MARKER = '// tssv: testbench (simulation only; SYN-1 does not apply)'

/** A flop that may go without an async reset (SV guide RST-5), and why. */
export interface ResetWaiver {
  /** the register as the SV writes it, with any member selects: `data_q`, `mem`, `bus.DATA_RD` */
  register: string
  /** why it needs no async reset */
  reason: string
}

/** What emission knows about a module beyond its SV. */
export interface ModuleTable {
  /** the module's name, for error messages */
  name: string
  /**
   * its ports and signals, and each member of its interfaces that is a reset, as
   * `<interface>.<member>`. A constant has `type` `'const logic'`, or a type of an interface's
   * package (an `SVType`) and a bigint `value`. RST-5 follows the members of a typed signal
   */
  signals: Record<string, { direction?: string, type?: string | object, isReset?: ResetKind, value?: unknown }>
  /** its interfaces, ports and instances both */
  interfaces: string[]
  /**
   * the types of its interfaces' typed signals, by `<interface>.<signal>`, so RST-5 follows their
   * members as it follows a typed signal's
   */
  interfaceTypes?: Record<string, object>
  /**
   * each submodule port that is a reset (`isReset`), and what the module binds to it. A reset
   * member of a submodule's interface port written as plain ports (noInterfacePorts) is one too:
   * port `apb_PRESETn`, bound to `bus.PRESETn`
   */
  resetBindings: Array<{ instance: string, port: string, binding: string }>
  /** the flops the module lets go without an async reset (RST-5) */
  resetWaivers: readonly ResetWaiver[]
  /** the module is a testbench ({@link TESTBENCH_MARKER}), so RST-5 doesn't apply */
  testbench: boolean
}

interface Reset {
  name: string
  kind: ResetKind
}

const isAsync = (kind: ResetKind): boolean => kind === 'lowasync' || kind === 'highasync'
const isLow = (kind: ResetKind): boolean => kind === 'lowasync' || kind === 'lowsync'
// register `ref` is `name`, or a member of it: `s.f` and `s.f.g` are under `s`
const under = (ref: string, name: string): boolean => ref === name || ref.startsWith(`${name}.`)

// The typed signal that register `ref` is, or is a member of: `word` for `word.head.kind`, or
// `bus.word` for an interface's signal; undefined if it is in no typed signal
function typedSignal (table: ModuleTable, ref: string): { name: string, type: SVType } | undefined {
  const [first, second] = ref.split('.')
  const own = table.signals[first]?.type
  if (own instanceof SVType) return { name: first, type: own }
  const member = second === undefined ? undefined : table.interfaceTypes?.[`${first}.${second}`]
  if (member instanceof SVType) return { name: `${first}.${second}`, type: member }
  return undefined
}

// The bits that register `ref`, in typed signal `sig`, takes: its lowest bit and its width.
// Undefined for a member select that names no field, which lint reports.
function bitsOf (sig: { name: string, type: SVType }, ref: string): { lsb: number, width: number } | undefined {
  if (ref === sig.name) return { lsb: 0, width: sig.type.width }
  try {
    const { msb, lsb } = sig.type.range(ref.slice(sig.name.length + 1))
    return { lsb, width: msb - lsb + 1 }
  } catch {
    return undefined
  }
}

// Every bit of register `ref`, as a mask: one bit per bit of a typed signal or a member of one, and
// a single bit for any other register, which is covered whole or not at all
function allBits (table: ModuleTable, ref: string): bigint {
  const sig = typedSignal(table, ref)
  const target = sig === undefined ? undefined : bitsOf(sig, ref)
  return (1n << BigInt(target?.width ?? 1)) - 1n
}

// The bits of register `ref` that `name` takes, as a mask like allBits()'s. `name` is a register
// that a reset branch writes or that a waiver names. It takes all of `ref` if `ref` is `name` or a
// member of it. In one typed signal it takes the bits that the two share, by the type: a field's
// own, for a field of `ref`, or, for another member of a union that `ref` is in, the bits where
// the two members overlap.
function coveredBits (table: ModuleTable, ref: string, name: string): bigint {
  const all = allBits(table, ref)
  if (under(ref, name)) return all
  const sig = typedSignal(table, ref)
  if (sig === undefined || typedSignal(table, name)?.name !== sig.name) return 0n
  const target = bitsOf(sig, ref)
  const by = bitsOf(sig, name)
  if (target === undefined || by === undefined) return 0n
  // `name`'s bits, counted from `ref`'s lowest; a negative shift drops the bits below it
  return (((1n << BigInt(by.width)) - 1n) << BigInt(by.lsb - target.lsb)) & all
}

// A signal, a bit, part or member of one, or either inverted: the root signal's name with its
// first member, if it has one, or undefined for any other expression. `!rst_n`, `~(rst_q[1])` and
// `bus.PRESETn` are wiring, not logic (RST-4); they give `rst_n`, `rst_q` and `bus.PRESETn`.
function wiredFrom (expr: string): string | undefined {
  const m = /^[(!~]*([A-Za-z_][\w$]*)(\.[A-Za-z_][\w$]*)?(?:\[[^\]]*\]|\.[A-Za-z_][\w$]*)*\)*$/.exec(expr.replace(/\s/g, ''))
  return m === null ? undefined : `${m[1]}${m[2] ?? ''}`
}

// Whether `expr` is a literal of 0s and 1s, perhaps inverted or in parentheses: a reset assigned
// one is tied off, not generated in logic (RST-4), as one bound to a bigint is
function isLiteral (expr: string): boolean {
  // Any '(', '!' and '~'; then a based literal (1'b1, 4'hF, 'sd3), '0 or '1, or a decimal
  // number; then any ')'. A literal with an x, z or ? digit isn't a tie-off
  return /^[(!~]*(?:\d*'[sS]?[bBoOdDhH][0-9a-fA-F_]+|'[01]|\d+)\)*$/.test(expr.replace(/\s/g, ''))
}

/**
 * Check a module's SV against the SV-guide rules, and throw one error that lists every violation.
 * @param table the module's name, signals, interfaces and submodule reset bindings
 * @param src the module's SV: one module declaration
 */
export function checkModule (table: ModuleTable, src: string): void {
  const module = readModuleBody(table.name, src)
  const findings: string[] = []
  const fail = (block: AlwaysBlock | undefined, msg: string): void => {
    findings.push(block === undefined ? msg : `${block.header}: ${msg}`)
  }
  const resetKind = (name: string | undefined): ResetKind | undefined => name === undefined ? undefined : table.signals[name]?.isReset
  const resets: Reset[] = Object.entries(table.signals)
    .map(([name, s]) => ({ name, kind: s.isReset }))
    .filter((r): r is Reset => r.kind !== undefined)
  const resetWrites = (block: AlwaysBlock, r: Reset): ReturnType<AlwaysBlock['resetWrites']> =>
    block.resetWrites({ name: r.name, activeLow: isLow(r.kind) })
  // What a reset branch mustn't read: a port, a signal that isn't a constant, an interface, or a
  // variable or net declared in raw SV
  const isSignal = (id: string): boolean => {
    const signal = table.signals[id]
    if (signal !== undefined) return signal.type !== 'const logic' && !(signal.type instanceof SVType && typeof signal.value === 'bigint')
    return table.interfaces.includes(id) || module.declared.has(id)
  }

  // The resets each sequential block uses: in its event control, or to select a branch
  const used = new Map<AlwaysBlock, Reset[]>()
  // The reset waivers that name a flop with no async reset
  const waived = new Set<string>()
  for (const block of module.blocks) {
    // COMB-2: a local declared with an initializer is static unless it's automatic
    const decl = block.initialized.find((d) => !d.automatic)
    if (decl !== undefined) {
      fail(block, `${decl.names.join(', ')} is declared with an initializer but isn't automatic, so it's static: the initializer runs once, and the value carries over (COMB-2: declare it automatic, or assign it instead)`)
    }
    // COMB-3: no <= in combinational logic
    const nonblocking = block.writes.find((write) => write.kind === 'nonblocking')
    if (block.kind === 'comb' && nonblocking !== undefined) {
      fail(block, `nonblocking assignment to ${nonblocking.target} (COMB-3: use blocking assignments, =, in combinational logic)`)
    }
    if (block.kind !== 'seq') continue

    // SEQ-1: = only for the block's own locals
    const blocking = block.writes.find((write) => write.kind === 'blocking' && write.names.some((name) => !block.locals.has(name)))
    if (blocking !== undefined) {
      fail(block, `blocking assignment to ${blocking.target} (SEQ-1: use <= for every variable visible outside the block, and = only for its automatic locals)`)
    }

    // SEQ-4: one clock, on one edge. Every term that isn't a reset is a clock.
    const clocks = block.events.filter((e) => resetKind(e.name) === undefined)
    const clock = clocks[0]
    if (clock === undefined || clocks.length > 1) {
      fail(block, `${clocks.length === 0 ? 'no clock' : `${clocks.length} clocks, ${clocks.map((c) => c.text).join(' and ')},`} in its event control (SEQ-4: use one clock per sequential block, and one edge. A reset in the event control must be marked isReset, TSSV guide MOD-3)`)
    } else if (clock.edge !== 'posedge' && clock.edge !== 'negedge') {
      fail(block, `clock ${clock.text} is on ${clock.edge === 'edge' ? 'both edges' : 'a level, not an edge'} (SEQ-4: use one edge, posedge or negedge)`)
    }

    const blockResets = resets.filter((r) => block.events.some((e) => e.name === r.name) || resetWrites(block, r).length > 0)
    used.set(block, blockResets)

    // SEQ-5: an async reset is in the event control, on its active edge; a sync reset isn't
    for (const e of block.events) {
      const kind = resetKind(e.name)
      if (kind === undefined) continue
      const edge = isLow(kind) ? 'negedge' : 'posedge'
      if (!isAsync(kind)) {
        fail(block, `${e.text} is ${kind}, a sync reset, but it's in the event control (SEQ-5: leave a sync reset out of the sensitivity list)`)
      } else if (e.edge !== edge) {
        fail(block, `${e.text} is ${kind}, so its event is ${edge} ${e.text}, not ${e.edge === undefined ? 'a level' : `${e.edge} ${e.text}`} (SEQ-5: make the sensitivity list match the reset kind)`)
      }
    }
    for (const r of blockResets) {
      if (isAsync(r.kind) && !block.events.some((e) => e.name === r.name)) {
        fail(block, `${r.name} is ${r.kind}, but it isn't in the event control, so the reset waits for a clock edge (SEQ-5: add ${isLow(r.kind) ? 'negedge' : 'posedge'} ${r.name} to the sensitivity list)`)
      }
    }

    // SEQ-6: a reset branch assigns constants, not the module's signals
    for (const r of blockResets) {
      for (const write of resetWrites(block, r)) {
        const signal = write.reads.find((id) => !block.locals.has(id) && isSignal(id))
        if (signal !== undefined) {
          fail(block, `${write.target} resets to ${signal}, a signal (SEQ-6: reset values must be constants)`)
        }
      }
    }

    // RST-5: every flop has an async reset, unless a waiver names it. An async reset missing from
    // the event control is SEQ-5's error, so it still counts here.
    if (table.testbench) continue
    const resetBy = (r: Reset): string[] => resetWrites(block, r).flatMap((w) => w.refs)
    const covered = blockResets.filter((r) => isAsync(r.kind)).flatMap(resetBy)
    const flops = new Set(block.writes.flatMap((w) => w.refs).filter((ref) => !block.locals.has(ref.split('.')[0] ?? ref)))
    for (const ref of flops) {
      const all = allBits(table, ref)
      const bitsOfAll = (names: string[]): bigint => names.reduce((bits, name) => bits | coveredBits(table, ref, name), 0n)
      const reset = bitsOfAll(covered)
      if (reset === all) continue
      // The resets and the waivers together cover the register. A waiver is used if it names a bit
      // that no reset covers
      const waivers = table.resetWaivers.map((w) => w.register).filter((name) => (coveredBits(table, ref, name) & ~reset) !== 0n)
      for (const w of waivers) waived.add(w)
      if ((reset | bitsOfAll(waivers)) === all) continue
      const sync = blockResets.find((r) => !isAsync(r.kind) && bitsOfAll(resetBy(r)) === all)
      let why = 'has no reset'
      if (sync !== undefined) why = `is reset only by ${sync.name}, a sync reset (${sync.kind})`
      else if (blockResets.length > 0) why = `isn't assigned in the reset branch of ${blockResets.map((r) => r.name).join(' or ')}`
      fail(block, `${ref} ${why} (RST-5: give every flop an async reset, or waive it with addResetWaiver)`)
    }
  }

  // RST-5: each waiver names a flop with no async reset
  for (const w of table.resetWaivers) {
    if (table.testbench) {
      fail(undefined, `reset waiver for ${w.register}, but the module is a testbench, which RST-5 doesn't check (remove the waiver)`)
    } else if (!waived.has(w.register)) {
      fail(undefined, `reset waiver for ${w.register} names no flop without an async reset (RST-5: remove the waiver)`)
    }
  }

  // RST-2: every sequential block in a module uses the same kind of reset
  const kinds = new Map<ResetKind, { reset: string, block: AlwaysBlock }>()
  for (const [block, blockResets] of used) {
    for (const r of blockResets) if (!kinds.has(r.kind)) kinds.set(r.kind, { reset: r.name, block })
  }
  if (kinds.size > 1) {
    const uses = [...kinds].map(([kind, { reset, block }]) => `${reset}, which is ${kind}, in ${block.header}`)
    fail(undefined, `resets of ${kinds.size} kinds: ${uses.join('; ')} (RST-2: use one reset kind per module)`)
  }

  // RST-4: a reset is an input, a submodule output, a register, or one of those wired through,
  // perhaps inverted, or it is tied to a literal; never a combinational expression. A member of an interface is a signal of
  // its own here, `bus.PRESETn`, so logic that drives another member of `bus` doesn't count; a
  // member of any other signal is part of it, `s.f` of `s`
  const signalOf = (ref: string): string => {
    const dot = ref.indexOf('.')
    if (dot < 0) return ref
    const root = ref.slice(0, dot)
    return table.interfaces.includes(root) ? `${root}.${ref.slice(dot + 1).split('.')[0] ?? ''}` : root
  }
  const targetsOf = (w: { names: string[], refs: string[] }): string[] => [...w.names, ...w.refs.map(signalOf)]
  const combWrites = new Set(module.blocks.filter((b) => b.kind === 'comb' || b.kind === 'latch')
    .flatMap((b) => b.writes.flatMap(targetsOf).filter((name) => !b.locals.has(name.split('.')[0] ?? name))))
  const assigned = new Map<string, string>()
  for (const a of module.assigns) for (const name of targetsOf(a)) assigned.set(name, a.rhs)
  // why `name` is a reset generated in logic, or undefined if it isn't
  const generated = (name: string, seen: Set<string>): string | undefined => {
    if (seen.has(name)) return undefined
    seen.add(name)
    if (combWrites.has(name)) return `${name} is assigned in a combinational block`
    const rhs = assigned.get(name)
    if (rhs === undefined || isLiteral(rhs)) return undefined
    const source = wiredFrom(rhs)
    return source === undefined ? `${name} is assigned ${rhs}` : generated(signalOf(source), seen)
  }
  const isInput = (name: string): boolean => table.signals[name]?.direction === 'input'
  const toCheck = new Set(resets.map((r) => r.name).filter((name) => !isInput(name)))
  // addSubmodule binds a signal; a bigint becomes a constant signal
  for (const b of table.resetBindings) {
    const source = wiredFrom(b.binding)
    if (source !== undefined) toCheck.add(signalOf(source))
    else fail(undefined, `reset ${b.instance}.${b.port} is bound to ${b.binding}, an expression (RST-4: never generate a reset in logic)`)
  }
  for (const name of toCheck) {
    const why = generated(name, new Set())
    if (why !== undefined) {
      fail(undefined, `reset ${name} is generated in logic: ${why} (RST-4: never generate a reset in logic; reset synchronizers live in a dedicated module)`)
    }
  }

  if (findings.length === 1) throw Error(`${table.name}: ${findings[0] ?? ''}`)
  if (findings.length > 1) throw Error(`${table.name}: ${findings.length} SV-guide violations:\n  ${findings.join('\n  ')}`)
}
