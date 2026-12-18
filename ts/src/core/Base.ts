/** @module Base */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'fs'
import { basename, join } from 'path'
import { type SVModuleHeader, parseSVModules, selectSVModule } from './SVModuleHeader.js'
import { expandSVFileList, guardSVImport, importGuard } from './SVFileList.js'
import { type ModuleTable, type ResetWaiver, TESTBENCH_MARKER, checkModule } from './ModuleCheck.js'
import { type ContractManifest, type ModulePorts, type PortContract, type PortSignal, contractText, resolveContract, wrapperSV } from './PortContract.js'
import { runVerible } from '../tools/formatters/verible.js'
import { SV_KEYWORDS, SVType, Enum, typeClosure, ownerName, type TypeScope } from './Types.js'
import { type Origin, generatedHeader, originOf } from './Origin.js'
import { type ViewCondition, type ViewGroup, type ViewOptions, type ViewSet, type ViewsManifest, UNCHECKED_MARKER, ViewScope, checkViewName, conditionLinted, defineBuild, defineView, describeCondition, describeSet, effectiveKey, isSelected, viewSets, wrapInConditions } from './View.js'

export { type ViewCondition, type ViewOptions } from './View.js'

export type { ResetWaiver } from './ModuleCheck.js'

/**
 * IntRange type allows specifify a type that allows a range of integer values
 * Used in Parameter types on TSSV modules where the parameters have range restrictions
 */
export type IntRange<
    START extends number,
END extends number,
ARR extends unknown[] = [],
ACC extends number = never> = ARR['length'] extends END
  ? ACC | START | END
  : IntRange<START, END, [...ARR, 1], ARR[START] extends undefined ? ACC : ACC | ARR['length']>

/**
 * A bit pattern of a fixed width: a parameter whose localparam is `logic [width-1:0]`, or
 * `logic signed [width-1:0]` (types-and-blasted-ports spec §4.3). For a value wider than a
 * `longint`, the type of every other whole number and bigint, or one whose width is part of what it
 * means, such as an LFSR's seed. A class's parameters interface declares such a parameter as `Bits`,
 * so the caller makes one: `new Bits(16, 0xace1n)`, or `Bits.from(0xace1n)` for the narrowest.
 * A derived module name holds its value, as it would a bigint's.
 */
export class Bits {
  /** the width in bits, 1 or more */
  readonly width: number
  /** the value: 0 to 2^width − 1, or −2^(width−1) to 2^(width−1) − 1 if {@link Bits.signed} */
  readonly value: bigint
  /** whether the localparam is `logic signed [width-1:0]` */
  readonly signed: boolean

  /**
   * @param width the width in bits, a whole number from 1 up
   * @param value the value, which fits in `width` bits, as two's complement if `opts.signed`
   * @param opts.signed write it as `logic signed [width-1:0]`; default false
   * @throws `Bits: ...` for a width that isn't a whole number from 1 up, or a value that isn't
   * whole or doesn't fit
   */
  constructor (width: number | bigint, value: number | bigint, opts?: { signed?: boolean }) {
    const w = Number(width)
    if (!Number.isInteger(w) || w < 1) throw Error(`Bits: the width must be a whole number from 1 up, got ${String(width)}`)
    if (typeof value === 'number' && !Number.isInteger(value)) throw Error(`Bits: the value must be a whole number, got ${value}`)
    const v = BigInt(value)
    const signed = opts?.signed === true
    const lo = signed ? -(1n << BigInt(w - 1)) : 0n
    const hi = signed ? (1n << BigInt(w - 1)) - 1n : (1n << BigInt(w)) - 1n
    if (v < lo || v > hi) {
      throw Error(`Bits: ${v} doesn't fit in ${w} ${signed ? 'signed ' : ''}bit${w === 1 ? '' : 's'}, which hold ${lo} to ${hi}`)
    }
    this.width = w
    this.value = v
    this.signed = signed
  }

  /**
   * The narrowest `Bits` that holds `value`: its bit length, plus a sign bit if `opts.signed`, and
   * at least 1. `Bits.from(0xace1n)` is 16 bits wide, and `Bits.from(-5n, { signed: true })` 4.
   * @throws `Bits: ...` for a value that isn't whole, or a negative one without `opts.signed`
   */
  static from (value: number | bigint, opts?: { signed?: boolean }): Bits {
    if (typeof value === 'number' && !Number.isInteger(value)) throw Error(`Bits: the value must be a whole number, got ${value}`)
    const v = BigInt(value)
    const signed = opts?.signed === true
    if (v < 0n && !signed) throw Error(`Bits: ${v} is negative, so it needs { signed: true }`)
    const magnitude = v < 0n ? -v - 1n : v
    const bits = magnitude === 0n ? 0 : magnitude.toString(2).length
    return new Bits(Math.max(1, bits + (signed ? 1 : 0)), v, opts)
  }

  /**
   * The value as an SV literal of its width: hex for an unsigned one, `16'hace1`, and for a signed
   * one `16'sh7`, or `-16'sd5` if it is negative. The most negative signed value is written in hex,
   * `16'sh8000`, since its magnitude doesn't fit the width.
   */
  literal (): string {
    const w = this.width
    if (!this.signed) return `${w}'h${this.value.toString(16)}`
    if (this.value >= 0n) return `${w}'sh${this.value.toString(16)}`
    if (this.value === -(1n << BigInt(w - 1))) return `${w}'sh${(1n << BigInt(w - 1)).toString(16)}`
    return `-${w}'sd${-this.value}`
  }
}

/** A value a module parameter can take: an entry of {@link TSSVParameters} */
export type ParameterValue =
  string | boolean | bigint | IntRange<number, number> | bigint[] | string[] |
  Array<IntRange<number, number>> | Bits |
  object

/**
 * A module's or interface's parameters, the first argument of its class's constructor. Each class
 * extends it with its own keys. A class whose parameters extend it takes no `name`: its module
 * name, or its interface's name, is derived from its parameters (`doc/framework/concepts.md` §2).
 * A class that takes a `name` extends {@link NamedParameters} instead.
 */
export interface TSSVParameters {
  /**
   * not taken: the name is derived from the parameters. Passing one fails to compile. If the type
   * is bypassed, the constructor throws if the class passes the name on to `super()`, as TSSV's
   * modules do. TSSV's own interface classes don't pass it on, so for them it has no effect. A
   * class opts in to `name` with `static takesName = true` and parameters that extend
   * {@link NamedParameters}
   */
  name?: never
  [name: string]: ParameterValue | undefined
}

/**
 * The parameters of a class that takes a `name`: one that sets `static takesName = true`
 * ({@link Module.takesName}, {@link Interface.takesName}). A class opts in when something outside
 * TSSV refers to it by name, or when the class builds a short name itself because the derived one
 * is unwieldy. Either way the name must differ for each set of parameter values that the class's
 * instances in one design take (`doc/framework/concepts.md` §2).
 */
export interface NamedParameters {
  /**
   * the SystemVerilog module name, or the SV interface's name, as given. Without it, the name is
   * derived from the class name and the other parameters' values (`doc/framework/concepts.md` §2);
   * a module's constructor then sets it
   */
  name?: string | undefined
  [name: string]: ParameterValue | undefined
}

// The error for a `name` given to a class that hasn't opted in to one
function nameRefused (cls: { name: string }, kind: string, name: unknown): Error {
  return Error(`${cls.name}: got name ${typeof name === 'string' ? JSON.stringify(name) : String(name)}, but the class takes no name: its ${kind} name is ` +
    'derived from its parameters. A class opts in to name with static takesName = true (doc/framework/concepts.md §2)')
}

/**
 * SystemVerilog attributes for a signal or port declaration, keyed by attribute name.
 * A string value is emitted quoted, a number or bigint bare, and `true` as the name alone.
 *
 * @example
 * ```typescript
 * this.addSignal('mem', { width: 8, isArray: 4n, attributes: { ram_style: 'distributed' } })
 * // (* ram_style = "distributed" *) logic [7:0] mem[0:3];
 * ```
 */
export type SVAttributes = Record<string, string | number | bigint | true>

/**
 * signal parameters, shared by {@link Signal} and {@link IOSignal}
 */
export interface baseSignal {
  /**
   * the declaration's SystemVerilog type; default `'logic'`. `'const logic'` is a constant's, set
   * by {@link Module.addConstSignal}. A type of an interface's package, such as
   * `{ type: bus.types.word_t }`, is declared by its full name, `PacketBus_d8::word_t`, and the
   * module's file includes the package's file (types-and-blasted-ports spec §5.1). A module's own
   * type ({@link Module.addType}), which only its signals take, is declared by its bare name. A
   * type sets the width: a typed signal takes no `width` or `isSigned`
   */
  type?: 'wire' | 'reg' | 'const logic' | 'logic' | SVType
  /** the width in bits; default 1. A width over 1 is declared `[width-1:0]`. A typed signal's is its type's */
  width?: number
  /**
   * marks a clock and its active edge. {@link Module.addRegister} and
   * {@link Module.addSequentialAlways} need it on their `clk`
   */
  isClock?: 'posedge' | 'negedge'
  /**
   * marks a reset: its active level, and whether it is asynchronous (in the `always_ff` event
   * control) or synchronous. The builders that take a `reset` read its polarity from here
   */
  isReset?: 'lowasync' | 'highasync' | 'lowsync' | 'highsync'
  /** declares the signal `signed` */
  isSigned?: boolean
  /** makes an internal signal an unpacked array of this many entries, `name [0:N-1]`. Ports can't be arrays */
  isArray?: bigint
  /** a description of the signal for readers and tools; the core doesn't emit it */
  description?: string
  /**
   * attributes emitted in front of the declaration, as `(* name = value *)`. Not supported on
   * interface signals.
   */
  attributes?: SVAttributes
}

/**
 * Formats a declaration's attributes as `(* a = "x", b = 1, c *) `, or '' if it has none.
 * @param declName the declared signal or port, for error messages
 * @param attributes the declaration's attributes
 * @returns the attribute instance, with a trailing space
 */
function attributePrefix (declName: string, attributes: SVAttributes | undefined): string {
  if (attributes === undefined) return ''
  const specs: string[] = []
  for (const [name, value] of Object.entries(attributes)) {
    if (!/^[A-Za-z_][A-Za-z0-9_$]*$/.test(name)) {
      throw Error(`${declName}: attribute name '${name}' is not a legal SystemVerilog identifier`)
    }
    if (value === true) {
      specs.push(name)
    } else if (typeof value === 'string') {
      if (/["\\\r\n]/.test(value)) {
        throw Error(`${declName}: attribute ${name} value ${JSON.stringify(value)} contains a quote, backslash or newline`)
      }
      specs.push(`${name} = "${value}"`)
    } else if (typeof value === 'bigint' || (typeof value === 'number' && Number.isSafeInteger(value))) {
      specs.push(`${name} = ${value.toString()}`)
    } else {
      throw Error(`${declName}: attribute ${name} has unsupported value ${String(value)}`)
    }
  }
  return (specs.length > 0) ? `(* ${specs.join(', ')} *) ` : ''
}

/**
 * A declaration's SystemVerilog type, as written: its `type`, or `logic` if it has none.
 * @param declName the declared signal or port, as `<module or interface>.<name>`, for error messages
 * @param type the declaration's `type`
 * @returns the type to write
 * @throws `<declName>: a signal can't have type 'enum'; ...` if `type` is `'enum'`, which TypeScript
 * refuses but a cast or a JavaScript caller can still pass
 */
function declaredType (declName: string, type: baseSignal['type']): string {
  if ((type as string | undefined) === 'enum') {
    throw Error(`${declName}: a signal can't have type 'enum'; an enum type is added with an interface's or a module's addType() ` +
      '(TSSV epic #257)')
  }
  if (type instanceof SVType) return type.qualifiedName()
  return type || 'logic'
}

/**
 * A declaration's type, sign and range, as written before its name: `logic signed [7:0]`, or, for
 * a typed signal, the type's name, which sets the width: in full for an interface's type, such as
 * `PacketBus_d8::word_t`, and bare for a module's own
 * @param declName the declared signal or port, as `<module or interface>.<name>`, for error messages
 * @param sig the declaration
 * @returns the text
 * @throws `<declName>: it has type <type>, which sets its width and sign, so it takes no width or
 * isSigned` for a typed signal that sets either; and as {@link declaredType} does
 */
function declaredTypeAndRange (declName: string, sig: baseSignal): string {
  if (sig.type instanceof SVType && (sig.width !== undefined || sig.isSigned === true)) {
    throw Error(`${declName}: it has type ${sig.type.qualifiedName()}, which sets its width and sign, so it takes no width or isSigned`)
  }
  const range = (sig.width ?? 0) > 1 ? ` [${Number(sig.width) - 1}:0]` : ''
  return `${declaredType(declName, sig.type)}${sig.isSigned === true ? ' signed' : ''}${range}`
}

/**
 * A signal's width in bits: its type's, if it has a type, else its `width`, default 1
 * @param sig the signal; undefined counts as 1 bit
 * @returns the width
 */
function sigWidth (sig: baseSignal | undefined): number {
  if (sig === undefined) return 1
  if (sig.type instanceof SVType) return sig.type.width
  return Number(sig.width ?? 1)
}

/**
 * A value as written into a signal of a type (types-and-blasted-ports spec §4.4): for an enum,
 * the name of the member whose value it is, in full for an interface's type, such as
 * `PacketBus_d8::READ`, and bare for a module's own, since Verilator and slang reject `'0` or
 * `2'd1` there; for a struct or union, only 0, written `'0`. A register's reset, a constant and a null view's tie are written
 * with it.
 * @param where what the value is for, such as `addRegister(kind_q)`, for error messages
 * @param type the signal's type
 * @param value the value
 * @returns the text to write
 * @throws `<where>: <value> is no member of <type>; its members are ...` for an enum value that
 * no member has
 * @throws `<where>: a signal of type <type> takes only 0, not <value>` for a struct or union
 */
function typedValue (where: string, type: SVType, value: bigint): string {
  if (type instanceof Enum) {
    const member = Object.entries(type.members).find(([, v]) => v === value)
    if (member === undefined) {
      const members = Object.entries(type.members).map(([name, v]) => `${name} = ${v}`).join(', ')
      throw Error(`${where}: ${value} is no member of ${type.qualifiedName()}; its members are ${members}`)
    }
    return type.qualify(member[0])
  }
  if (value !== 0n) throw Error(`${where}: a signal of type ${type.qualifiedName()} takes only 0, not ${value}`)
  return "'0"
}

/**
 * A name that a builder makes from a signal's, as a legal identifier: the signal may be a member
 * select or an interface member, such as `word.head.dest` or `bus.valid`, and each `.` becomes `_`
 */
function legalName (name: string): string {
  return name.replace(/\./g, '_') // every '.'
}

/** Whether a signal is a constant: a `const logic`, or a typed signal with a value ({@link Module.addConstSignal}) */
function isConstant (sig: baseSignal & { value?: unknown }): boolean {
  return sig.type === 'const logic' || (sig.type instanceof SVType && typeof sig.value === 'bigint')
}

/**
 * How a message names a signal's type: as {@link declaredType} does, with `const` before a typed
 * constant's
 */
function typeText (declName: string, sig: baseSignal & { value?: unknown }): string {
  return `${isConstant(sig) && sig.type instanceof SVType ? 'const ' : ''}${declaredType(declName, sig.type)}`
}

/**
 * Wraps one generated module's or interface's SV in the include guard that
 * `writeSystemVerilogFiles()` writes, with a `` `include `` of each file in `includes` for
 * `USE_INCLUDES` builds, under the file's header. Only generated SV gets this guard: an imported
 * file gets its own `SVIMPORT__` guard instead (`guardSVImport()`).
 * @param name the module or interface name; the guard macro is `DEF__<name>__`
 * @param includes the names of the files to include, with their extensions; one reached only
 *   through a view carries the conditions it is included under
 * @param sv the definition
 * @param header the comment lines above the guard, each ending in a newline (`generatedHeader()`);
 *   none for a port contract's wrapper, which carries its own comment
 * @returns the contents of `<name>.sv`
 */
function guardSVFile (name: string, includes: Array<string | { file: string, under: ViewCondition[] }>, sv: string, header = ''): string {
  const guard = `DEF__${name}__`
  // A file reached only through a view is included under that view's conditions
  const include = (i: string | { file: string, under: ViewCondition[] }): string =>
    typeof i === 'string' ? `\`include "${i}"` : wrapInConditions(i.under, `\`include "${i.file}"`)
  const includeBlock = includes.length === 0
    ? ''
    : ['`ifdef USE_INCLUDES', ...includes.map(include), '`endif //USE_INCLUDES', ''].join('\n')
  // Drop the blank lines at the start (one or more runs of whitespace ending in a newline), so
  // the definition starts right after the guard, and the whitespace at the end
  const body = sv.replace(/^(\s*\n)+/, '').trimEnd()
  return `${header}\`ifndef ${guard}\n\`define ${guard}\n${includeBlock}\n${body}\n\n\`endif //!${guard}\n`
}

/** The direction of a port, or of an interface signal in a modport */
export type PortDirection = 'input' | 'output' | 'inout'

/**
 * defines an IO signal (a.k.a port of the the TSSV module)
 */
export interface IOSignal extends baseSignal {
  /** the port's direction, seen from inside the module */
  direction: PortDirection
}

/**
 * The IO interface bundle of a TSSV Module
 */
export type IOSignals = Record<string, IOSignal>

/**
 * options for `Module.addSystemVerilogSubmodule()`
 */
export interface SVImportOptions {
  /** the module to instantiate, which one of the files must declare. Required: it's never inferred */
  moduleName: string
}

/**
 * container class of a TSSV signal used to pass signals
 * among add* primtives and submodules to define interconnections
 *
 * @remarks
 * A `Sig` holds only a name: width and metadata live in the module's `IOs` and `signals`
 * tables, and two `Sig`s with the same name are the same signal. A builder takes a plain string
 * wherever it takes a `Sig`, and most return one, to pass to the next call
 * (`doc/framework/concepts.md` §3).
 */
export class Sig {
  /** @param name the signal's name in the module */
  constructor (name: string) {
    this.name = name
    this.type = 'Sig'
  }

  /** @returns the signal's name, so a `Sig` can go in a template string */
  toString = (): string => {
    return this.name
  }

  /** @internal */
  protected name: string
  /** always `'Sig'`: tells a `Sig` from an `Expr` */
  readonly type: 'Sig'
}

/** The parameters of an {@link Expr} built from a function: the function's argument */
export type ExprParams = Record<string, string | number | bigint>
/**
 * container class of a TSSV expression, or a RHS assignment in the
 * generated output
 */
export class Expr {
  /**
   * @param def the expression's SystemVerilog text, or a function that returns it from `params`
   * @param params the argument `def` is called with, when `def` is a function; default `{}`
   * @throws if `params` is given with a string `def`
   */
  constructor (def: string | ((p: ExprParams) => string), params?: ExprParams) {
    if (typeof def === 'string') {
      this.text = def
      this.func = null
      if (params) throw Error('Expr params can only be used with func() type expressions')
      this.params = null
    } else {
      this.text = null
      this.func = def
      if (params) {
        this.params = params
      } else {
        this.params = {}
      }
    }
    this.type = 'Expr'
  }

  /** @returns the expression's SystemVerilog text: `def`, or `def(params)` */
  toString = (): string => {
    if (this.text) {
      return this.text
    } else if (this.func) {
      return this.func(this.params || {})
    }
    return ''
  }

  /** the argument a function `def` is called with; `null` for a string `def` */
  params: ExprParams | null
  /** @internal */
  protected text: string | null
  /** @internal */
  protected func: ((p: ExprParams) => string) | null
  /** always `'Expr'`: tells an `Expr` from a `Sig` */
  readonly type: 'Expr'
}

/** An internal signal of a module: the second argument of {@link Module.addSignal} */
export interface Signal extends baseSignal {
  /** a constant's value, set by {@link Module.addConstSignal} and {@link Module.addConstSignals} */
  value?: bigint | bigint[]
}

/** A module's internal signals, by name */
export type Signals = Record<string, Signal | undefined>

/** The `io` of {@link Module.addAdder}, {@link Module.addSubtractor} and {@link Module.addMultiplier} */
export interface OperationIO {
  /** the first operand: a signal, or a literal written at its own width */
  a: string | Sig | bigint
  /** the second operand: a signal, or a literal written at its own width */
  b: string | Sig | bigint
  /**
   * the output, an existing signal or port; the operation is computed at its width. Default: a
   * new signal sized to hold every result, named `prod_<a>x<b>`, `sum_<a>x<b>` or `diff_<a>x<b>`,
   * with each `.` of an operand such as `bus.len` written `_`
   */
  result?: string | Sig
}

/** The `io` of {@link Module.addMux}: the inputs, the select, the output and the default */
export interface MuxIO {
  /**
   * the inputs, at least two: input `i` is selected when `sel` is `i`. A signal input narrower
   * than `out` is extended to it, with the input's signedness; one wider than `out` is an error.
   * An `Expr` input is used as given
   */
  in: Array<string | Sig | Expr>
  /**
   * the select. A signal needs at least `ceil(log2(in.length))` bits; a wider one is sliced to
   * its low bits. An `Expr` is used as given
   */
  sel: string | Sig | Expr
  /** the output, an existing signal or port. A `wire` or untyped one becomes `logic` */
  out: string | Sig
  /** what `out` takes for a `sel` past the last input; default all X */
  default?: string | Sig | Expr
}

/** The `io` of {@link Module.addRegister}: the register's inputs, its output, and its reset value */
export interface RegisterIO {
  /** the D input: a signal, or an expression. With an expression, `q` is required */
  d: string | Sig | Expr
  /** the clock; it must carry `isClock` metadata, whose edge the register uses */
  clk: string | Sig
  /**
   * the reset; it must carry `isReset` metadata, which gives its polarity and whether it is
   * asynchronous. Without it, the register has no reset, and needs a reset waiver
   * ({@link Module.addResetWaiver}); so does a register with a sync reset (SV guide RST-5)
   */
  reset?: string | Sig
  /**
   * the value `q` takes on reset; default 0, written as `'0`. Any other value is written as a
   * literal sized to `q`. It must be a bigint constant (SV guide SEQ-6)
   */
  resetVal?: bigint
  /** the clock enable: `q` loads `d` only while it is high. Without it, `q` loads `d` on every clock edge */
  en?: string | Sig | Expr
  /**
   * the Q output, an existing signal or port. Default: a new internal signal `<d>_q` with `d`'s
   * width, signedness and other metadata, except its attributes. A `.` in `<d>` is written `_`:
   * `word.head.dest` gives `word_head_dest_q`
   */
  q?: string | Sig
}

/** How {@link Module.writeSystemVerilogFiles} formats the SV it writes: {@link Module.setFormatterConfig} */
export interface FormatterConfig {
  /** `'verible'` runs `verible-verilog-format`; `'internal'` and `'off'` leave the text as generated */
  engine: 'verible' | 'internal' | 'off'
  /** the formatter binary; default `verible-verilog-format` on `PATH` */
  veriblePath?: string
  /** extra command-line flags for the formatter */
  veribleFlags?: string[]
  /**
   * on a formatter failure (Verible missing, a timeout, a crash, or a syntax error), throw rather
   * than warn and return the text unformatted. It covers only the formatter: a syntax error in a
   * module fails the check `writeSystemVerilogFiles()` runs on that module first, whatever this
   * says.
   */
  failOnFormatError?: boolean
  /** how long the formatter may run on one file, in milliseconds; default 60000 */
  formatTimeoutMs?: number
}

enum BinaryOp {
  MULTIPLY = '*',
  ADD = '+',
  SUBTRACT = '-',
  BITWISE_AND = '&',
  BITWISE_OR = '|'
}

/**
 * Interface is a class to define a signal bundle for a standardized
 * interface.  It wraps the modport functionality of an SV interface
 * allowing different port views of the signal bundle as well as
 * just a bundle of wires.   Interfaces simpilfy interface signal binding
 * by combining all signals into a single bundled bind.
 */
export class Interface {
  /** the interface's base name; {@link Interface.interfaceName} appends the parameter values */
  name: string
  /** the parameters; their values, or a `name` among them, name the SV interface type */
  params: NamedParameters
  /** the bundle's signals, by name */
  signals: Signals
  /**
   * the modport a module sees, which makes the instance a port of that module. An instance
   * without a role is a local bundle: a signal of the module, not a port
   */
  role?: string
  /** each modport's signals and their directions, by modport name */
  modports?: Record<string, Record<string, PortDirection>>
  /**
   * The path of this class's spec, relative to its repo, for the Spec line in its generated
   * file's file header. Set it as on a module class ({@link Module.spec}).
   */
  static spec?: string
  /**
   * Opts the class in to a `name` in its parameters, which is then the SV interface's name as
   * given ({@link Interface.interfaceName}). Set it as on a module class ({@link Module.takesName}),
   * with parameters that extend {@link NamedParameters}. A subclass inherits it. `Interface` used
   * directly takes a `name` too.
   */
  static takesName?: boolean
  /**
   * The parameters the class writes as constants in its package beyond the default, and those it
   * leaves out, as {@link Module.localparams} does for a module's localparams
   * (types-and-blasted-ports spec §4.3). By default each parameter whose value is a whole number or a
   * bigint is written as a `longint`, a {@link Bits} as `logic [width-1:0]`, and a boolean as `bit`,
   * and no other; `name` never is. A subclass inherits it.
   */
  static localparams?: LocalparamRequest
  /** @internal where this interface came from, for its generated file's file header */
  readonly origin: Origin
  /**
   * @param name the base name of the SV interface type
   * @param params the parameters, whose values are appended to `name` to name the type. A class
   * that takes a name ({@link Interface.takesName}) may set the whole name with `params.name`
   * @param role the modport the module sees; omit it for a local bundle
   * @param signals the bundle's signals
   * @throws `<Class>: got name <name>, but the class takes no name` for a `name` given to a class
   * that hasn't opted in to one
   */
  constructor (name: string, params: NamedParameters = {}, role: string | undefined = undefined, signals: Signals = {}) {
    if (params.name !== undefined && new.target !== Interface && new.target.takesName !== true) {
      throw nameRefused(new.target, 'interface', params.name)
    }
    this.name = name
    this.params = params
    this.role = role
    this.signals = signals
    this.origin = originOf(new.target, Interface)
  }

  /**
   * The interface's expanded name: `params.name` if it is set, which only a class that takes a
   * name allows ({@link Interface.takesName}); otherwise `name`, then each other parameter value,
   * joined with `_`. It names the interface's file, `<name>.sv`, and the package in it, if the
   * interface has constants or types to put there ({@link Interface.packageNames}); the SV
   * interface in that file is {@link Interface.svInterfaceName}. Two instances bind only if their
   * names match, so two `Memory` instances with different `DATA_WIDTH`s are different types. Two
   * interfaces in one design may share a name only if they are the same class with the same
   * parameter values ({@link Module.addInterface}).
   * @returns the expanded name, e.g. `memory_bidi_32_32`
   */
  interfaceName (): string {
    if (typeof this.params.name === 'string') return this.params.name
    const values = Object.entries(this.params).filter(([key]) => key !== 'name').map(([, value]) => value)
    return `${this.name}_${values.join('_')}`
  }

  /**
   * The SV interface's name, {@link Interface.interfaceName} followed by `_intf`. Every place
   * TSSV writes the SV interface uses it: an interface port (`memory_bidi_32_32_intf.inward regs`),
   * a local bundle (`memory_bidi_32_32_intf w ();`) and the interface's definition. The package
   * in the same file, if there is one, keeps the expanded name, so the two names differ, as
   * Verilator requires. An interface with no package keeps the `_intf` name too, so the name
   * doesn't change when a later parameter or type adds a package.
   * @returns the SV interface's name, e.g. `memory_bidi_32_32_intf`
   */
  svInterfaceName (): string {
    return `${this.interfaceName()}_intf`
  }

  /**
   * The types of the interface's package, by name, in the order {@link Interface.addType} added
   * them (types-and-blasted-ports spec §4.4). A module types a port or signal with one, as
   * `{ type: bus.types.word_t }`.
   *
   * The types are kept outside the object, so a copy of it made with `Object.assign()` has none.
   */
  get types (): Readonly<Record<string, SVType>> {
    return interfaceTypes.get(this) ?? {}
  }

  /**
   * Adds a type to the interface's package: an enum, a packed struct or a packed union
   * (types-and-blasted-ports spec §4.4). The constructor adds each, after `super()` and after the
   * types of this interface that it uses, as `const kind = this.addType(new Enum(...))`. The type
   * is then linked to this interface: TSSV writes it in this interface's package, after the
   * constants and in the order added, names it `<package>::<type>` everywhere else, and includes
   * this interface's file wherever it is used. A type may use a type of another interface's
   * package, which needs no adding here; that package's file comes first, and this one's includes
   * it. A subclass adds its own types after its base class's constructor has added the inherited
   * ones, and its types may use them.
   *
   * A `PackedUnion` pads a narrower struct member when it is built, so build such a union before
   * you add the struct.
   * @param type the type
   * @returns the type, for the types and signals that use it
   * @throws `<interface>: addType(<type>): ...` for a value that isn't an `Enum`, a `PackedStruct`
   * or a `PackedUnion`, a type already added here or that belongs to another interface or a module,
   * a type that uses one that belongs to no interface yet or that belongs to a module, or a name
   * that the package already declares, as a type or an enum member
   * @example A package with two types, the second using the first
   * {@includeCode ../../doc-examples/core/usePackage.ts#interface}
   */
  addType<T extends SVType>(type: T): T {
    interfaceTypes.set(this, linkType(this, this.types, type, `${this.interfaceName()}: addType(${String(type?.name)})`))
    return type
  }

  /** @internal where the interface declares its types: its package */
  typeScope (): TypeScope {
    return { package: this.interfaceName() }
  }

  /**
   * The other interfaces whose packages this one's types and signals use, each once: the files
   * this interface's file includes, which come before it in the compile order
   * @returns the interfaces, in the order their types are first used
   */
  packageDependencies (): Interface[] {
    const name = this.interfaceName()
    const deps: Interface[] = []
    const signalTypes = Object.values(this.signals).flatMap(sig => sig?.type instanceof SVType ? [sig.type] : [])
    for (const t of typeClosure([...Object.values(this.types), ...signalTypes])) {
      const owner = t.owner
      if (owner instanceof Interface && t.packageName() !== name && !deps.some(d => d.interfaceName() === t.packageName())) deps.push(owner)
    }
    return deps
  }

  /**
   * The names the interface's package declares: its constants, its types, and their enum members.
   * None if the interface has no constants and no types, and then it writes no package
   * (types-and-blasted-ports spec §4.1).
   * @throws `<interface>: parameter <name> ...` for a constant that can't be written
   * ({@link Interface.localparams})
   */
  packageNames (): Set<string> {
    const types = typeNames(this.interfaceName(), Object.values(this.types))
    return new Set([...packageConstants(this).map(c => c.name), ...types.keys()])
  }
}

/**
 * The interface whose package declares `type`, which a port or signal has, or which a type uses
 * @param type the type
 * @param subject what has it, as the error's start: `<module>: port <name> has`
 * @throws `<subject> type <name>, which belongs to no interface or module: ...` if no `addType()`
 * added it
 * @throws `<subject> type <name>, which belongs to module <module>: ...` for a module's type,
 * which only that module's own signals, constants and text can use (MOD-7)
 */
function typeOwner (type: SVType, subject: string): Interface {
  const owner = type.owner
  if (owner instanceof Interface) return owner
  if (owner instanceof Module) {
    throw Error(`${subject} type ${type.name}, which belongs to module ${owner.name}: only that module's own signals, ` +
      'constants and text can use it, not a port, an interface or another module (MOD-7). Declare the type with an ' +
      'interface\'s addType() instead')
  }
  throw Error(`${subject} type ${type.name}, which belongs to no interface or module: add it with an interface's addType()`)
}

/**
 * Checks `type` for `addType()` on `owner`, links it, and returns the owner's types with it
 * added, in the order added
 * @param owner the interface or module
 * @param own the owner's types so far
 * @param type the type to add
 * @param where `<owner>: addType(<type>)`, for error messages
 * @throws `<where>: ...` for a value that isn't a type, a type already added here or that belongs
 * to another owner, a type that uses one that belongs to no owner yet, or to a module other than
 * `owner`, or a name that `owner` already declares, as a type or an enum member
 */
function linkType (owner: Interface | Module, own: Readonly<Record<string, SVType>>, type: SVType, where: string): Readonly<Record<string, SVType>> {
  if (!(type instanceof SVType)) throw Error(`${where}: ${String(type)} is not an Enum, a PackedStruct or a PackedUnion`)
  if (type.owner === owner) throw Error(`${where}: type ${type.name} is already added`)
  if (type.owner !== undefined) throw Error(`${where}: type ${type.name} already belongs to ${ownerName(type.owner)}`)
  for (const used of typeClosure([type])) {
    if (used === type || used.owner === owner) continue
    if (used.owner === undefined) {
      throw Error(`${where}: type ${type.name} uses ${used.name}, which belongs to no interface or module yet: add ${used.name} first`)
    }
    if (used.owner instanceof Module) typeOwner(used, `${where}: type ${type.name} uses`)
  }
  typeNames(where, [...Object.values(own), type], owner instanceof Module ? 'the module' : 'the package')
  type.owner = owner
  return Object.freeze({ ...own, [type.name]: type })
}

// Each interface object's types. They are kept outside the class, because a private field makes
// TypeScript's mapped types of an interface class, such as AXI4XBar's, no longer match
const interfaceTypes = new WeakMap<Interface, Readonly<Record<string, SVType>>>()

/**
 * The names that `types` declare in a package or a module, each with what it names: each type's
 * name, and each enum member's
 * @param where the package or module, for error messages
 * @param types the types
 * @param declarer `the package` or `the module`, for error messages
 * @throws `<where>: ...` for two of one name
 */
function typeNames (where: string, types: readonly SVType[], declarer = 'the package'): Map<string, string> {
  const names = new Map<string, string>()
  const declare = (name: string, what: string): void => {
    const other = names.get(name)
    if (other !== undefined) throw Error(`${where}: ${what} and ${other} share the name ${name}, which ${declarer} declares once`)
    names.set(name, what)
  }
  for (const t of types) {
    declare(t.name, `type ${t.name}`)
    if (t instanceof Enum) for (const m of Object.keys(t.members)) declare(m, `a member of enum ${t.name}`)
  }
  return names
}

/**
 * The constants of `intf`'s package: its parameters as localparams, by the rules of a module's
 * (types-and-blasted-ports spec §4.3), given the class's `static localparams`. A constant may not
 * take the name of one of the package's types or enum members.
 */
function packageConstants (intf: Interface): Localparam[] {
  const where = intf.interfaceName()
  const taken = typeNames(where, Object.values(intf.types))
  return localparams(intf.params, (intf.constructor as typeof Interface).localparams, taken, where, '§4.3')
}

/**
 * Whether `intf`'s file holds a package: only if the package holds something, a constant or a
 * type (types-and-blasted-ports spec §4.1)
 */
function writesPackage (intf: Interface): boolean {
  return intf.packageNames().size > 0
}

/**
 * Whether `intf`'s file holds its SV interface, `<svInterfaceName()>`: only if it declares
 * signals (types-and-blasted-ports spec §4.1)
 */
function writesSVInterface (intf: Interface): boolean {
  return Object.keys(intf.signals).length > 0
}

/**
 * A parameter value as compact, readable text for a Verilog comment. An object's keys are sorted,
 * so the text is deterministic.
 */
function formatParameterValue (v: ParameterValue): string {
  if (v instanceof Bits) return v.literal()
  if (v instanceof SVType || v instanceof Interface) return referenceName(v)
  if (typeof v === 'bigint') return v.toString() + 'n'
  if (typeof v === 'string' || typeof v === 'number') return String(v)

  if (Array.isArray(v)) {
    return '[' + v.map((x) => formatParameterValue(x as ParameterValue)).join(', ') + ']'
  }

  if (typeof v === 'object' && v !== null) {
    const rec = v as Record<string, ParameterValue | undefined>
    const entries = Object.entries(rec)
      .filter((entry): entry is [string, ParameterValue] => entry[1] !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))

    // Nice-ish IntRange formatting if it looks like {min:number,max:number} or similar.
    const looksNumeric =
      entries.length > 0 && entries.every(([, val]) => typeof val === 'number')

    if (looksNumeric) {
      return '{' + entries.map(([k, val]) => `${k}:${val as number}`).join(', ') + '}'
    }

    return '{ ' + entries.map(([k, val]) => `${k}=${formatParameterValue(val)}`).join(', ') + ' }'
  }

  return String(v)
}

/**
 * `params` as `// key.path = value` lines, the default of `Module.formatParametersForComment()`
 * and the lines of an interface's parameter comment. Keys are sorted, a nested object's keys are
 * joined with `.`, and `undefined` values are left out.
 * @param params the parameters to list
 * @param opts.prefix the text before each `key = value`; default `// `
 * @param opts.skipName leave out `name`; default `true`
 * @returns one indented line per parameter, joined with newlines
 */
function parameterCommentLines (params: NamedParameters, opts?: { prefix?: string, skipName?: boolean }): string {
  const lines: string[] = []
  const prefix = opts?.prefix ?? '// '
  const skipName = opts?.skipName ?? true

  const walk = (obj: Record<string, ParameterValue | undefined>, path: string[]): void => {
    const keys = Object.keys(obj).sort()
    for (const key of keys) {
      if (skipName && key === 'name') continue

      const val = obj[key]
      if (val === undefined) continue

      // Avoid recursing into arrays; those format inline.
      const isPlainObject =
        typeof val === 'object' && val !== null && !Array.isArray(val) && !(val instanceof Bits) &&
        !(val instanceof SVType) && !(val instanceof Interface)

      if (isPlainObject) {
        walk(val as Record<string, ParameterValue | undefined>, [...path, key])
      } else {
        const fullPath = [...path, key].join('.')
        lines.push(`   ${prefix}${fullPath} = ${formatParameterValue(val)}`)
      }
    }
  }

  walk(params, [])
  return lines.join('\n')
}

/**
 * `sv` without the Parameters comment block that {@link formatParametersAsVerilogComment} writes, in
 * which `8n` and `8` differ although the SV doesn't
 */
function withoutParameterComment (sv: string): string {
  // The block: a rule line, `// Parameters`, a rule line, then lines up to the closing rule line
  return sv.replace(/^ *\/\/ -{66}\n *\/\/ Parameters\n *\/\/ -{66}\n[\s\S]*?^ *\/\/ -{66}\n/m, '')
}

/**
 * The Parameters comment block around `lines`, as `Module.formatParametersForComment()` or
 * {@link parameterCommentLines} writes them, or '' if there are none. It heads a module's body
 * and an interface's file.
 */
function formatParametersAsVerilogComment (lines: string): string {
  if (!lines.trim()) return ''
  return [
    '\n   // ------------------------------------------------------------------',
    '   // Parameters',
    '   // ------------------------------------------------------------------',
    lines,
    '   // ------------------------------------------------------------------\n'
  ].join('\n')
}

/**
 * What a class asks of its localparams beyond the default, as {@link Module.localparams} sets it
 * (types-and-blasted-ports spec §4.3). By default each parameter whose value is a whole number, a
 * bigint, a {@link Bits} or a boolean is written, and no other.
 */
export interface LocalparamRequest {
  /** parameters written that aren't by default: a string, or an array of whole numbers and bigints */
  add?: readonly string[]
  /**
   * parameters left out, such as one whose name clashes with a port's, or a number that isn't
   * whole, which no localparam holds (`omit` wins over `add`)
   */
  omit?: readonly string[]
}

/** A localparam: the parameter's name, and its declaration, `localparam <type> <name> = <value>;` */
interface Localparam { name: string, declaration: string }

/** The range of a `longint`, the type of every whole-number and bigint localparam */
const LONGINT_MIN = -(1n << 63n)
const LONGINT_MAX = (1n << 63n) - 1n

/**
 * A `longint` value as an SV literal: in plain decimal if it fits an unsized literal, which is 32
 * bits and signed, and sized otherwise, `64'sd81985529216486895` or `-64'sd2147483648`, so that no
 * literal overflows 32 bits (types-and-blasted-ports spec §4.3). The most negative `longint` is
 * written in hex, since its magnitude doesn't fit 64 signed bits.
 */
function longintLiteral (v: bigint): string {
  if (v > -(1n << 31n) && v < (1n << 31n)) return v.toString()
  if (v === LONGINT_MIN) return "64'sh8000000000000000"
  return v < 0n ? `-64'sd${-v}` : `64'sd${v}`
}

/**
 * The localparam declaration of parameter `name` with `value`, or undefined if the value isn't
 * written (types-and-blasted-ports spec §4.3):
 * - always, a whole number or a bigint, as `longint`, whatever its value, so that its sign never
 *   follows its value; a {@link Bits}, as `logic [width-1:0]` or `logic signed [width-1:0]`; and a
 *   boolean, as `bit`;
 * - if `added`, also a string, as `string`, and an array of whole numbers and bigints, as an
 *   unpacked array of `longint`.
 *
 * An object is never written, and neither is a number that isn't whole: no localparam is `real`.
 * @throws `<where>: parameter <name> ...` for a value that can't be written: a whole number or
 * bigint outside `longint`, a number that isn't whole, or an added value that is an object, a
 * string holding a quote, backslash or newline, or an array that is empty or holds anything but
 * whole numbers and bigints in `longint`'s range
 */
function localparamDeclaration (name: string, value: ParameterValue, added: boolean, where: string): string | undefined {
  const refuse = (what: string): Error => Error(`${where}: parameter ${name} can't be written as a localparam: ${what}`)
  if (typeof value === 'boolean') return `localparam bit ${name} = 1'b${value ? 1 : 0};`
  if (value instanceof Bits) return `localparam logic ${value.signed ? 'signed ' : ''}[${value.width - 1}:0] ${name} = ${value.literal()};`
  if (typeof value === 'number' && !Number.isInteger(value)) {
    throw refuse(`its value ${value} isn't a whole number, and no localparam is real. Leave it out with ` +
      `static localparams = { omit: ['${name}'] } (types-and-blasted-ports spec §4.3)`)
  }
  if (typeof value === 'bigint' || typeof value === 'number') {
    const v = BigInt(value)
    if (v < LONGINT_MIN || v > LONGINT_MAX) {
      throw refuse(`its value ${v} doesn't fit a longint. Declare it as a Bits in the class's parameters, ` +
        `or leave it out with static localparams = { omit: ['${name}'] } (types-and-blasted-ports spec §4.3)`)
    }
    return `localparam longint ${name} = ${longintLiteral(v)};`
  }
  if (!added) return undefined
  if (typeof value === 'string') {
    if (/["\\\r\n]/.test(value)) throw refuse(`its value ${JSON.stringify(value)} holds a quote, backslash or newline`)
    return `localparam string ${name} = "${value}";`
  }
  if (Array.isArray(value)) {
    const items = value as unknown[]
    if (items.length === 0) throw refuse('an array with no elements')
    if (!items.every(e => typeof e === 'bigint' || (typeof e === 'number' && Number.isInteger(e)))) {
      throw refuse('an array that holds anything but whole numbers and bigints')
    }
    const elements = items.map(e => BigInt(e as number | bigint))
    const outside = elements.find(e => e < LONGINT_MIN || e > LONGINT_MAX)
    if (outside !== undefined) throw refuse(`its element ${outside} doesn't fit a longint`)
    return `localparam longint ${name}[${elements.length}] = '{${elements.map(longintLiteral).join(', ')}};`
  }
  throw refuse('an object is never written')
}

/**
 * The localparams of a parameter bag, sorted by name: a module's (types-and-blasted-ports spec
 * §6), and a package's constants (§4.3), which follow the same rules. Each parameter that
 * {@link localparamDeclaration} writes is one, given `request`'s `add`, except those in its
 * `omit`; `name` and undefined values never are.
 * @param params the parameters
 * @param request the class's `static localparams`, if it sets one
 * @param taken the names already declared where the localparams go, each with what it names, such
 * as `'a port'`
 * @param where the module or package, for error messages
 * @param section the spec's section that the error message cites
 * @throws `<where>: parameter <name> ...` for a parameter written whose name isn't a legal
 * SystemVerilog identifier, is an SV keyword, or is in `taken`; or one that `add` names that
 * can't be written ({@link localparamDeclaration})
 */
function localparams (params: NamedParameters, request: LocalparamRequest | undefined, taken: ReadonlyMap<string, string>, where: string, section = '§6'): Localparam[] {
  const written: Localparam[] = []
  for (const name of Object.keys(params).sort()) {
    const value = params[name]
    if (name === 'name' || value === undefined || request?.omit?.includes(name) === true) continue
    const declaration = localparamDeclaration(name, value, request?.add?.includes(name) === true, where)
    if (declaration === undefined) continue
    const clash = !/^[A-Za-z_][A-Za-z0-9_$]*$/.test(name)
      ? 'is not a legal SystemVerilog identifier'
      : SV_KEYWORDS.has(name) ? 'is an SV keyword' : taken.has(name) ? `is also the name of ${taken.get(name)}` : undefined
    if (clash !== undefined) {
      throw Error(`${where}: parameter ${name} ${clash}, so it can't be written as a localparam. Rename it, ` +
        `or leave it out with static localparams = { omit: ['${name}'] } (types-and-blasted-ports spec ${section})`)
    }
    written.push({ name, declaration })
  }
  return written
}

/**
 * `declarations`, one per line, inside a `UNUSEDPARAM` waiver with its justification (LINT-3), or
 * '' if there are none. Verilator's `-Wall` flags a localparam that nothing uses, and the
 * localparams are there for text that may name only some of them: the module's own, a
 * testbench's, or a package's users'.
 */
function localparamBlock (declarations: readonly string[]): string {
  if (declarations.length === 0) return ''
  return [
    '   /* verilator lint_off UNUSEDPARAM */  // the parameters, for text that may name only some (LINT-3)',
    ...declarations.map(d => `   ${d}`),
    '   /* verilator lint_on UNUSEDPARAM */'
  ].join('\n') + '\n'
}

/**
 * The text of `intf`'s file inside its guard, unformatted (types-and-blasted-ports spec §4.1):
 * - the parameter comment, in the format of a module's Parameters block, or none if `intf` has
 *   no parameters other than `name`;
 * - the package `<interfaceName()>`, with the interface's constants
 *   ({@link Interface.localparams}), then the types of its own that {@link Interface.types} use,
 *   each after those it uses; no package if it has neither, since an empty one carries nothing;
 * - if `intf` declares signals, its SV interface, `<svInterfaceName()>`, with its signals and
 *   modports. It keeps the `_intf` name with no package, so the name doesn't change when a later
 *   parameter or type adds one.
 *
 * An interface with no signals has no SV interface, so {@link Module.addInterface} throws on it;
 * a module reaches its file only through its package. Verilator wants each declaration named as
 * its file, and the SV interface isn't, so it sits inside a `DECLFILENAME` waiver, whose
 * justification says what the file is named after. Internal to emission:
 * `Module.writeSystemVerilogFiles()` writes it to the interface's own file.
 *
 * The package always sits inside a `TIMESCALEMOD` waiver. A package has no timescale, and
 * Verilator flags one compiled before a file that sets a `` `timescale ``. Which files a build
 * compiles, and in what order, isn't known here: one may come from a module that a run omits, from
 * an `` `include ``, or from another run that writes into the same folder (LINT-3).
 */
function interfaceSystemVerilog (intf: Interface): string {
  const name = intf.interfaceName()
  const paramComment = formatParametersAsVerilogComment(parameterCommentLines(intf.params))
  const constants = localparamBlock(packageConstants(intf).map(c => c.declaration))
  const types = typeClosure(Object.values(intf.types)).filter(t => t.packageName() === name)
    .map(t => t.definition().split('\n').map(line => `   ${line}`).join('\n') + '\n')
  const contents = [constants, ...types].filter(part => part !== '').join('\n')
  let packageText = ''
  if (writesPackage(intf)) {
    packageText = `/* verilator lint_off TIMESCALEMOD */  // a package has no timescale; Verilator flags one compiled before a file that sets one (LINT-3)
package ${name};
${contents}endpackage
/* verilator lint_on TIMESCALEMOD */
`
  }
  if (!writesSVInterface(intf)) return `${paramComment}${packageText}`

  const signalArray: string[] = []
  Object.keys(intf.signals).forEach((key) => {
    const thisSignal = intf.signals[key]
    if (thisSignal) {
      if (Object.keys(thisSignal.attributes ?? {}).length > 0) {
        throw Error(`${intf.name}.${key}: attributes are not supported on interface signals`)
      }
      signalArray.push(`${declaredTypeAndRange(`${intf.name}.${key}`, thisSignal)} ${key}`)
    }
  })
  const signalString: string = `   ${signalArray.join(';\n   ')}`

  let modportsString: string = ''
  for (const modport in intf.modports) {
    const thisModport = intf.modports[modport]
    const modportArray: string[] = []
    Object.keys(thisModport).forEach((name) => {
      modportArray.push(`      ${thisModport[name]} ${name}`)
    })
    modportsString += `
    modport ${modport} (
${modportArray.join(',\n')}
    );
`
  }
  const fileNamedAfter = packageText === ''
    ? 'the file has the interface\'s name, without _intf'
    : 'the file is named after the package; the SV interface shares it'
  const interfaceText = `
/* verilator lint_off DECLFILENAME */  // ${fileNamedAfter} (LINT-3)
interface ${intf.svInterfaceName()};

${signalString};

${modportsString}

endinterface
/* verilator lint_on DECLFILENAME */
`

  return `${paramComment}${packageText}${interfaceText}`
}

// One plain port of a module with noInterfacePorts (types-and-blasted-ports spec §7.2): member
// `member` of interface port `port`, written `<port>_<member>`, with the member's signal and its
// direction in the port's modport
interface BlastedPort { name: string, port: string, member: string, direction: PortDirection, signal: Signal }

/** What {@link Module.usePackage} returns: the full names of what a package holds */
export interface PackageRef {
  /**
   * The full name, `<package>::<name>`, of one of the package's constants, types or enum members.
   * Throws on a name the package doesn't hold.
   */
  ref: (name: string) => string
}

/** 41 bits of the SHA-256 of `text`, as 8 lowercase base-36 characters, as {@link Module.nameHash} gives */
function textHash (text: string): string {
  const digest = createHash('sha256').update(text).digest('hex')
  // The digest's first 44 bits, less the lowest 3
  return (BigInt('0x' + digest.slice(0, 11)) >> 3n).toString(36).padStart(8, '0')
}

/**
 * Parameters as canonical JSON for a message: a value whose JSON is longer than 60 characters is
 * cut to its first 40, with its length and its hash, so that two long values that differ still
 * read as different
 */
function paramsText (params: Record<string, unknown>): string {
  const keys = Object.keys(params).filter((key) => params[key] !== undefined).sort()
  return '{' + keys.map((key) => {
    const json = canonicalJSON(params[key])
    const value = json.length <= 60 ? json : `${json.slice(0, 40)}... (${json.length} characters, hash ${textHash(json)})`
    return `${JSON.stringify(key)}:${value}`
  }).join(',') + '}'
}

/**
 * The types that an interface's package and signals use, its own and other packages', each as
 * `<full name> = <definition>`, with its whitespace collapsed: what two interfaces with one name
 * must agree on, besides their parameters
 */
function typeDefinitions (intf: Interface): string[] {
  const signalTypes = Object.values(intf.signals).flatMap(sig => sig?.type instanceof SVType ? [sig.type] : [])
  return typeClosure([...Object.values(intf.types), ...signalTypes]).map((t) => {
    let definition: string
    try {
      definition = t.definition()
    } catch (e) {
      definition = (e as Error).message
    }
    return `${referenceName(t)} = ${definition.replace(/\s+/g, ' ')}` // each run of whitespace becomes one space
  })
}

/** A module's interface instances, by instance name */
export type Interfaces = Record<string, Interface>

/**
 * How a parameter that is a type or an interface is named: a type by its full name, such as
 * `PacketBus_d8::word_t`, and an interface by its expanded name, `PacketBus_d8`. Each links to
 * objects that link back to it, so neither can be written out whole.
 */
function referenceName (value: SVType | Interface): string {
  if (value instanceof Interface) return value.interfaceName()
  return value.owner === undefined ? value.name : value.qualifiedName()
}

/**
 * A parameter value as canonical JSON, the text a derived module name hashes. Object keys are
 * sorted by plain string comparison, so key order doesn't matter. Bigints are written as integers,
 * so `8n` and `8` match and neither matches `'8'`. `undefined` is dropped from objects and written
 * as `null` in arrays, as JSON does, and a number JSON can't write (`NaN`, `Infinity`) as its text.
 * A type or an interface is written as its name ({@link referenceName}), as a string.
 */
function canonicalJSON (value: unknown): string {
  if (typeof value === 'bigint') return value.toString()
  if (value instanceof SVType || value instanceof Interface) return JSON.stringify(referenceName(value))
  if (typeof value === 'number' && !Number.isFinite(value)) return String(value)
  if (Array.isArray(value)) {
    return '[' + value.map((v) => (v === undefined ? 'null' : canonicalJSON(v))).join(',') + ']'
  }
  if (typeof value === 'object' && value !== null) {
    const rec = value as Record<string, unknown>
    const keys = Object.keys(rec).filter((key) => rec[key] !== undefined).sort()
    return '{' + keys.map((key) => JSON.stringify(key) + ':' + canonicalJSON(rec[key])).join(',') + '}'
  }
  return JSON.stringify(value) ?? 'null'
}

/**
* The Module class is the base class for all TSSV modules.
*
* @remarks
* A module class extends `Module`, calls `super(params, IOs?, signals?, body?)` in its
* constructor, then describes its logic with the `add*()` builders below. Each builder checks
* its arguments and records the result; {@link Module.writeSystemVerilogFiles} emits the SV
* (`doc/framework/concepts.md` §1).
*
* `P` is the class's parameters type: one that extends {@link TSSVParameters}, or
* {@link NamedParameters} for a class that takes a name ({@link Module.takesName}).
*/
export class Module<P extends NamedParameters = NamedParameters, IO extends IOSignals = IOSignals> {
  /**
    * name contains the resulting SystemVerilog module name: `params.name` if it is set, which only
    * a class that takes a name allows ({@link Module.takesName}), otherwise one derived from the
    * class name and the parameter values (`doc/framework/concepts.md` §2)
    */
  readonly name: string

  /** the module's parameters, as passed to the constructor, with `name` set to the module name */
  protected params: P
  /** the module's plain ports, by name. A subclass may assign it in its constructor, after `super()` */
  protected IOs: IO
  /** @internal */
  protected static formatterConfig: FormatterConfig = { engine: 'verible', failOnFormatError: true }
  /** @internal */
  protected signals: Signals
  /** the submodule instances {@link Module.addSubmodule} added, by instance name */
  protected submodules: Record<string, {
    /** the instantiated module */
    module: Module
    /** what each of the submodule's ports is bound to, by port name */
    bindings: Record<string, string | Sig | bigint>
  }>

  /** the interface instances {@link Module.addInterface} added, by instance name: its interface ports and local bundles */
  protected interfaces: Interfaces

  // The port contracts declared on this module, in the order declared
  private readonly contracts: PortContract[] = []

  // The reset waivers declared on this module, in the order declared
  private readonly waivers: ResetWaiver[] = []

  /**
   * The path of this class's spec, relative to its repo: the folder of the `package.json` nearest
   * the class's source file. A module class sets it once, as
   * `static spec = 'doc/modules/AFIFO/AFIFO-spec.md'`, and {@link Module.writeSystemVerilogFiles}
   * names it on the Spec line in the file header of each file the class generates. The spec must
   * exist.
   * A class that only inherits a spec from the class it extends gets no Spec line.
   */
  static spec?: string

  /**
   * Opts the class in to a `name` in its parameters, which is then its module name as given. A
   * class sets it once, as `static takesName = true`, and its parameters type extends
   * {@link NamedParameters} instead of {@link TSSVParameters}, so that callers can pass a name. A
   * subclass inherits it. `Module` used directly takes a `name` too. Every other class gets the
   * name derived from its parameters, and its constructor throws on a `name`
   * (`doc/framework/concepts.md` §2).
   *
   * A class opts in when something outside TSSV refers to it by name, such as a testbench top, or
   * when it builds a short name itself because the derived one is unwieldy. Either way the name
   * must differ for each set of parameter values its instances in one design take: the check of
   * {@link Module.addSubmodule} throws on one name with two parameter sets.
   */
  static takesName?: boolean

  /**
   * The parameters the class writes as localparams beyond the default, and those it leaves out
   * (types-and-blasted-ports spec §6). A module writes its parameters as localparams at the top
   * of its body, below the parameter comment, for its own body text and for hand-written SV such
   * as a testbench, which reads one through the hierarchy, as `u_fifo.depth`. It never writes an
   * SV `parameter`. By default each parameter whose value is a whole number or a bigint is written
   * as a `longint`, a {@link Bits} as `logic [width-1:0]`, and a boolean as `bit`, and no other;
   * `name` never is. A class sets it once, as `static localparams = { add: ['mode'], omit: ['type'] }`,
   * and a subclass inherits it. A module imported with {@link Module.addSystemVerilogSubmodule}
   * writes none.
   */
  static localparams?: LocalparamRequest

  /** @internal where this module came from, for its generated file's file header */
  readonly origin: Origin

  /**
     * base constructor
     * @param params parameter value bundle. Without a `name`, the module name is `<ClassName>_`
     * followed by one segment per other key, sorted by key (`doc/framework/concepts.md` §2). Only a
     * class that takes a name ({@link Module.takesName}) may set it. A class passes its caller's
     * `name` on, as `name: params.name`, whether it takes one or not, so that a name given past the
     * type reaches the check
     * @param IOs IO port bundle
     * @param signals signal bundle: internal signals declared up front
     * @param body SystemVerilog body text, emitted verbatim in the module body
     * @throws `<Class>: got name <name>, but the class takes no name` for a `name` given to a class
     * that hasn't opted in to one
     */
  constructor (params: P = {} as P, IOs: IO = {} as IO, signals: Signals = {}, body = '') {
    if (params.name !== undefined && new.target !== Module && new.target.takesName !== true) {
      throw nameRefused(new.target, 'module', params.name)
    }
    // A copy: the derived name written into it below must not reach the caller's object, which
    // may build another module, and a later change to that object must not rename this one
    this.params = { ...params }
    if (typeof params.name === 'string') {
      this.name = params.name
    } else {
      // Every key but name, in plain string order, so the key order of params doesn't matter
      const keys = Object.keys(params).filter((key) => key !== 'name').sort()
      this.name = this.constructor.name + '_' + keys.map((key) => this.nameSegment(params[key])).join('_')
    }
    this.params.name = this.name
    this.definitions.set(`module ${this.name}`, { item: this, path: [] })
    this.origin = originOf(new.target, Module)
    this.IOs = IOs
    this.signals = signals
    this.body = body
    this.submodules = {}
    this.interfaces = {}
    this.verilogParams = {}
  }

  /**
   * Marks a parameter to be passed as a SystemVerilog parameter override, `#(.P(value))`, wherever
   * this module is instantiated.
   *
   * @remarks
   * TSSV modules resolve their own parameters during elaboration and declare no SV `parameter`s,
   * so this only makes sense for a module imported with
   * {@link Module.addSystemVerilogSubmodule}, which does declare it. A string value is passed
   * quoted (`doc/framework/concepts.md` §2, "SystemVerilog parameters").
   * @param param the name of a key of {@link Module.params}
   * @throws `<param> does not exist!` if the parameter is not an own key of the parameter bag
   * @throws `unsupported type of parameter <param> in setVerilogParameter()` if its value isn't a
   * string, number or bigint
   * @group Output and utilities
   */
  setVerilogParameter (param: string): void {
    if (!Object.prototype.hasOwnProperty.call(this.params, param)) {
      throw Error(`${param} does not exist!`)
    } else {
      const thisParam = this.params[param]
      if ((typeof thisParam === 'string') || (typeof thisParam === 'number') || (typeof thisParam === 'bigint')) {
        this.verilogParams[param] = true
      } else {
        throw Error(`unsupported type of parameter ${param} in setVerilogParameter()`)
      }
    }
  }

  /**
   * Sets how {@link Module.writeSystemVerilogFiles} formats the SV it writes, for every module.
   * The default runs Verible and throws if it fails: `{ engine: 'verible', failOnFormatError: true }`.
   * @param config the formatter configuration; it replaces the whole previous one
   * @group Output and utilities
   */
  static setFormatterConfig (config: FormatterConfig): void {
    Module.formatterConfig = config
  }

  /**
   * Declares how a view's RTL is checked, for every module. A view that is never declared is
   * linted. A simulation-only view sets `lint: false`: the modules reached only through it are
   * written without the SV-guide check, and the per-view checks leave it out.
   * @param name the view's macro
   * @param options how the view's RTL is checked
   * @example A simulation-only view, not checked against the SV guide
   * {@includeCode ../../doc-examples/core/defineView.ts#example}
   *
   * The SystemVerilog it emits. CycleTracer.sv is written without the SV-guide check:
   *
   * {@includeCode ../../../doc/examples/core/defineView/DefineViewExample.sv}
   * @group Views
   */
  static defineView (name: string, options: ViewOptions): void {
    defineView(name, options)
  }

  /**
   * Declares a named build: views that a project defines together, such as a vendor's view and
   * a low-latency view. Each module that uses any of them is also checked against the SV guide with the
   * whole set defined, and its `<name>.views.json` lists the build, so CI lints it. A build that
   * defines an unlinted view ({@link defineView}) isn't checked.
   * @param name the build's name, which messages give
   * @param views the views the build defines
   * @throws for an illegal name or view, an empty list, a view named twice, or a name already
   *   defined with other views
   * @example A low-latency view that FPGA builds define with the vendor's view
   * {@includeCode ../../doc-examples/core/defineBuild.ts#example}
   *
   * The SystemVerilog it emits:
   *
   * {@includeCode ../../../doc/examples/core/defineBuild/DefineBuildExample.sv}
   *
   * The views.json it writes beside it, DefineBuildExample.views.json:
   *
   * {@includeCode ../../../doc/examples/core/defineBuild/DefineBuildExample.views.json}
   * @group Views
   */
  static defineBuild (name: string, views: readonly string[]): void {
    defineBuild(name, views)
  }

  /**
   * Builds RTL that is compiled only when one of `views` is defined. Every add* call made inside
   * `build` is tagged with the view, and emission wraps what it wrote in `` `ifdef `` (several
   * views: `` `ifdef `` / `` `elsif ``, with the RTL repeated). Calls nest: an `inView()` inside
   * another needs both. A signal declared inside a view can be used only inside it.
   * @param views the macros, any one of which selects the RTL
   * @param build the add* calls to make in the view
   * @throws `view <name> is not a legal macro name`, or `inView: no views` for an empty list
   * @example A monitor that only a simulation build compiles
   * {@includeCode ../../doc-examples/core/inView.ts#example}
   *
   * The SystemVerilog it emits:
   *
   * {@includeCode ../../../doc/examples/core/inView/InViewExample.sv}
   * @example Either of two views
   * {@includeCode ../../doc-examples/core/inView.ts#list}
   *
   * The SystemVerilog it emits, with the RTL repeated:
   *
   * {@includeCode ../../../doc/examples/core/inView/ViewListExample.sv}
   * @group Views
   */
  inView (views: string[], build: () => void): void {
    if (views.length === 0) throw Error('inView: no views')
    views.forEach(checkViewName)
    this.openViewGroup([{ condition: { anyOf: [...views] }, build }])
  }

  /**
   * Builds RTL for several views, one of which is compiled: `` `ifdef A `` / `` `elsif B `` /
   * `` `else ``. Each key but `default` is a view's macro; `default` is built for a build that
   * defines none of them, so it can tie off what the other branches drive.
   * @param branches the add* calls for each view, and for `default`
   * @throws `views: no views` without a branch other than `default`
   * @example A check's fail, tied to 0 in every build but simulation
   * {@includeCode ../../doc-examples/core/views.ts#example}
   *
   * The SystemVerilog it emits:
   *
   * {@includeCode ../../../doc/examples/core/views/ViewsExample.sv}
   * @example A view nested in another
   * {@includeCode ../../doc-examples/core/views.ts#nested}
   *
   * The SystemVerilog it emits:
   *
   * {@includeCode ../../../doc/examples/core/views/NestedViewsExample.sv}
   * @group Views
   */
  views (branches: Record<string, () => void>): void {
    const named = Object.keys(branches).filter(k => k !== 'default')
    if (named.length === 0) throw Error('views: no views')
    named.forEach(checkViewName)
    const list: Array<{ condition: ViewCondition, build: () => void }> =
      named.map(v => ({ condition: { anyOf: [v] }, build: branches[v] }))
    const fallback = branches.default
    if (fallback !== undefined) list.push({ condition: { noneOf: named }, build: fallback })
    this.openViewGroup(list)
  }

  /**
   * The conditions of the view scope the next add* call goes in, outermost first; empty at the
   * module's top level. Framework code reads it to tag what it records, such as a check that
   * exists only in a simulation-only view.
   * @example A harness's check() that records which checks only simulation has
   * {@includeCode ../../doc-examples/core/activeViews.ts#example}
   *
   * The SystemVerilog it emits:
   *
   * {@includeCode ../../../doc/examples/core/activeViews/ActiveViewsExample.sv}
   * @example The conditions at each level of nesting
   * {@includeCode ../../doc-examples/core/activeViews.ts#values}
   * @group Views
   */
  get activeViews (): readonly ViewCondition[] {
    return this.currentView?.path() ?? []
  }

  /**
   * Opts this module into a null view: a stub with the same ports and include guard, which
   * {@link writeSystemVerilogFiles} writes to `options.nullViewDir` when it is given. A build that
   * reads the stub first, or finds it first on `+incdir+`, uses it in place of the module and
   * reads nothing below it but the interfaces of its ports.
   *
   * Each output is tied to a constant, and the inputs are gathered into one `unused_inputs` net.
   * An interface port's signals are tied or gathered by the directions its modport gives them;
   * the stub includes the interface's file, as the module's own file does.
   * @param options `ties`: the value each output is tied to; the default is 0. A key is a port's
   *   name, or `<port>.<signal>` for an output signal of an interface port. An enum output is tied
   *   to the member whose value it is, by its full name, and a struct or union output takes only 0
   *   (types-and-blasted-ports spec §4.4)
   * @throws `<module>: null view: ...` for a tie that names no output port, or a typed output's
   *   tie that its type doesn't take. A tie on an interface signal is checked when the null view
   *   is written, since the interface may be added after this call
   * @example A stub with one output tied to 1
   * {@includeCode ../../doc-examples/core/setNullView.ts#example}
   *
   * The null view it writes, null/NullViewExample.sv:
   *
   * {@includeCode ../../../doc/examples/core/setNullView/null/NullViewExample.sv}
   * @example An interface port, its outputs tied through its modport
   * {@includeCode ../../doc-examples/core/setNullView.ts#interface-ports}
   *
   * The null view it writes, null/MemoryServer.sv:
   *
   * {@includeCode ../../../doc/examples/core/setNullView/null/MemoryServer.sv}
   * @group Views
   */
  setNullView (options: { ties?: Record<string, bigint> } = {}): void {
    for (const port of Object.keys(options.ties ?? {})) {
      if (port.includes('.')) continue // an interface signal: checked when the null view is written
      const io = this.IOs[port]
      if (io?.direction !== 'output') throw Error(`${this.name}: null view: ${port} is not an output port`)
      if (io.type instanceof SVType) typedValue(`${this.name}: null view: ${port}`, io.type, options.ties?.[port] ?? 0n)
    }
    this.nullView = { ties: { ...options.ties } }
  }

  // Opens one view group in the current scope, and runs each branch's build inside its own scope
  private openViewGroup (list: Array<{ condition: ViewCondition, build: () => void }>): void {
    const parent = this.currentView
    const group: ViewGroup = { branches: [] }
    ;(parent?.groups ?? this.viewGroups).push(group)
    for (const { condition, build } of list) {
      const scope = new ViewScope(parent, condition)
      group.branches.push(scope)
      this.currentView = scope
      try {
        build()
      } finally {
        this.currentView = parent
      }
    }
  }

  // Throws unless an item tagged with `scope` can be used from the current scope
  private checkVisible (what: string, scope: ViewScope | undefined, caller?: string): void {
    if (scope === undefined || (this.currentView?.isWithin(scope) ?? false)) return
    throw Error(`${this.name}: ${what} is declared in ${[...scope.path()].reverse().map(describeCondition).join(', within ')}, ` +
      `so it can't be used ${this.currentView === undefined ? 'outside it' : 'in ' + describeCondition(this.currentView.condition)}` +
      (caller !== undefined ? ` (${caller})` : ''))
  }

  // The error for a name declared twice. When a view holds either declaration, it says why two
  // branches that are never compiled together still can't share the name
  private duplicateName (message: string, existing: ViewScope | undefined): Error {
    if (existing === undefined && this.currentView === undefined) return Error(message)
    return Error(`${message}: a name is unique across a module's views, even in branches that are never ` +
      'compiled together (doc/framework/concepts.md §9)')
  }

  // Records that `name` was declared in the current scope
  private tagSignal (name: string): void {
    if (this.currentView !== undefined) this.signalViews.set(name, this.currentView)
  }

  /** @internal */
  protected bindingRules = {
    input: ['input', 'wire', 'reg', 'const logic', 'logic'],
    output: ['output', 'wire', 'logic'],
    inout: ['inout', 'wire']
  }

  /**
     * adds an interface signal bundle
     *
     * @remarks
     * An instance with a role is an interface port: the module header gets
     * `<svInterfaceName()>.<role> <instanceName>`. One without a role is a local bundle, declared
     * in the module as `<svInterfaceName()> <instanceName> ()`, for connecting two submodules
     * (`doc/framework/concepts.md` §4). Logic refers to a member as `<instanceName>.<SIGNAL>`.
     * @param instanceName the name for this instance of the signal bundle
     * @param _interface the type of interface to add
     * @returns the resulting interface for connecting to modules and add* primitives
     * @throws `<instanceName> interface already exists` if the module already has an interface of that name
     * @throws `<module>.<instanceName>: interface <name> declares no signals, so it has no SV
     * interface ...` for an interface with no signals, with a role or without: its file holds no
     * `<svInterfaceName()>` to declare (types-and-blasted-ports spec §4.1). A module uses such an
     * interface's types and constants through {@link usePackage}
     * @throws `two different interfaces are named <name>: ...` if the module, or a module above or
     * below it, already has an interface of that SV name that is another class or has other
     * parameter values, or uses other types. One name is one definition, so two interfaces in one
     * design may share a name only if they are the same class with the same parameter values, and
     * use the same types (`doc/framework/concepts.md` §2). The message names both classes, both
     * parameter sets, or the first type that differs, and where each sits, as a path of instance
     * names from the module where they meet
     * @example An inward Memory port
     * {@includeCode ../../doc-examples/core/addInterface.ts#example}
     *
     * The SystemVerilog it emits:
     *
     * {@includeCode ../../../doc/examples/core/addInterface/InterfaceExample.sv}
     * @group Signals and ports
     */
  addInterface (
    instanceName: string,
    _interface: Interface): Interface {
    if (this.interfaces[instanceName]) throw this.duplicateName(`${instanceName} interface already exists`, this.interfaceViews.get(instanceName))
    if (this.currentView !== undefined && _interface.role) {
      throw Error(`${this.name}: interface port ${instanceName} can't be declared in a view: ports are the same in every view`)
    }
    if (!writesSVInterface(_interface)) {
      throw Error(`${this.name}.${instanceName}: interface ${_interface.interfaceName()} declares no signals, so it has no SV interface, ` +
        `${_interface.svInterfaceName()}, to declare (types-and-blasted-ports spec §4.1). Use usePackage() for its types and constants`)
    }
    this.recordDefinitions([{ key: `interface ${_interface.interfaceName()}`, item: _interface, path: [instanceName] }])
    if (this.currentView !== undefined) this.interfaceViews.set(instanceName, this.currentView)
    this.interfaces[instanceName] = _interface
    return _interface
  }

  /**
   * Declares that this module's own text, in {@link addBody} or an {@link Expr}, names the package
   * of `intf`: one of its constants, types or enum members (types-and-blasted-ports spec §5.2).
   * TSSV can't read the text it passes on, so the module says which packages it names. Its file
   * then includes the interface's file, whether or not the module has an instance of it.
   *
   * The helper's `ref(name)` writes a name in full, `<package>::<name>`, and throws on a name the
   * package doesn't hold, so a misspelt name fails when the module is built. A module that names a
   * package without declaring it, or without an instance of it, fails at
   * {@link writeSystemVerilogFiles}.
   * An interface with no constants and no types writes no package
   * ({@link Interface.packageNames}), so there is nothing to name, and the call throws.
   * @param intf an object of the interface whose package the text names
   * @returns the helper, whose `ref(name)` returns `<package>::<name>`
   * @throws `<module>: usePackage(<name>): interface <name> has no constants or types, so it writes
   * no package` for an interface that writes none
   * @throws from `ref(name)`: `<module>: package <package> holds no <name>; ...` for a name that
   * isn't one of the package's constants, types or enum members
   * @throws `two different interfaces are named <name>: ...` as {@link addInterface} does
   * @example An interface's package, used with no instance
   * The interface, whose package holds a constant and two types:
   *
   * {@includeCode ../../doc-examples/core/usePackage.ts#interface}
   *
   * A module that types a port with one of them and names the package in its own text:
   *
   * {@includeCode ../../doc-examples/core/usePackage.ts#example}
   *
   * The interface's file, PacketBus_d8.sv, with the package and the SV interface:
   *
   * {@includeCode ../../../doc/examples/core/usePackage/PacketBus_d8.sv}
   *
   * The module's file, PackageExample.sv, which includes it:
   *
   * {@includeCode ../../../doc/examples/core/usePackage/PackageExample.sv}
   * @group Signals and ports
   */
  usePackage (intf: Interface): PackageRef {
    const pkg = intf.interfaceName()
    if (!writesPackage(intf)) {
      throw Error(`${this.name}: usePackage(${pkg}): interface ${pkg} has no constants or types, so it writes no package`)
    }
    this.recordDefinitions([{ key: `interface ${pkg}`, item: intf, path: [`usePackage(${pkg})`] }])
    if (!this.usedPackages.includes(intf)) this.usedPackages.push(intf)
    return {
      ref: (name: string): string => {
        const names = intf.packageNames()
        if (!names.has(name)) {
          throw Error(`${this.name}: package ${pkg} holds no ${name}; it holds ${names.size === 0 ? 'nothing' : [...names].sort().join(', ')}`)
        }
        return `${pkg}::${name}`
      }
    }
  }

  /**
   * The module's own types, by name, in the order {@link Module.addType} added them. Only the
   * module's own signals, constants and text use them.
   * @group Signals and ports
   */
  get types (): Readonly<Record<string, SVType>> {
    return this.ownTypes
  }

  /**
   * Adds a type that only this module's own logic uses, such as a state machine's state enum: an
   * enum, a packed struct or a packed union (TSSV guide MOD-7). It is written as a `typedef` in
   * the module, after the localparams and before the signals, in the order added, and named bare:
   * `state_e`, and an enum's members as `IDLE`. The constructor adds each after the types of this
   * module that it uses. It may use an interface's types, which need no adding here, and the
   * module's file then includes that interface's file. The module's signals and constants take
   * the type as their `type`, and its text names it bare. Everything TSSV does with an interface's
   * type works on it: registers and their resets by member name, a mux's cast X default, typed
   * constants ({@link addConstSignal}), the reset checks, and `pack()` and `unpack()` in tests.
   *
   * A port, an interface's signal or another module can't use it, since no other module can name
   * it: declare a type that they use with an interface's {@link Interface.addType} instead. Name a
   * constant for the module's text with {@link addConstSignal}, and never write a `typedef` or a
   * `localparam` in the module's text.
   * @param type the type
   * @returns the type, for the signals and types that use it
   * @throws `<module>: addType(<type>): ...` as {@link Interface.addType} does, and for a type that
   * uses another module's
   * @throws at {@link writeSystemVerilogFiles}: `<module>: <type or enum member> and <a port, a
   * signal, ...> share the name <name>, ...` for a type or enum member named as a port, a signal,
   * or an interface or submodule instance; `<module>: parameter <name> is also the name of ...`
   * for a localparam named as one; and `<module>: port <name> has type <type>, which belongs to
   * module <module>: ...` for a port of a module's type, and so for an interface's signal or
   * another module's signal
   * @example A state machine's state type
   * {@includeCode ../../doc-examples/core/addType.ts#example}
   *
   * The SystemVerilog it emits:
   *
   * {@includeCode ../../../doc/examples/core/addType/TypeExample.sv}
   * @group Signals and ports
   */
  addType<T extends SVType>(type: T): T {
    this.ownTypes = linkType(this, this.ownTypes, type, `${this.name}: addType(${String(type?.name)})`)
    return type
  }

  /** @internal where the module declares its types: its own text */
  typeScope (): TypeScope {
    return { module: this.name }
  }

  /**
   * Writes every interface port of this module as plain ports (types-and-blasted-ports spec §7),
   * for a flow that can't take an interface port at a module's boundary: a module synthesized on
   * its own, a Verilator top, or a tool that reads only plain ports.
   *
   * Each interface port `<port>`, with role `r`, becomes one plain port `<port>_<member>` per
   * member that `r`'s modport lists, with the member's type and its direction in that modport. A
   * member of a type of an interface's package stays one port, of that type. Inside, TSSV declares
   * a local instance of the interface named `<port>`, and writes one assign per member: into the
   * instance for an input, out of it for an output. So the module's own text, its bindings, its
   * reset waivers and its port contracts keep naming `<port>.<member>`. A clock or reset member
   * keeps its `isClock` or `isReset`, so the builders and the reset checks treat
   * `<port>.<member>` as one.
   *
   * A class calls it in its constructor, for every object of the class, or the code that builds
   * an object calls it for that one object. It must come before anything reads the module's
   * ports: {@link addSubmodule} adding the module to a parent, {@link ports}, or
   * {@link writeSystemVerilogFiles}. It can't be turned off.
   *
   * A parent binds such a port as it binds any interface port, `{ regs: 'bus' }`, and its
   * instance writes the binding one connection per member, `.regs_<member>(bus.<member>)`, to
   * the members of its interface `bus`: a local instance or its own interface port. The
   * parent's own text, and its bindings to modules without the setting, don't change. A parent
   * that leaves such a port unbound, with `autoBind` off, writes each input member tied to 0 and
   * each output member open, `.<port>_<member>()`, in its instance.
   *
   * TSSV writes a module once per name, and the setting is not part of the name, so two module
   * objects of one name must agree on it: {@link addSubmodule} throws when it joins two that don't.
   * @throws `<module>: setNoInterfacePorts() after the module's ports were read ...` once
   * something has read them
   * @example A memory server with plain ports, in a parent
   * {@includeCode ../../doc-examples/core/setNoInterfacePorts.ts#example}
   *
   * The server's file, PlainPortServer.sv, with the plain ports and the local instance:
   *
   * {@includeCode ../../../doc/examples/core/setNoInterfacePorts/PlainPortServer.sv}
   *
   * The parent's file, PlainPortTop.sv, with the binding member by member:
   *
   * {@includeCode ../../../doc/examples/core/setNoInterfacePorts/PlainPortTop.sv}
   * @group Signals and ports
   */
  setNoInterfacePorts (): void {
    if (this.portsFixed) {
      throw Error(`${this.name}: setNoInterfacePorts() after the module's ports were read, by addSubmodule(), ` +
        'ports() or writeSystemVerilogFiles(); call it first, in the constructor or right after it (types-and-blasted-ports spec §7.1)')
    }
    this.blasted = true
  }

  /**
   * Whether {@link setNoInterfacePorts} is on, so that the module writes its interface ports as
   * plain ports
   * @group Signals and ports
   */
  get noInterfacePorts (): boolean {
    return this.blasted
  }

  /**
   * The plain ports of a module with noInterfacePorts, or [] without it: for each interface port
   * in declaration order, one per member of its modport in the modport's order, named
   * `<port>_<member>`, with the member's signal and its direction in the modport.
   * @throws `<module>: noInterfacePorts writes <port>.<member> as port <name>, but <name> is
   * already ...` for a name the module already uses, which would clash in its SV
   */
  private blastedPorts (): BlastedPort[] {
    if (!this.blasted) return []
    const taken = new Map<string, string>()
    for (const name of Object.keys(this.submodules)) taken.set(name, 'a submodule instance')
    for (const name of Object.keys(this.interfaces)) taken.set(name, 'an interface instance')
    for (const name of Object.keys(this.signals)) taken.set(name, 'a signal')
    for (const name of Object.keys(this.IOs)) taken.set(name, 'a port')
    const out: BlastedPort[] = []
    for (const [port, intf] of Object.entries(this.interfaces)) {
      if (intf.role === undefined) continue // a local bundle, not a port
      const modport = intf.modports?.[intf.role]
      if (modport === undefined) throw Error(`${this.name}.${port}: no modport ${intf.role}`)
      for (const [member, direction] of Object.entries(modport)) {
        const signal = intf.signals[member]
        if (signal === undefined) throw Error(`${this.name}.${port}: modport ${intf.role} names ${member}, which isn't a signal of ${intf.interfaceName()}`)
        if (direction === 'inout') {
          throw Error(`${this.name}.${port}: noInterfacePorts can't write ${member}, an inout of modport ${intf.role}: an assign carries one direction`)
        }
        const name = `${port}_${member}`
        const what = taken.get(name)
        if (what !== undefined) {
          throw Error(`${this.name}: noInterfacePorts writes ${port}.${member} as port ${name}, but ${name} is already ${what}; ` +
            'rename one of them (types-and-blasted-ports spec §7.5)')
        }
        taken.set(name, `the port of ${port}.${member}`)
        out.push({ name, port, member, direction, signal })
      }
    }
    return out
  }

  /**
   * This module's ports as seen from outside: its plain ports, in declaration order, then each
   * interface port with the signals of its modport, in the modport's order. A local interface
   * bundle (one without a role) is not a port. Wrappers that bring every port out, such as a
   * port contract's and the tests' lint wrappers (`ts/test/models/lintWrapper.ts`), are built from it.
   *
   * With {@link setNoInterfacePorts}, each interface port is its plain ports, `<port>_<member>`,
   * after the module's own, and `blasted` says which interface port each came from. Reading the
   * ports fixes them, so `setNoInterfacePorts()` can't come after it.
   * @returns the ports, each with its direction, width and signedness, and the full name of the
   * type of a port or signal of a type of an interface's package
   * @throws `<module>.<port>: no modport <role>` if an interface port's role names no modport
   * @throws as {@link setNoInterfacePorts}'s ports do, for a name that clashes
   * @group Signals and ports
   */
  ports (): ModulePorts {
    this.portsFixed = true
    return this.boundary()
  }

  // The ports, as ports() gives them, without fixing them: a port contract reads them when it is
  // declared, which may come before setNoInterfacePorts()
  private boundary (): ModulePorts {
    // A typed port or signal carries its type's full name; the type sets its width
    const typeOf = (sig: baseSignal | undefined): { type?: string } => sig?.type instanceof SVType ? { type: sig.type.qualifiedName() } : {}
    const plain = Object.entries(this.IOs).map(([name, io]) =>
      ({ name, direction: io.direction, width: sigWidth(io), isSigned: io.isSigned === true, ...typeOf(io) }))
    const interfaces: ModulePorts['interfaces'] = []
    for (const [port, intf] of Object.entries(this.interfaces)) {
      if (intf.role === undefined) continue // a local bundle, not a port
      const modport = intf.modports?.[intf.role]
      if (modport === undefined) throw Error(`${this.name}.${port}: no modport ${intf.role}`)
      if (this.blasted) continue // its plain ports follow
      interfaces.push({
        port,
        type: intf.svInterfaceName(),
        signals: Object.entries(modport).map(([name, direction]) =>
          ({ name, direction, width: sigWidth(intf.signals[name]), isSigned: intf.signals[name]?.isSigned === true, ...typeOf(intf.signals[name]) }))
      })
    }
    if (!this.blasted) return { plain, interfaces }
    const blasted: NonNullable<ModulePorts['blasted']> = []
    for (const b of this.blastedPorts()) {
      plain.push({ name: b.name, direction: b.direction, width: sigWidth(b.signal), isSigned: b.signal.isSigned === true, ...typeOf(b.signal) })
      const entry = blasted.find(e => e.port === b.port)
      if (entry !== undefined) entry.members.push(b.member)
      else blasted.push({ port: b.port, members: [b.member] })
    }
    return { plain, interfaces, blasted }
  }

  /**
   * The width of a signal or plain port of this module, or of one inside its hierarchy. For code
   * that reads a signal by hierarchical reference, and so needs a net of its width.
   * @param path the signal's name, after the instance names that lead to it: `chk.err_got` is
   * signal `err_got` of submodule `chk`. A plain port that {@link setNoInterfacePorts} writes for
   * an interface member, such as `regs_ADDR`, counts as a port
   * @returns the width in bits: a typed signal's is its type's
   * @throws `<module>: <path>: <parent> has no submodule <instance>` or `<module>: <path>: <parent>
   * has no signal or port <name>` for a path that leads nowhere, and `<module>: <path> is an array`
   * @group Signals and ports
   */
  signalWidth (path: string): number {
    const names = path.split('.')
    const name = names.pop() ?? ''
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let at: Module = this
    for (const instance of names) {
      const sub = at.submodules[instance]
      if (sub === undefined) throw Error(`${this.name}: ${path}: ${at.name} has no submodule ${instance}`)
      at = sub.module
    }
    const signal = at.IOs[name] ?? at.signals[name] ?? at.blastedPorts().find(b => b.name === name)?.signal
    if (signal === undefined) throw Error(`${this.name}: ${path}: ${at.name} has no signal or port ${name}`)
    if (signal.isArray !== undefined) throw Error(`${this.name}: ${path} is an array`)
    return sigWidth(signal)
  }

  /**
   * Promises that this module has no combinational path from input bit `from` to output bit
   * `to`: every path between them goes through a flop. scripts/check-port-contracts.mjs checks it
   * on every configuration a test generates, by tying `to` back into `from` in a wrapper and
   * linting it with Verilator, which reports any path as a combinational loop
   * (doc/framework/concepts.md, "Port contracts"). Declare it once the ports exist. The module's
   * SV names its contracts in a comment block after the Parameters block.
   *
   * Each endpoint names one bit: a one-bit port (`'in_ready'`), a one-bit signal of an interface
   * port (`'in.ready'`), or one bit of a wider one (`'ready_bus[2]'`, `'out.ready_bus[2]'`). A
   * promise about a whole vector is one contract per bit.
   *
   * {@link Module.writeSystemVerilogFiles} also writes `<outDir>/<name>.contracts.json` for a
   * module with contracts, holding the wrappers the check lints.
   * @param from one bit of an input
   * @param to one bit of an output
   * @throws `<module>: no combinational path from <from> to <to>: <problem>` if `from` isn't one
   * bit of an input or `to` one bit of an output: an endpoint that doesn't parse, a missing port,
   * interface port or signal, the wrong direction, a wide signal without `[i]`, a one-bit signal
   * with one, or a bit out of range
   * @throws `<module>: no combinational path from <from> to <to> is already declared` for a
   * contract declared twice
   * @throws `<module>.<port>: no modport <role>` if an interface port's role names no modport
   * @example A registered valid
   * {@includeCode ../../doc-examples/core/addNoCombinationalPathContract.ts#example}
   *
   * The SystemVerilog it emits:
   *
   * {@includeCode ../../../doc/examples/core/addNoCombinationalPathContract/ContractExample.sv}
   * @group Signals and ports
   */
  addNoCombinationalPathContract (from: string, to: string): void {
    if (this.currentView !== undefined) throw Error(`${this.name}: a port contract can't be declared in a view: ports are the same in every view`)
    const contract = { from, to }
    resolveContract(this.name, this.boundary(), contract)
    if (this.contracts.some(c => c.from === from && c.to === to)) {
      throw Error(`${this.name}: ${contractText(contract)} is already declared`)
    }
    this.contracts.push(contract)
  }

  /**
   * The port contracts this module declares, in the order declared, as copies
   * @group Signals and ports
   */
  get portContracts (): readonly PortContract[] {
    return this.contracts.map(c => ({ ...c }))
  }

  /**
   * The `<name>.contracts.json` that writeSystemVerilogFiles() writes for a module with port
   * contracts: a wrapper of every port left open, and one per contract with its loop closed.
   */
  private contractManifest (): ContractManifest {
    const ports = this.ports()
    const header = (what: string): string => `// ${what}\n// Generated by writeSystemVerilogFiles() for scripts/check-port-contracts.mjs`
    const wrapper = (top: string, sv: string): { top: string, sv: string } => ({ top, sv: guardSVFile(top, [`${this.name}.sv`], sv) })
    const openTop = `${this.name}__contract_open`
    return {
      module: this.name,
      open: wrapper(openTop, wrapperSV(this.name, ports, openTop, header(`${this.name} with every port brought out and no contract closed`))),
      contracts: this.contracts.map((c, k) => {
        const top = `${this.name}__contract_${k}`
        const text = contractText(c)
        return { contract: text, ...wrapper(top, wrapperSV(this.name, ports, top, header(`${this.name} with the loop of its port contract closed: ${text}`), resolveContract(this.name, ports, c))) }
      })
    }
  }

  /**
     * instantiate another module as a submodule
     *
     * @remarks
     * Each binding connects a submodule port to a parent signal or port (a string or `Sig`,
     * `inst.SIGNAL` included), to a bigint constant, which becomes a `const logic` signal of the
     * port's width, or a constant of a typed port's type ({@link addConstSignal}), or, for an
     * interface port, to a parent interface instance. Every binding is
     * checked here:
     *
     * - A signed signal binds only to a signed port. An unsigned signal on a signed port needs
     *   a port one bit wider than the signal.
     * - Widths must match, unless `autoWidthExtension` extends a narrower signal on an input.
     * - The signal's `type` must suit the port's direction: an input takes an input, `wire`,
     *   `reg`, `const logic` or `logic`; an output an output, `wire` or `logic`; an inout an
     *   inout or `wire`.
     * - A port of a type of an interface's package binds only a signal of that type. A plain,
     *   unsigned port takes a typed signal of exactly its width, as its bits, which
     *   `autoWidthExtension` doesn't extend; but a plain output can't drive an enum signal.
     * - An interface port binds to a parent interface of the same SV type
     *   ({@link Interface.interfaceName}). If the parent's instance has a role (it is a port),
     *   the roles must match; a role-less local bundle binds to any role. If the submodule has
     *   {@link setNoInterfacePorts}, the instance writes the binding one connection per member,
     *   `.<port>_<member>(<interface>.<member>)`.
     *
     * With `autoBind`, an unbound output that matches nothing in the parent is left unconnected.
     * Without it, unbound ports aren't looked at. `doc/framework/concepts.md` §5 has the details.
     *
     * One name is one definition (`doc/framework/concepts.md` §2). Two modules in one design may
     * share a name only if they are the same class with the same parameter values, and so may two
     * interfaces. The submodule's names, its own and those of the modules and interfaces below it,
     * are checked against this module's and those of every module above it, so the call that
     * joins two different definitions of one name throws. Two imported modules are one definition
     * if one file declares them, whatever their overrides. Two objects of one module must also
     * agree on {@link setNoInterfacePorts}, which isn't part of the name.
     * @param instanceName sets the instance name
     * @param submodule the module to instantiate
     * @param bindings define the connections of the submodule: a port name to a parent signal,
     * a bigint constant, or a parent interface instance's name
     * @param autoBind find signals in parent with matching name for signals that are not explicitly bound:
     * each unbound port, and each unbound interface port, binds to the parent's port, signal or
     * interface of the same name
     * @param createMissing with `autoBind`, an unbound port that matches nothing in the parent
     * gets a new internal signal of the port's width and metadata, and an unbound interface port
     * a new local bundle: a copy of the port, of the port's interface class, without its role. It
     * never adds a parent port: to bring a submodule's bus out,
     * give the parent a port of the same interface type and bind to it
     * @param autoWidthExtension extend a signal narrower than the input port it is bound to,
     * instead of throwing: a new signal `ext_w<bits><s|u>_<signal>`, assigned the signal sign
     * extended if it is signed and zero extended if not, binds to the port. A `.` in `<signal>` is
     * written `_`. Outputs aren't extended, nor is a typed signal
     * @returns returns the resulting submodule instance
     * @throws `submodule with instance name <instanceName> already exists`, which says names are
     * unique across a module's views when a view holds either instance
     * @throws `two different modules are named <name>: ...` or `two different interfaces are
     * named <name>: ...` for a name that the submodule, or a module or interface below it, shares
     * with another definition in this module or above it, also in a sibling branch of a view.
     * The message names both classes, both parameter sets (or the files that declare two imported
     * modules, or the first type two interfaces differ in) and where each sits, as a path of
     * instance names from the module where they meet
     * @throws `two modules named <name> differ in noInterfacePorts: ...` for two objects of one
     * module, the same class with the same parameter values, of which one has
     * {@link setNoInterfacePorts} and the other doesn't
     * @throws `unbound input on <submodule>: <port>` or `unbound interface on <submodule>: <port>`
     * when `autoBind` finds no match and `createMissing` is false
     * @throws `<port> not found on module <submodule>` for a binding to a port the submodule doesn't have
     * @throws `<signal> signal not found in addSubmodule()` for a binding to a signal the parent
     * doesn't have, or `<signal> array signal used as normal signal in addSubmodule()` for an array
     * @throws `Error: signed signals can only be connected to signed ports, ...`
     * @throws `Error: binding signal is too wide for port, ...`, or `Error: binding signal width mismatch, ...`
     * for a width that doesn't fit the port
     * @throws `<port> type mismatch on <submodule>: the port is ..., and <signal>, bound to it, is
     * ...` for a typed port and a signal that isn't of its type, or for a typed signal and a plain
     * port that is signed, has another width, or is an output that would drive an enum
     * @throws `illegal binding <port>(<signal>)` for a signal type the port's direction doesn't take,
     * or `<module>.<signal>: a signal can't have type 'enum'; ...` for a signal given that type past
     * the type check
     * @throws `addSubmodule(): the extension of <signal> to <n> bits would be named <name>, the name
     * of the extension of <other signal> to <n> bits. Rename one of the two signals` if
     * `autoWidthExtension` would give the extensions of two signals, such as `bus.len` and
     * `bus_len`, one name
     * @throws `<port>: interface '<name>' not found in <parent>`,
     * `<port> interface type mismatch on <submodule>: <parent type> vs <child type>`, or
     * `<port> interface role mismatch on <submodule>` for an interface binding that fails its checks
     * @throws `width:<width> is insufficient for value: <value>` for a bigint binding too wide for its port
     * @example Two instances of one module, chained
     * {@includeCode ../../doc-examples/core/addSubmodule.ts#example}
     *
     * The SystemVerilog it emits:
     *
     * {@includeCode ../../../doc/examples/core/addSubmodule/SubmoduleExample.sv}
     * @group Hierarchy
     */
  addSubmodule (
    instanceName: string,
    submodule: Module,
    bindings: Record<string, string | Sig | bigint>,
    autoBind: boolean = true,
    createMissing: boolean = false,
    autoWidthExtension: boolean = false): Module {
    if (this.submodules[instanceName] !== undefined) {
      throw this.duplicateName(`submodule with instance name ${instanceName} already exists`, this.submoduleViews.get(instanceName))
    }
    // Every name below the child joins the name records of this module and of each module above it
    this.recordDefinitions([...submodule.definitions].map(([key, { item, path }]) => ({ key, item, path: [instanceName, ...path] })))
    submodule.parents.push({ module: this, instance: instanceName })
    // The parent's instance reads the child's ports, so setNoInterfacePorts() must come first
    submodule.portsFixed = true
    const thisModule = {
      module: submodule,
      bindings
    }
    this.submodules[instanceName] = thisModule
    if (this.currentView !== undefined) this.submoduleViews.set(instanceName, this.currentView)
    if (autoBind) {
      for (const thisPort in submodule.IOs) {
        if (!thisModule.bindings[thisPort]) {
          if (this.IOs[thisPort]) {
            thisModule.bindings[thisPort] = thisPort
          } else if (this.signals[thisPort]) {
            thisModule.bindings[thisPort] = thisPort
          } else if (createMissing) {
            const thisIO = submodule.IOs[thisPort]
            this.addSignal(thisPort, {
              type: thisIO.type instanceof SVType ? thisIO.type : undefined,
              width: thisIO.width,
              isSigned: thisIO.isSigned,
              isClock: thisIO.isClock,
              isReset: thisIO.isReset,
              isArray: thisIO.isArray
            })
            thisModule.bindings[thisPort] = thisPort
          } else if (submodule.IOs[thisPort].direction === 'input') {
            throw Error(`unbound input on ${submodule.name}: ${thisPort}`)
          }
        }
      }
      for (const _interface in submodule.interfaces) {
        const thisInterface = submodule.interfaces[_interface]
        if (thisInterface.role && thisInterface.modports) {
          if (!thisModule.bindings[_interface]) {
            if (this.interfaces[_interface]) {
              thisModule.bindings[_interface] = _interface
            } else if (createMissing) {
              // A copy of the child's port, of its class, so that it keeps the class's name. The
              // copy is shallow: it shares params, signals and modports, which TSSV only reads
              const bundle: Interface = Object.assign(Object.create(Object.getPrototypeOf(thisInterface) as object) as Interface, thisInterface)
              // The types are kept outside the object, so the copy takes the child's
              interfaceTypes.set(bundle, thisInterface.types)
              bundle.role = undefined
              this.addInterface(_interface, bundle)
              thisModule.bindings[_interface] = _interface
            } else {
              throw Error(`unbound interface on ${submodule.name}: ${_interface}`)
            }
          }
        }
      }
    }

    for (const port in thisModule.bindings) {
      const thisPort = submodule.IOs[port]
      const thisInterface = submodule.interfaces[port]
      if (thisPort) {
        let thisBinding = bindings[port]
        if (typeof thisBinding === 'bigint') {
          thisBinding = thisPort.type instanceof SVType
            ? this.addTypedConstant(undefined, thisBinding, false, thisPort.type, `${port} on ${submodule.name}`)
            : this.addConstSignal(undefined, thisBinding, (thisBinding < 0n), thisPort.width)
          bindings[port] = thisBinding
        }
        const thisSig = this.findSignal(thisBinding, true, this.addSubmodule, true)
        declaredType(`${this.name}.${thisBinding.toString()}`, thisSig.type) // throws for 'enum'
        if (thisPort.type instanceof SVType || thisSig.type instanceof SVType) {
          // A typed port binds only a signal of the same type: their package and type names are
          // equal, as an interface binding compares interfaceName() below. A plain, unsigned port
          // takes a typed signal of its width, as its bits; but a plain output can't drive an
          // enum, which SV assigns only from its own type (types-and-blasted-ports spec §5.1)
          const describe = (sig: baseSignal): string => sig.type instanceof SVType ? `of type ${sig.type.qualifiedName()}` : `a plain ${sig.isSigned === true ? 'signed ' : ''}${sigWidth(sig)}-bit signal`
          let why: string | undefined
          if (thisPort.type instanceof SVType) {
            if (describe(thisPort) !== describe(thisSig)) why = ''
          } else if (thisPort.isSigned === true) {
            why = ': a plain port takes a typed signal only if the port is unsigned'
          } else if (sigWidth(thisPort) !== sigWidth(thisSig)) {
            why = `, ${sigWidth(thisSig)} bits wide: a plain port takes a typed signal only of its own width`
          } else if (thisPort.direction !== 'input' && thisSig.type instanceof Enum) {
            why = ', an enum, which a plain port can\'t drive: bind a plain signal, and cast it to the type with addAssign()'
          }
          if (why !== undefined) {
            throw Error(`${port} type mismatch on ${submodule.name}: the port is ${describe(thisPort)}, and ${thisBinding.toString()}, bound to it, is ${describe(thisSig)}${why}`)
          }
          // a typed signal is a variable, which binds as a logic does, and a typed constant as a const logic
          if (!(this.bindingRules[thisPort.direction].includes(isConstant(thisSig) ? 'const logic' : 'logic'))) throw Error(`illegal binding ${port}(${bindings[port].toString()})`)
          continue
        }
        if (thisSig.isSigned && (thisPort.isSigned !== true)) {
          throw Error(`Error: signed signals can only be connected to signed ports, port: ${port.toString()}, signal: ${thisBinding.toString()}}`)
        }
        if (thisSig.isSigned) {
          if ((thisSig.width || 1) > (thisPort.width || 1)) {
            throw Error(`Error: binding signal is too wide for port, port: ${port.toString()}, signal: ${thisBinding.toString()}}, signal width: ${thisSig.width}, port width: ${thisPort.width}`)
          }
        } else {
          if (thisPort.isSigned) {
            if (((thisSig.width || 1) + 1) > (thisPort.width || 1)) {
              throw Error(`Error: binding signal is too wide for port, port: ${port.toString()}, signal: ${thisBinding.toString()}}, signed and unsigned mismatch extra bit is needed to sign unsigned number`)
            }
          } else {
            if ((thisSig.width || 1) > (thisPort.width || 1)) {
              throw Error(`Error: binding signal is too wide for port, port: ${port.toString()}, signal: ${thisBinding.toString()}}, signal width: ${thisSig.width}, port width: ${thisPort.width}`)
            }
          }
        }
        if (autoWidthExtension && (thisPort.direction === 'input')) {
          // sign or zero extend input automatically
          if ((thisSig.width || 1) < (thisPort.width || 1)) {
            const extBits = (thisPort.width || 1) - (thisSig.width || 1)
            const s_or_u = (thisPort.isSigned) ? 's' : 'u'
            const extSigName = this.madeName(`ext_w${extBits}${s_or_u}_${thisBinding.toString()}`, 'addSubmodule()',
              `the extension of ${thisBinding.toString()} to ${thisPort.width ?? 1} bits`, 'Rename one of the two signals')
            if (this.findSignal(extSigName) === undefined) {
              const extSig = this.addSignal(extSigName, thisPort)
              if (thisSig.isSigned) {
                const signBit = (thisSig.width || 1) - 1
                this.addAssign(
                  {
                    in: new Expr(`{{${extBits}{${thisBinding.toString()}[${signBit}]}},${thisBinding.toString()}}`),
                    out: extSig
                  })
              } else {
                this.addAssign({ in: new Expr(`{${extBits}'d0,${thisBinding.toString()}}`), out: extSig })
              }
              bindings[port] = extSig
            } else {
              bindings[port] = extSigName
            }
          }
        } else {
          if ((thisSig.width || 1) !== (thisPort.width || 1)) {
            throw Error(`Error: binding signal width mismatch, port: ${port.toString()}, signal: ${thisBinding.toString()}}, port width: ${thisPort.width}, signal width: ${thisSig.width}`)
          }
        }
        if (!(this.bindingRules[thisPort.direction].includes(thisSig.type || 'logic'))) throw Error(`illegal binding ${port}(${bindings[port].toString()})`)
      } else if (thisInterface && (typeof port === 'string')) {
        const boundName = bindings[port].toString()
        const thisInt = this.interfaces[boundName]
        if (thisInt === undefined) throw Error(`${port}: interface '${boundName}' not found in ${this.name}`)
        this.checkVisible(`interface ${boundName}`, this.interfaceViews.get(boundName), 'addSubmodule()')
        // An interface's SV type is its name plus its parameter values, so two instances of the
        // same class with different parameters (widths, or a parameter that selects the signal
        // set) are different SV types and cannot be connected.
        if (thisInt.interfaceName() !== thisInterface.interfaceName()) {
          throw Error(`${port} interface type mismatch on ${submodule.name}: ${thisInt.interfaceName()} vs ${thisInterface.interfaceName()}`)
        }
        if (thisInt.role) {
          if (thisInt.role !== thisInterface.role) throw Error(`${port} interface role mismatch on ${submodule.name}`)
        }
      } else {
        throw Error(`${port} not found on module ${submodule.name}`)
      }
    }

    return thisModule.module
  }

  /**
   * instantiate a module from existing SystemVerilog files.  The module name and the
   * direction of each bound port are taken from the module's header.
   *
   * `SVFilePath` is a path or a list of paths, each an SV file or a `.f` filelist that names
   * more files (see `expandSVFileList()` in `SVFileList.ts` for the rules). Environment variables in
   * a path, written `$NAME` or `${NAME}`, are expanded, and the path must then be absolute:
   * `$TSSV_ROOT/ts/test/leaf.sv`, not `ts/test/leaf.sv`. A path in a `.f` may be relative to the
   * `.f` file's directory.
   *
   * `options.moduleName` names the module to instantiate, which one of the files must declare.
   * It is required, and never inferred from the files or their names.
   *
   * Two imports of one module are one definition if one file, by its real path, declares the
   * module, whatever their parameter overrides. The module may share its name with no other
   * module in the design: another file's module of that name, or a TSSV module, throws
   * ({@link Module.addSubmodule}).
   *
   * The files themselves are emitted untouched. `writeSystemVerilogFiles()` writes each one once,
   * to a file of its own name, inside the include guard
   * `` `ifndef SVIMPORT__<file name without extension>__ ``, so SV that reaches a file more than
   * once, from two imports or from two emitted files compiled together, defines what it holds
   * once.
   * @param instanceName the name of the instance
   * @param SVFilePath the SystemVerilog files, and `.f` filelists naming them
   * @param params SV parameter overrides for the instance
   * @param bindings map of submodule port name to parent signal
   * @param autoBind automatically bind unbound ports to same-named parent signals
   * @param options `moduleName`, the module to instantiate
   * @returns the imported submodule
   * @throws `addSystemVerilogSubmodule('<instanceName>'): options.moduleName is required, ...` if
   * `options.moduleName` is missing or empty
   * @throws if a path names an unset environment variable, is relative, or names no file, or a
   * `.f` holds a simulator option or reads itself ({@link SVFileList.expandSVFileList})
   * @throws `<file>: SystemVerilog syntax error at line <l>, column <c> near '<text>'` for a file
   * that doesn't parse
   * @throws `module <moduleName> not found in <files>, which declare ...` if no file declares the module
   * @throws `<port> is not a port of module <module> in <file>` for a binding to a port the module
   * doesn't have, or `<kind> port <port> of module <module> is not supported by addSystemVerilogSubmodule`
   * for an `interface` or `ref` port
   * @throws `unsupported type of parameter <param> in setVerilogParameter()` for an entry of
   * `params` that isn't a string, number or bigint ({@link Module.setVerilogParameter})
   * @throws whatever {@link Module.addSubmodule} throws for the instance and its bindings, such as
   * `two different modules are named <name>: ...` when another module in the design has the name
   * @example An existing SV adder, with its width set
   * {@includeCode ../../doc-examples/core/addSystemVerilogSubmodule.ts#example}
   *
   * The SystemVerilog it emits, next to an untouched copy of `sat_add.sv`:
   *
   * {@includeCode ../../../doc/examples/core/addSystemVerilogSubmodule/SVImportExample.sv}
   * @group Hierarchy
   */
  addSystemVerilogSubmodule (
    instanceName: string,
    SVFilePath: string | readonly string[],
    params: TSSVParameters,
    bindings: Record<string, string | Sig>,
    autoBind: boolean,
    options: SVImportOptions): Module {
    // A JavaScript caller can leave it out, whatever the type says
    const moduleName = (options as SVImportOptions | undefined)?.moduleName
    if (typeof moduleName !== 'string' || moduleName === '') {
      throw Error(`addSystemVerilogSubmodule('${instanceName}'): options.moduleName is required, the module to instantiate`)
    }
    const sources = expandSVFileList(SVFilePath, 'SVFilePath').map(path => ({ path, text: readFileSync(path, 'utf8') }))
    // Each file is parsed on its own, so a syntax error names its file
    const fileOf = new Map<SVModuleHeader, string>()
    for (const { path, text } of sources) {
      let headers: SVModuleHeader[]
      try {
        headers = parseSVModules(text)
      } catch (e) {
        throw Error(`${path}: ${(e as Error).message}`)
      }
      for (const h of headers) fileOf.set(h, path)
    }
    const header = selectSVModule([...fileOf.keys()], sources.map(s => s.path), moduleName)
    const vIOs: IOSignals = {}
    for (const port in bindings) {
      const kind = header.ports[port]
      if (kind === undefined) throw Error(`${port} is not a port of module ${header.name} in ${fileOf.get(header)}`)
      if (kind === 'interface' || kind === 'ref') throw Error(`${kind} port ${port} of module ${header.name} is not supported by addSystemVerilogSubmodule`)
      const thisSignal = this.findSignal(bindings[port])
      vIOs[port] = { ...thisSignal, direction: kind }
    }
    const vModuleName = header.name
    const vModule = new Module(
      { name: vModuleName, ...params },
      vIOs
    )
    for (const p in vModule.params) {
      if (p !== 'name') { vModule.setVerilogParameter(p) }
    }
    vModule.importedFiles = sources
    vModule.importedFrom = realpathSync(fileOf.get(header) ?? '')
    return this.addSubmodule(instanceName, vModule, bindings, autoBind)
  }

  /**
   * The hash a derived module name holds for a value that can't go into it as is: 41 bits of the
   * SHA-256 of the value's canonical JSON, as 8 lowercase base-36 characters (2^41 < 36^8). Text
   * that refers to the hash in a module's name, such as a parameter comment, should use it too.
   * @param value the parameter value
   * @returns 8 characters from `0-9a-z`
   * @group Output and utilities
   */
  protected nameHash (value: unknown): string {
    return textHash(canonicalJSON(value))
  }

  // One parameter value's segment in a derived module name (doc/framework/concepts.md §2)
  private nameSegment (value: ParameterValue | undefined): string {
    if (value === undefined) return 'X'
    // A Bits's segment is its value's, so a bigint parameter that becomes a Bits keeps its name
    if (value instanceof Bits) return this.nameSegment(value.value)
    if (typeof value === 'boolean') return String(value)
    if (typeof value === 'bigint' || (typeof value === 'number' && Number.isInteger(value))) {
      const n = BigInt(value)
      return n < 0n ? 'm' + (-n).toString() : n.toString()
    }
    // 1 to 16 letters, digits, '_' or '$'. A segment always follows '<ClassName>_', so it may start
    // with a digit and the name is still a legal SV identifier
    if (typeof value === 'string' && /^[A-Za-z0-9_$]{1,16}$/.test(value)) return value
    return this.nameHash(value)
  }

  // Adds `found`, names met below this module with their paths from it, to the name record of
  // this module and of every module above it. First checks each name against every one of those
  // records, so a call that throws records nothing
  private recordDefinitions (found: Array<{ key: string, item: Module | Interface, path: readonly string[] }>): void {
    // This module and each module above it, once each, with the path from it down to this module
    const holders: Array<{ holder: Module, prefix: string[] }> = []
    const climb = (m: Module, prefix: string[]): void => {
      if (holders.some(h => h.holder === m)) return
      holders.push({ holder: m, prefix })
      for (const { module, instance } of m.parents) climb(module, [instance, ...prefix])
    }
    climb(this, [])
    for (const { holder, prefix } of holders) {
      for (const { key, item, path } of found) {
        const earlier = holder.definitions.get(key)
        if (earlier === undefined || earlier.item === item) continue
        const where = (p: readonly string[]): string => [holder.name, ...p].join('.')
        const clash = Module.definitionClash(earlier.item, where(earlier.path), item, where([...prefix, ...path]), false)
        if (clash !== undefined) throw Error(clash)
      }
    }
    for (const { holder, prefix } of holders) {
      for (const { key, item, path } of found) {
        if (!holder.definitions.has(key)) holder.definitions.set(key, { item, path: [...prefix, ...path] })
      }
    }
  }

  // What the name check compares (#122): a module's or interface's class and its parameter
  // values, as canonical JSON, or for an imported module the file that declares it. `text` says
  // it in a message.
  private static definitionOf (item: Module | Interface): { cls: unknown, key: string, text: string, origin: Origin } {
    if (item instanceof Module && item.importedFrom !== undefined) {
      return { cls: Module, key: `imported from ${item.importedFrom}`, text: `a module imported from ${item.importedFrom}`, origin: item.origin }
    }
    // A `name` parameter is the name that both share, so it is left out. A module's params are
    // protected, so each branch reads its own
    const all: NamedParameters = item instanceof Module ? item.params : item.params
    const rest = Object.fromEntries(Object.entries(all).filter(([key]) => key !== 'name'))
    return { cls: item.constructor, key: canonicalJSON(rest), text: `${item.constructor.name} ${paramsText(rest)}`, origin: item.origin }
  }

  // The error for two objects, met at `aWhere` and `bWhere`, that share a name but aren't one
  // definition, or undefined if they are. At emission (`emitted`), two plain Module or Interface
  // objects, whose class and parameters don't describe them, are one only if their SV is the same,
  // apart from the comment that lists their parameters. Two interfaces must also use the same
  // types: at elaboration if a class built them, and at emission whatever built them, since a
  // plain Interface's types may be added after addInterface()
  private static definitionClash (a: Module | Interface, aWhere: string, b: Module | Interface, bWhere: string, emitted: boolean): string | undefined {
    const kind = a instanceof Module ? 'module' : 'interface'
    const name = a instanceof Module ? a.name : a.interfaceName()
    const da = Module.definitionOf(a)
    const db = Module.definitionOf(b)
    if (da.cls === db.cls && da.key === db.key) {
      // One name is written once, so it has noInterfacePorts everywhere or nowhere. The setting
      // isn't part of the name, and each object's is fixed once its ports are read, as
      // addSubmodule() does, so the check at elaboration is final
      if (a instanceof Module && b instanceof Module && a.blasted !== b.blasted) {
        const [on, off] = a.blasted ? [aWhere, bWhere] : [bWhere, aWhere]
        return `two modules named ${name} differ in noInterfacePorts: the one at ${on} has it and the one at ${off} doesn't. ` +
          'TSSV writes a module once per name, and the setting is not part of the name, so a module has it everywhere or nowhere ' +
          '(types-and-blasted-ports spec §7.4)'
      }
      if (a instanceof Interface && b instanceof Interface && (emitted || da.cls !== Interface)) {
        const ta = typeDefinitions(a)
        const tb = typeDefinitions(b)
        const i = ta.findIndex((t, k) => t !== tb[k])
        const at = i >= 0 ? i : (ta.length !== tb.length ? Math.min(ta.length, tb.length) : -1)
        if (at >= 0) {
          const short = (t: string | undefined): string => t === undefined ? 'nothing' : t.length <= 100 ? t : `${t.slice(0, 100)}...`
          return `two different interfaces are named ${name}: the ${a.constructor.name} objects at ${aWhere} and ${bWhere} have the same ` +
            `parameter values but use different types, ${short(ta[at])} and ${short(tb[at])}. TSSV writes one package per interface name, ` +
            'so two interfaces with one name must use the same types (doc/framework/concepts.md §2)'
        }
      }
      if (!emitted) return undefined
      if (a instanceof Module && b instanceof Module) {
        if (da.cls !== Module || a.importedFrom !== undefined || withoutParameterComment(a.moduleSystemVerilog(false)) === withoutParameterComment(b.moduleSystemVerilog(false))) return undefined
      } else if (a instanceof Interface && b instanceof Interface) {
        if (da.cls !== Interface || withoutParameterComment(interfaceSystemVerilog(a)) === withoutParameterComment(interfaceSystemVerilog(b))) return undefined
      }
      const plain = kind === 'module' ? 'Module' : 'Interface'
      return `two different ${kind}s are named ${name}: the ${plain} objects at ${aWhere} and ${bWhere} write different SV. ` +
        `Two ${plain} objects built directly, not through a class, may share a name only if they write the same SV ` +
        '(doc/framework/concepts.md §2)'
    }
    // Two classes of one name: say where each is from, or, from one file, why they are two
    const sameClassName = da.cls !== db.cls && da.origin.className === db.origin.className
    const sameFile = sameClassName && da.origin.file === db.origin.file
    const from = (d: { origin: Origin }): string => sameClassName && !sameFile && d.origin.file !== undefined ? ` (${d.origin.file})` : ''
    const twins = sameFile
      ? ` These are two classes, both named ${da.origin.className}${da.origin.file !== undefined ? ` in ${da.origin.file}` : ''}: ` +
        'two declarations of one name, or one declared inside a function or a loop, which is a new class each time it runs.'
      : ''
    const imported = (a instanceof Module && a.importedFrom !== undefined) || (b instanceof Module && b.importedFrom !== undefined)
    const rule = imported
      ? 'An imported module is one definition with another only if one file, by its real path, declares both, and it can\'t share ' +
        'its name with a TSSV module (doc/framework/concepts.md §2)'
      : `Two ${kind}s in one design may share a name only if they are the same class with the same parameter values ` +
        '(doc/framework/concepts.md §2)'
    return `two different ${kind}s are named ${name}: ${da.text}${from(da)} at ${aWhere}, and ${db.text}${from(db)} at ${bWhere}.${twins} ${rule}`
  }

  /** @internal */
  protected bigintToSigName (value: bigint, isSigned?: boolean, width?: number): string {
    if (isSigned === undefined) {
      isSigned = (value < 0n)
    }
    if (width === undefined) {
      width = this.bitWidth(value, isSigned)
    }
    if (width < this.bitWidth(value, isSigned)) {
      throw Error(`${width} is not enougn bits to hold value ${value}`)
    }
    const absVal = (value < 0n) ? `m${-value.toString()}` : value.toString()
    return `const_w${width}${isSigned ? 's' : 'u'}${absVal}`
  }

  /** @internal */
  // we do not call the caller, we just grab the name for an error message
  // so the explicit anys are fine
  // eslint-disable-next-line  @typescript-eslint/no-explicit-any
  protected findSignal (sig: Sig | string | bigint, throwOnFalse: boolean = false, caller: ((...args: any[]) => any) | string | null = null, throwOnArray?: boolean): Signal | IOSignal {
    const sigString = (typeof sig === 'bigint') ? this.bigintToSigName(sig) : sig.toString()
    const thisSig = this.IOs[sigString] || this.signals[sigString]
    const callerName = typeof caller === 'function' ? `${caller.name}()` : caller ?? undefined

    if (thisSig && this.IOs[sigString] === undefined) {
      this.checkVisible(`signal ${sigString}`, this.signalViews.get(sigString), callerName)
    }

    if (!thisSig) {
      const sigParts = sigString.split('.')
      if (sigParts.length === 2) {
        const [interfaceName, signalName] = sigParts
        const interfaceObj = this.interfaces[interfaceName]

        if (interfaceObj) {
          const interfaceSignal = interfaceObj.signals[signalName]
          if (interfaceSignal) {
            this.checkVisible(`interface ${interfaceName}`, this.interfaceViews.get(interfaceName), callerName)
            return interfaceSignal
          }
        }
      }
      const selected = sigParts.length > 1 ? this.memberSelect(sigParts, callerName) : undefined
      if (selected !== undefined && typeof selected !== 'string') return selected

      if (throwOnFalse) {
        let errString = ''
        if (typeof caller === 'function') {
          errString = `${sig.toString()} signal not found in ${caller.name}()`
        } else if (caller !== null) {
          errString = `${caller.toString()}: ${sig.toString()} signal not found`
        }
        throw Error(selected === undefined ? errString : `${errString}: ${selected}`)
      }
    }

    if (throwOnArray && thisSig.isArray) {
      let errString = ''
      if (typeof caller === 'function') {
        errString = `${sig.toString()} array signal used as normal signal in ${caller.name}()`
      } else if (caller !== null) {
        errString = `${caller.toString()}: ${sig.toString()} array signal used as normal signal`
      }
      throw Error(errString)
    }
    return thisSig
  }

  /**
   * A member select through a signal of an interface's type: `<signal>.<field>...`, through a port
   * or signal of the module, or `<interface>.<signal>.<field>...`, through a signal of one of its
   * interfaces, as `word.head.kind` or `bus.word.head.kind` (types-and-blasted-ports spec §5.1).
   * @param parts the name, split at its dots
   * @param callerName the builder that looks it up, for the view check's message
   * @returns the field as a signal: its type if it has one, else its width and sign, and as a
   * constant if the signal is one, so that nothing can drive it; or why the name, which goes
   * through a typed signal, names no field; or undefined if it goes through none
   */
  private memberSelect (parts: string[], callerName: string | undefined): Signal | string | undefined {
    let base: Signal | IOSignal | undefined = this.IOs[parts[0]] ?? this.signals[parts[0]]
    let path = parts.slice(1)
    if (base !== undefined) {
      if (this.IOs[parts[0]] === undefined) this.checkVisible(`signal ${parts[0]}`, this.signalViews.get(parts[0]), callerName)
    } else if (parts.length > 2 && this.interfaces[parts[0]]?.signals[parts[1]] !== undefined) {
      base = this.interfaces[parts[0]].signals[parts[1]]
      path = parts.slice(2)
      this.checkVisible(`interface ${parts[0]}`, this.interfaceViews.get(parts[0]), callerName)
    }
    if (base === undefined || !(base.type instanceof SVType)) return undefined
    if (base.isArray !== undefined) return 'a member select through an array is not supported'
    try {
      const { field, range } = base.type.member(path.join('.'))
      const selected: Signal = field.type !== undefined ? { type: field.type } : { width: field.width ?? 1, isSigned: field.isSigned }
      const value: unknown = (base as Signal).value
      if (typeof value !== 'bigint') return selected
      const bits = (value >> BigInt(range.lsb)) & ((1n << BigInt(range.msb - range.lsb + 1)) - 1n)
      return { ...selected, type: field.type ?? 'const logic', value: bits }
    } catch (e) {
      return (e as Error).message
    }
  }

  /**
     * add a signal to the SystemVerilog module
     *
     * @remarks
     * The signal is declared in the module body, `logic [width-1:0] name;` by default, with
     * `signed`, its array range and its attributes if it has them. A builder that drives a `wire`
     * or untyped signal from an always block or a register turns it into `logic`.
     * @param name name of the signal
     * @param signal parameters of the signal: `{}` for a 1-bit `logic`
     * @returns signal that can be passed to other add* functions to make connections
     * @throws `<name> signal already exists` if the module already has a port, signal or
     * interface member of that name. Names are unique across a module's views: when a view holds
     * either declaration, the error says so
     * @example A signed internal signal
     * {@includeCode ../../doc-examples/core/addSignal.ts#example}
     *
     * The SystemVerilog it emits:
     *
     * {@includeCode ../../../doc/examples/core/addSignal/SignalExample.sv}
     * @group Signals and ports
     */
  addSignal (name: string, signal: Signal): Sig {
    // Names are unique across every view, so this looks a name up without the view check
    const [ifName, member] = name.split('.')
    if (this.IOs[name] || this.signals[name] || (member !== undefined && this.interfaces[ifName]?.signals[member])) {
      throw this.duplicateName(`${name} signal already exists`, this.signalViews.get(name) ?? (member !== undefined ? this.interfaceViews.get(ifName) : undefined))
    }
    this.signals[name] = signal
    this.tagSignal(name)
    return new Sig(name)
  }

  /**
     * add a DFF register(can be multi-bit) to the d input. `resetVal` must be a bigint constant
     * (SV guide SEQ-6). Emission checks the `always_ff` block the register goes in,
     * as it checks every always block, so `reset` must be the same kind (`isReset`) as every other
     * reset in the module (RST-2). A register with no `reset`, or a sync one, needs a reset waiver
     * ({@link addResetWaiver}, RST-5).
     *
     * @remarks
     * Registers that share the same clock, reset and enable are merged into one `always_ff`
     * block. The reset's `isReset` metadata sets its polarity, and whether it is in the event
     * control:
     *
     * | `isReset` | Event control | Reset condition |
     * |---|---|---|
     * | `'lowasync'` | `posedge clk or negedge rst_b` | `!rst_b` |
     * | `'highasync'` | `posedge clk or posedge rst` | `rst` |
     * | `'lowsync'` | `posedge clk` | `!rst_b` |
     * | `'highsync'` | `posedge clk` | `rst` |
     *
     * The clock's edge comes from its `isClock`. A `q` that is a `wire` or has no type becomes
     * `logic`. A typed `q` keeps its type (types-and-blasted-ports spec §4.4): an enum `q` resets
     * to the member whose value `resetVal` is, written by its full name, such as
     * `PacketBus_d8::READ`, or for a module's own type its bare name, and a struct or union `q`
     * resets only to 0. A signal `d` of a typed `q` has `q`'s type; a typed `d` into a plain `q` is
     * taken as its bits.
     * `doc/framework/concepts.md` §6 has how the blocks are built.
     * @param io the input/output of the register. With a reset, q resets to `resetVal` (default 0),
     * written as `'0`, or as a literal sized to q, or for a typed q as above. Without `q`, the
     * register is `<d>_q`, of `d`'s type or width
     * @returns return the q output signal
     * @throws `<signal> signal not found in addRegister()` for a `d`, `q`, `clk` or `reset` the
     * module doesn't have, or `<signal> array signal used as normal signal in addRegister()` for an array
     * @throws `<d>_q signal already exists` if `q` is omitted and `<d>_q` exists
     * @throws `addRegister(...) auto q naming only allowed when d is a simple signal, not an
     * expression` if `q` is omitted and `d` is an `Expr`
     * @throws `<q> is unsupported signal type <type>` for a `q` that isn't `logic`, `reg`, `wire`,
     * untyped or typed, or `<module>.<q>: a signal can't have type 'enum'; ...` for one given that
     * type past the type check
     * @throws `addRegister(<q>): <d> is <a type or a plain signal>, not of <q>'s type <type>` for a
     * signal `d` of a typed `q` that doesn't have `q`'s type
     * @throws `addRegister(<q>): <value> is no member of <type>; ...` for an enum `q` whose
     * `resetVal` no member has, or `addRegister(<q>): a signal of type <type> takes only 0, ...`
     * for a struct or union `q` with a `resetVal` that isn't 0
     * @throws `<clk> is not a clock signal` or `<reset> is not a reset signal` for a `clk` without
     * `isClock` or a `reset` without `isReset`
     * @throws `addRegister(<q>): resetVal must be a bigint constant ...` for a `resetVal` that isn't a bigint
     * @example An 8-bit register with an enable and an active-low asynchronous reset
     * {@includeCode ../../doc-examples/core/addRegister.ts#example}
     *
     * The SystemVerilog it emits:
     *
     * {@includeCode ../../../doc/examples/core/addRegister/RegisterExample.sv}
     * @group Registers
     */
  addRegister (io: RegisterIO): Sig {
    let qName: string | Sig | undefined = io.q
    if ((typeof io.d === 'string') || (io.d.type === 'Sig')) {
      const dSig = this.findSignal(io.d, true, this.addRegister, true)
      if (io.q === undefined) {
        qName = legalName(`${io.d.toString()}_q`)
        if (this.signals[qName] || this.IOs[qName]) throw this.duplicateName(`${qName} signal already exists`, this.signalViews.get(qName))
        // q describes a different net from d, so it doesn't inherit d's attributes, nor a
        // constant's value. A typed d's q keeps its type
        const { attributes: _dAttributes, value: _dValue, ...dDef } = dSig as Signal
        this.signals[qName] = dSig.type instanceof SVType ? dDef : { ...dDef, type: 'logic' }
        this.tagSignal(qName)
      }
    }
    if (io.q) {
      const qSig = this.findSignal(io.q, true, this.addRegister, true)
      if (qSig.type instanceof SVType && !isConstant(qSig)) {
        // A typed q keeps its type (types-and-blasted-ports spec §4.4), and a signal d must have it
        const qType = qSig.type
        if ((typeof io.d === 'string') || (io.d.type === 'Sig')) {
          const dSig = this.findSignal(io.d, true, this.addRegister, true)
          if (!(dSig.type instanceof SVType) || dSig.type.qualifiedName() !== qType.qualifiedName()) {
            const what = dSig.type instanceof SVType ? `of type ${dSig.type.qualifiedName()}` : `a plain ${sigWidth(dSig)}-bit signal`
            throw Error(`addRegister(${io.q.toString()}): ${io.d.toString()} is ${what}, not of ${io.q.toString()}'s type ${qType.qualifiedName()}`)
          }
        }
      } else {
        switch (qSig.type) {
          case undefined:
          case 'wire':
            qSig.type = 'logic'
            break
          case 'reg':
          case 'logic':
            break
          default:
            throw Error(`${io.q.toString()} is unsupported signal type ${typeText(`${this.name}.${io.q.toString()}`, qSig)}`)
        }
      }
      qName = io.q
    }
    if (qName === undefined) {
      throw Error(`addRegister(${JSON.stringify(io)}) auto q naming only allowed when d is a simple signal, not an expression`)
    }
    const d = io.d.toString()
    const clkSig = this.findSignal(io.clk, true, this.addRegister, true)
    if (!clkSig.isClock) throw Error(`${io.clk.toString()} is not a clock signal`)
    // The type says resetVal is a bigint; this catches a signal passed from JavaScript, or cast
    const resetVal: unknown = io.resetVal
    if (resetVal !== undefined && typeof resetVal !== 'bigint') {
      throw Error(`addRegister(${qName.toString()}): resetVal must be a bigint constant (SEQ-6: reset values must be constants)`)
    }
    // A typed q's reset value must be one its type takes: checked here, so the error is the call's
    const qType = this.findSignal(qName, false)?.type
    if (qType instanceof SVType && io.reset !== undefined) typedValue(`addRegister(${qName.toString()})`, qType, io.resetVal ?? 0n)
    let resetSensitivity = ''
    let resetCondition = '#NONE#'
    if (io.reset) {
      const rstSig = this.findSignal(io.reset, true, this.addRegister, true)
      if (!rstSig.isReset) throw Error(`${io.reset.toString()} is not a reset signal`)
      switch (rstSig.isReset) {
        case 'highasync' :
          resetSensitivity = ` or posedge ${io.reset.toString()}`
          resetCondition = `${io.reset.toString()}`
          break
        case 'lowasync' :
          resetSensitivity = ` or negedge ${io.reset.toString()}`
          resetCondition = `!${io.reset.toString()}`
          break
        case 'lowsync' :
          resetCondition = `!${io.reset.toString()}`
          break
        case 'highsync' :
          resetCondition = `${io.reset.toString()}`
          break
        default:
      }
    }
    const sensitivityList = `@( ${clkSig.isClock} ${io.clk.toString()} ${resetSensitivity} )`
    let enableExpr = '#NONE#'
    if (io.en !== undefined) {
      enableExpr = io.en.toString()
    }
    // console.log(`d: ${d}`)
    // console.log(`sensitivity: ${sensitivityList}`)
    if (!this.registerBlocks[sensitivityList]) {
      this.registerBlocks[sensitivityList] = {}
    }
    if (!this.registerBlocks[sensitivityList][resetCondition]) {
      this.registerBlocks[sensitivityList][resetCondition] = {}
    }
    if (!this.registerBlocks[sensitivityList][resetCondition][enableExpr]) {
      this.registerBlocks[sensitivityList][resetCondition][enableExpr] = {}
    }
    this.registerBlocks[sensitivityList][resetCondition][enableExpr][qName.toString()] = { d, resetVal: io.resetVal }
    if (typeof qName === 'string') {
      return new Sig(qName)
    }
    return qName
  }

  /**
   * Lets one flop go without an async reset (SV guide RST-5). Every flop needs one, except a flop a
   * waiver names: a memory, or a datapath register that's always written before it's read and that
   * no control state depends on (RST-3). A flop reset only by a sync reset needs a waiver too.
   * {@link Module.writeSystemVerilogFiles} checks each module's flops, and throws for a flop with no
   * async reset that no waiver names, and for a waiver that names no such flop. So declare a waiver
   * only in the configurations that create its register, for instance in the loop that builds it.
   * The module's SV lists its waivers in a comment block after its port contracts.
   *
   * `register` names the register as the SV writes it: a variable, or a member of an interface or
   * struct (`bus.DATA_RD`), without index or part selects (`mem` covers `mem[addr]`). A waiver for
   * a variable covers its members. It needn't be in the module's signal table, so it can name a
   * variable that raw SV declares.
   * @param register the flop that needs no async reset
   * @param reason why it needs none, such as `'memory'` or `'RST-3: datapath, read only while
   * valid_q is set'`
   * @throws `<module>: reset waiver for <register> needs a reason, on one line` for an empty
   * reason, or one with a line break
   * @throws `<module>: reset waiver for <register>: name a variable, or a member of one, such as
   * q or bus.data` for any other register name
   * @throws `<module>: reset waiver for <register> is already declared` for a waiver declared twice
   * @example A memory and its registered read data, with no reset port
   * {@includeCode ../../doc-examples/core/addResetWaiver.ts#example}
   *
   * The SystemVerilog it emits:
   *
   * {@includeCode ../../../doc/examples/core/addResetWaiver/ResetWaiverExample.sv}
   * @group Registers
   */
  addResetWaiver (register: string | Sig, reason: string): void {
    const name = register.toString()
    // the reason is printed in a one-line SV comment
    if (reason.trim() === '' || /[\r\n]/.test(reason)) throw Error(`${this.name}: reset waiver for ${name} needs a reason, on one line`)
    // A variable and its member selects: q, bus.DATA_RD, s.f.g
    if (!/^[A-Za-z_][\w$]*(\.[A-Za-z_][\w$]*)*$/.test(name)) {
      throw Error(`${this.name}: reset waiver for ${name}: name a variable, or a member of one, such as q or bus.data`)
    }
    if (this.waivers.some(w => w.register === name)) throw Error(`${this.name}: reset waiver for ${name} is already declared`)
    this.waivers.push({ register: name, reason })
    if (this.currentView !== undefined) this.waiverViews.set(name, this.currentView)
  }

  /**
   * The reset waivers this module declares ({@link addResetWaiver}), in the order declared, as copies
   * @group Registers
   */
  get resetWaivers (): readonly ResetWaiver[] {
    return this.waivers.map(w => ({ ...w }))
  }

  /**
     * get the number of bits need to represent an integer value
     * @param a the value to determine the bit width of
     * @param isSigned whether the value should be treated as a signed number
     * @returns the minimum bit width needed to represent the value. Signed, or for a negative
     * value, that includes a sign bit
     * @example
     * ```typescript
     * this.bitWidth(255)       // 8
     * this.bitWidth(128, true) // 9: a sign bit too
     * this.bitWidth(-8)        // 4
     * ```
     * @group Output and utilities
     */
  bitWidth (a: number | bigint, isSigned: boolean = false): number {
    return (Math.ceil(Math.log2(Math.abs(Number(a)) + Number(a >= 0)) + Number(isSigned || (a < 0))))
  }

  /**
     * add a rounding operation to scale down and reduce the bit width of a signal: `out` is
     * `in / 2^rShift`, rounded as `roundMode` says.
     * @remarks
     * | `roundMode` | Rounds |
     * |---|---|
     * | `'rp'` (default) | half up, toward positive infinity |
     * | `'rm'` | down, toward negative infinity (floor): the shift alone |
     * | `'rz'` | toward zero; for an unsigned `in`, the same as `'rm'` |
     * | `'rn'` | half to even |
     * | `'rna'` | half away from zero; for an unsigned `in`, the same as `'rp'` |
     *
     * @param io the input/output signals of the round operation. `in` and `out` must have the same
     * signedness. `rShift` determines the number of LSBs to round away. It can be either a literal
     * constant, from 0 to `in`'s width minus 1, or a variable shift: an unsigned signal whose value
     * stays in that range. When using a variable shift, care should be taken to minimize the
     * number of bits to minimize the impact on the timing path of the resulting logic.
     * Every mode but `rm` adds a bias before the shift. The sum is a signal named `<out>_biased`,
     * one bit wider than `in`, so it can't overflow. A result that doesn't fit `out` keeps its
     * low bits: `out` needs `in`'s width minus `rShift`, plus one bit, to hold every result.
     * @param roundMode determines the type of rounding to apply: `rp` rounds half up (towards
     * +∞), `rm` rounds down, `rz` rounds towards zero, `rn` rounds half to even, and `rna`
     * rounds half away from zero
     * @param io.in the signal to round; it must exist
     * @param io.out the signal that takes the result; it must exist, with `in`'s signedness. Declare
     * it before the call
     * @param io.rShift the number of bits to shift right: a number, or the name or `Sig` of an
     * unsigned signal
     * @returns the signal of the rounded result
     * @throws `<signal> signal not found in addRound()` for an `in`, `out` or `rShift` signal the
     * module doesn't have, or `<signal> array signal used as normal signal in addRound()` for an array
     * @throws `sign mode must match <in>, <out>` if `in` and `out` differ in signedness
     * @throws `roundMode not found` for a mode not in the table
     * @throws `addRound: rShift <n> must be an integer from 0 to <width - 1>` for a constant shift out of range
     * @throws `right shift signal <rShift> must be unsigned` for a signed shift signal
     * @throws `<out>_biased signal already exists` if the bias signal's name is taken
     * @throws `addRound(<out>): <out> is an enum, ...` or `addRound(<out>): <out> is a constant, ...`
     * for an `out` that takes no rounded value
     * @example Round a 16-bit sum to 9 bits, dropping 8 bits, half to even
     * {@includeCode ../../doc-examples/core/addRound.ts#example}
     *
     * The SystemVerilog it emits:
     *
     * {@includeCode ../../../doc/examples/core/addRound/RoundExample.sv}
     * @group Arithmetic
     */
  addRound (io: {
    in: string | Sig
    out: string | Sig
    rShift: string | Sig | number
  }, roundMode: 'rp' | 'rm' | 'rz' | 'rn' | 'rna' = 'rp'): Sig {
    const inSig = this.findSignal(io.in, true, this.addRound, true)
    const outSig = this.findSignal(io.out, true, this.addRound, true)
    this.checkResult('addRound', io.out.toString(), outSig)
    if (inSig.isSigned !== outSig.isSigned) throw Error(`sign mode must match ${io.in.toString()}, ${io.out.toString()}`)
    if (!['rp', 'rm', 'rz', 'rn', 'rna'].includes(roundMode)) throw Error('roundMode not found')
    const inName = io.in.toString()
    const outName = io.out.toString()
    const inWidth = sigWidth(inSig)
    const outWidth = sigWidth(outSig)
    const signed = inSig.isSigned === true
    const shr = signed ? '>>>' : '>>' // WIDTH-5
    const shl = signed ? '<<<' : '<<'
    // The result, cast to out's width where it differs (WIDTH-3, WIDTH-7)
    const toOut = (expr: string, exprWidth: number): string => exprWidth === outWidth ? expr : `${outWidth}'(${expr})`

    let shift: string
    let shiftWidth = 0
    if (typeof io.rShift === 'number') {
      if (!Number.isInteger(io.rShift) || io.rShift < 0 || io.rShift >= inWidth) {
        throw Error(`addRound: rShift ${io.rShift} must be an integer from 0 to ${inWidth - 1}`)
      }
      if (io.rShift === 0) {
        this.body += `   assign ${outName} = ${toOut(inName, inWidth)};\n`
        return typeof io.out === 'string' ? new Sig(io.out) : io.out
      }
      shift = `${io.rShift}`
    } else {
      const rShiftSig = this.findSignal(io.rShift, true, this.addRound, true)
      if (rShiftSig.isSigned) throw Error(`right shift signal ${io.rShift.toString()} must be unsigned`)
      shift = io.rShift.toString()
      shiftWidth = sigWidth(rShiftSig)
    }

    if (roundMode === 'rm' || (roundMode === 'rz' && !signed)) {
      // round down: the shift alone
      this.body += `   assign ${outName} = ${toOut(`${inName} ${shr} ${shift}`, inWidth)};\n`
    } else {
      // Add a bias, then shift. The sum gets one more bit than in, so it can't overflow, and
      // a named signal (WIDTH-6). With 2^s the weight of the shifted-out bits, half = 2^(s-1):
      //   rp:  half                         round half up
      //   rz:  in < 0 ? 2^s - 1 : 0         round towards zero
      //   rna: in < 0 ? half - 1 : half     round half away from zero
      //   rn:  in[s] ? half : half - 1      round half to even
      const w = inWidth + 1
      const lit = (v: bigint | number): string => `${w}'${signed ? 's' : ''}d${v}`
      const negative = `${inName}[${inWidth - 1}]`
      let ones: string // 2^s - 1
      let half: string
      let halfLess1: string
      if (shiftWidth === 0) {
        const s = BigInt(shift)
        ones = lit((1n << s) - 1n)
        half = lit(1n << (s - 1n))
        halfLess1 = lit((1n << (s - 1n)) - 1n)
      } else {
        // For a variable s, from 2^s; half and half - 1 are both 0 when s is 0
        const pow = `(${lit(1)} ${shl} ${shift})`
        ones = `(${pow} - ${lit(1)})`
        half = `(${pow} ${shr} 1)`
        halfLess1 = `(${ones} ${shr} 1)`
      }
      const bias = {
        rp: half,
        rz: `${negative} ? ${ones} : ${lit(0)}`,
        rna: signed ? `${negative} ? ${halfLess1} : ${half}` : half,
        rn: `${inName}[${shift}] ? ${half} : ${halfLess1}`
      }[roundMode]
      const biased = this.addSignal(`${outName.replace(/\W/g, '_')}_biased`, { width: w, isSigned: signed })
      this.body += `   assign ${biased.toString()} = ${w}'(${inName}) + (${bias});\n`
      this.body += `   assign ${outName} = ${toOut(`${biased.toString()} ${shr} ${shift}`, w)};\n`
    }
    if (typeof io.out === 'string') {
      return new Sig(io.out)
    }
    return io.out
  }

  /**
     * add a Saturate operation to limit the bit width of a signal without overflow
     * @remarks
     * | `satMode` | For an `n`-bit `out` |
     * |---|---|
     * | `'simple'` (default) | clamps to `[-2^(n-1), 2^(n-1) - 1]` if signed, `[0, 2^n - 1]` if unsigned |
     * | `'balanced'` | clamps a signed `in` to `[-(2^(n-1) - 1), 2^(n-1) - 1]`, the same magnitude both ways; an unsigned one as `'simple'` does |
     * | `'none'` | no clamp: an unsigned `in` keeps its low `n` bits; a signed `in` out of range keeps its sign and its low `n - 1` bits |
     *
     * @param io the input and output signals of the saturation operation. They must have the same
     * signedness. An `out` at least as wide as `in` gets `in` extended, except that `balanced`
     * still clamps a signed `in` of the same width.
     * @param satMode determines the behavior of the saturation. `simple` clamps `in` to `out`'s
     * range. `balanced` clamps a signed `in` to a range symmetric about zero, from
     * `-(2^(n-1) - 1)` to `2^(n-1) - 1` for an `n`-bit `out`; for an unsigned `in` it's `simple`.
     * `none` doesn't clamp: an unsigned `in` keeps its low bits, and a signed `in` out of range
     * keeps its sign and its low `n - 1` bits.
     * @param io.in the signal to saturate; it must exist
     * @param io.out the signal that takes the result; it must exist, with `in`'s signedness.
     * Declare it before the call, at the width to saturate to
     * @returns signal of the result of the saturation
     * @throws `<signal> signal not found in addSaturate()` for an `in` or `out` the module doesn't
     * have, or `<signal> array signal used as normal signal in addSaturate()` for an array
     * @throws `sign mode must match <in>, <out>` if `in` and `out` differ in signedness
     * @throws `addSaturate(<out>): <out> is an enum, ...` or `addSaturate(<out>): <out> is a
     * constant, ...` for an `out` that takes no saturated value
     * @example Saturate a signed 12-bit value to 8 bits
     * {@includeCode ../../doc-examples/core/addSaturate.ts#example}
     *
     * The SystemVerilog it emits:
     *
     * {@includeCode ../../../doc/examples/core/addSaturate/SaturateExample.sv}
     * @group Arithmetic
     */
  addSaturate (io: {
    in: string | Sig
    out: string | Sig
  }, satMode: 'simple' | 'balanced' | 'none' = 'simple'): Sig {
    const inSig = this.findSignal(io.in, true, this.addSaturate, true)
    const outSig = this.findSignal(io.out, true, this.addSaturate, true)
    this.checkResult('addSaturate', io.out.toString(), outSig)
    if (inSig.isSigned !== outSig.isSigned) throw Error(`sign mode must match ${io.in.toString()}, ${io.out.toString()}`)
    const inName = io.in.toString()
    const outName = io.out.toString()
    const inWidth = sigWidth(inSig)
    const outWidth = sigWidth(outSig)
    // in at out's width: extended (WIDTH-3) or truncated (WIDTH-7)
    const fit = inWidth === outWidth ? inName : `${outWidth}'(${inName})`
    let expr: string
    if (inSig.isSigned) {
      const lit = (v: bigint, w: number): string => `${v < 0n ? '-' : ''}${w}'sd${v < 0n ? -v : v}`
      const max = (1n << BigInt(outWidth - 1)) - 1n
      const min = (satMode === 'balanced') ? -max : -max - 1n
      // in can pass max or min only if it's wider than out, or, for balanced, as wide
      const canPassMax = inWidth > outWidth
      const canPassMin = inWidth > outWidth || (satMode === 'balanced' && inWidth === outWidth)
      const aboveMax = `${inName} > ${lit(max, inWidth)}`
      const belowMin = `${inName} < ${lit(min, inWidth)}`
      if (satMode === 'none') {
        // keep the sign, and wrap the rest
        const low = outWidth > 1 ? `, ${inName}[${outWidth - 2}:0]` : ''
        expr = canPassMax ? `(${aboveMax}) ? $signed({1'b0${low}}) : (${belowMin}) ? $signed({1'b1${low}}) : ${fit}` : fit
      } else {
        expr = `${canPassMax ? `(${aboveMax}) ? ${lit(max, outWidth)} : ` : ''}${canPassMin ? `(${belowMin}) ? ${lit(min, outWidth)} : ` : ''}${fit}`
      }
    } else {
      const max = (1n << BigInt(outWidth)) - 1n
      if (inWidth <= outWidth) {
        expr = fit
      } else if (satMode === 'none') {
        expr = `${inName}[${outWidth - 1}:0]`
      } else {
        expr = `(${inName} > ${inWidth}'d${max}) ? ${outWidth}'d${max} : ${fit}`
      }
    }
    this.body += `   assign ${outName} = ${expr};\n`
    if (typeof io.out === 'string') {
      return new Sig(io.out)
    }
    return io.out
  }

  /**
   * Add an `always_ff` block. The builder writes the header, `always_ff @(<clock edge> <clk> or
   * <reset edge> <reset>)`, from `clk` and `reset`; a body that has its own header must match it.
   * {@link writeSystemVerilogFiles} checks the block against the SV guide, as it checks every always
   * block in the module: COMB-2, SEQ-1, SEQ-4, SEQ-5, SEQ-6 and RST-2 apply to this one.
   * @param io the block's clock, its reset if it has one, and the signals it assigns, which
   * become `logic`
   * @param io.clk the clock; it must carry `isClock`, whose edge the header uses
   * @param io.reset the reset; it must carry `isReset`. An asynchronous one joins the event
   * control on its active edge; a synchronous one doesn't, and the body tests it
   * @param io.outputs the signals the block assigns: each must exist, and one that is a `wire` or
   * untyped becomes `logic`. One of an interface's type keeps it
   * @param body the block's statements, usually `begin : <name> ... end`. If it holds
   * `always_ff`, the builder adds no header, and the body's must name the clock edge and the
   * reset edge
   * @throws `<output> signal not found in addSequentialAlways()` for an output the module doesn't have
   * @throws `<output> is unsupported signal type <type>` for an output that isn't `logic`, `reg`,
   * `wire`, untyped or of an interface's type
   * @throws `<signal> signal not found in addRegister()` for a `clk` or `reset` the module doesn't
   * have (the message names `addRegister`), or `<signal> array signal used as normal signal in addRegister()`
   * @throws `<clk> is not a clock signal` or `<reset> is not a reset signal` for a `clk` without
   * `isClock` or a `reset` without `isReset`
   * @throws `Sensitivity mismatch: <event control> : <body>` if the body's own header doesn't name the
   * clock and reset edges
   * @example A counter with an active-low asynchronous reset
   * {@includeCode ../../doc-examples/core/addSequentialAlways.ts#example}
   *
   * The SystemVerilog it emits:
   *
   * {@includeCode ../../../doc/examples/core/addSequentialAlways/SequentialAlwaysExample.sv}
   * @group Sequential logic
   */
  addSequentialAlways (
    io: {
      clk: string | Sig
      reset?: string | Sig
      outputs: Array<string | Sig>
    },
    body: string
  ): void {
    for (const output of io.outputs) {
      const thisSig = this.findSignal(output, true, this.addSequentialAlways)
      if (thisSig.type instanceof SVType && !isConstant(thisSig)) continue // a typed signal is already a variable
      switch (thisSig.type) {
        case undefined:
        case 'wire':
          thisSig.type = 'logic'
          break
        case 'reg':
        case 'logic':
          break
        default:
          throw Error(`${output.toString()} is unsupported signal type ${typeText(`${this.name}.${output.toString()}`, thisSig)}`)
      }
    }
    const clkSig = this.findSignal(io.clk, true, this.addRegister, true)
    if (!clkSig.isClock) throw Error(`${io.clk.toString()} is not a clock signal`)
    let resetSensitivity = ''
    if (io.reset) {
      const rstSig = this.findSignal(io.reset, true, this.addRegister, true)
      if (!rstSig.isReset) throw Error(`${io.reset.toString()} is not a reset signal`)
      switch (rstSig.isReset) {
        case 'highasync' :
          resetSensitivity = `or posedge ${io.reset.toString()}`
          break
        case 'lowasync' :
          resetSensitivity = `or negedge ${io.reset.toString()}`
          break
        default:
      }
    }
    const sensitivityList = `@( ${clkSig.isClock} ${io.clk.toString()} ${resetSensitivity} )`
    const header = body.includes('always_ff') ? '' : `always_ff ${sensitivityList}\n`
    if (header === '') {
      const clkSenseMatch = body.replace(/\s+/g, ' ').includes(`${clkSig.isClock} ${io.clk.toString()}`)
      const resetSenseMatch = (resetSensitivity === '') || body.replace(/\s+/g, ' ').includes(resetSensitivity)
      if (!clkSenseMatch || !resetSenseMatch) {
        throw Error(`Sensitivity mismatch: ${sensitivityList} : ${body}`)
      }
    }
    this.body += header + body
  }

  /**
   * Add a combinational block: `always_comb`, or, with `inputs`, the older `always @( ... )` form.
   * {@link writeSystemVerilogFiles} checks the block against the SV guide, as it checks every always
   * block in the module: COMB-2 and COMB-3 apply to this one.
   * @param io the signals the block assigns, which become `logic`; `inputs` gives a sensitivity
   * list instead of `always_comb`
   * @param io.inputs the sensitivity list, each of which must exist: the header is then
   * `always @( <a> or <b> ... )`. Without it, `always_comb`, which needs none
   * @param io.outputs the signals the block assigns: each must exist, and one that is a `wire` or
   * untyped becomes `logic`. One of an interface's type keeps it
   * @param body the block's statements, usually `begin : <name> ... end`. If it holds `always`,
   * the builder adds no header; the body's must then be `always @( ... )` over `inputs`
   * @throws `<signal> signal not found in addCombAlways()` for an input or output the module doesn't have
   * @throws `<output> is unsupported signal type <type>` for an output that isn't `logic`, `reg`,
   * `wire`, untyped or of an interface's type
   * @throws `Sensitivity mismatch: <list> : <body>` if the body has its own header and it doesn't
   * hold `@( <inputs> )`, or there are no `inputs`
   * @example An AND gate in an always_comb block
   * {@includeCode ../../doc-examples/core/addCombAlways.ts#example}
   *
   * The SystemVerilog it emits:
   *
   * {@includeCode ../../../doc/examples/core/addCombAlways/CombAlwaysExample.sv}
   * @group Combinational logic
   */
  addCombAlways (
    io: {
      inputs?: Array<string | Sig>
      outputs: Array<string | Sig>
    },
    body: string
  ): void {
    for (const output of io.outputs) {
      const thisSig = this.findSignal(output, true, this.addCombAlways)
      if (thisSig.type instanceof SVType && !isConstant(thisSig)) continue // a typed signal is already a variable
      switch (thisSig.type) {
        case undefined:
        case 'wire':
          thisSig.type = 'logic'
          break
        case 'reg':
        case 'logic':
          break
        default:
          throw Error(`${output.toString()} is unsupported signal type ${typeText(`${this.name}.${output.toString()}`, thisSig)}`)
      }
    }
    let sensitivityList: string | null = null
    if (io.inputs) {
      for (const input of io.inputs) {
        this.findSignal(input, true, this.addCombAlways)
      }
      sensitivityList = `@( ${io.inputs.join(' or ')} )`
    }
    const header = body.includes('always') ? '' : sensitivityList ? `always ${sensitivityList}\n` : 'always_comb\n'
    if (header === '' && !body.replace(/\s+/g, ' ').includes(`${sensitivityList}`)) {
      throw Error(`Sensitivity mismatch: ${sensitivityList} : ${body}`)
    }
    this.body += header + body
  }

  /**
   * Add an `always_latch` block, for a latch built by intent (TSSV guide BUILD-5).
   * {@link writeSystemVerilogFiles} checks the block against the SV guide, as it checks every always
   * block in the module: COMB-2 applies to this one.
   * @param io the signals the block assigns, which become `logic`; `inputs` gives a sensitivity
   * list instead of `always_latch`
   * @param io.inputs the sensitivity list, each of which must exist: the header is then
   * `always @( <a> or <b> ... )`. Without it, `always_latch`
   * @param io.outputs the signals the block assigns: each must exist, and one that is a `wire` or
   * untyped becomes `logic`. One of an interface's type keeps it
   * @param body the block's statements, usually `begin : <name> ... end`. If it holds `always`,
   * the builder adds no header; the body's must then be `always @( ... )` over `inputs`
   * @throws `<signal> signal not found in addLatchAlways()` for an input or output the module doesn't have
   * @throws `<output> is unsupported signal type <type>` for an output that isn't `logic`, `reg`,
   * `wire`, untyped or of an interface's type
   * @throws `Sensitivity mismatch: <list> : <body>` if the body has its own header and it doesn't
   * hold `@( <inputs> )`, or there are no `inputs`
   * @example A transparent-high latch
   * {@includeCode ../../doc-examples/core/addLatchAlways.ts#example}
   *
   * The SystemVerilog it emits:
   *
   * {@includeCode ../../../doc/examples/core/addLatchAlways/LatchAlwaysExample.sv}
   * @group Sequential logic
   */
  addLatchAlways (
    io: {
      inputs?: Array<string | Sig>
      outputs: Array<string | Sig>
    },
    body: string
  ): void {
    for (const output of io.outputs) {
      const thisSig = this.findSignal(output, true, this.addLatchAlways)
      if (thisSig.type instanceof SVType && !isConstant(thisSig)) continue // a typed signal is already a variable
      switch (thisSig.type) {
        case undefined:
        case 'wire':
          thisSig.type = 'logic'
          break
        case 'reg':
        case 'logic':
          break
        default:
          throw Error(`${output.toString()} is unsupported signal type ${typeText(`${this.name}.${output.toString()}`, thisSig)}`)
      }
    }
    let sensitivityList: string | null = null
    if (io.inputs) {
      for (const input of io.inputs) {
        this.findSignal(input, true, this.addLatchAlways)
      }
      sensitivityList = `@( ${io.inputs.join(' or ')} )`
    }
    const header = body.includes('always') ? '' : sensitivityList ? `always ${sensitivityList}\n` : 'always_latch\n'
    if (header === '' && !body.replace(/\s+/g, ' ').includes(`${sensitivityList}`)) {
      throw Error(`Sensitivity mismatch: ${sensitivityList} : ${body}`)
    }
    this.body += header + body
  }

  // Throws if `name`, the output of arithmetic builder `caller`, is a constant, or an enum: SV
  // assigns an enum only from its own type, so Verilator and slang reject the builder's plain result
  private checkResult (caller: string, name: string, sig: Signal | IOSignal): void {
    if (isConstant(sig)) throw Error(`${caller}(${name}): ${name} is a constant, so nothing can drive it`)
    if (sig.type instanceof Enum) {
      throw Error(`${caller}(${name}): ${name} is an enum, of type ${sig.type.qualifiedName()}, which takes no arithmetic result: ` +
        'use a plain signal, and cast it to the type with addAssign()')
    }
  }

  // legalName(name), for a builder that shares or redeclares the signal it makes when it makes the
  // same one again. `what` says what the signal is, such as `the sum of bus.len and 1`, and
  // `advice` how to avoid a clash. Throws if the name was made from other signals, as `bus.len`
  // and `bus_len` both give `ext_w4u_bus_len`, since the two would then share one signal
  private madeName (name: string, caller: string, what: string, advice: string): string {
    const legal = legalName(name)
    const other = this.madeNames.get(legal)
    if (other !== undefined && other.name !== name) throw Error(`${caller}: ${what} would be named ${legal}, the name of ${other.what}. ${advice}`)
    this.madeNames.set(legal, { name, what })
    return legal
  }

  /** @internal */
  protected addOperation (
    op: BinaryOp,
    io: OperationIO): Sig {
    const nameMap = {
      '*': {
        name: 'prod',
        autoWidth: (a: number, b: number) => { return a + b }
      },
      '-': {
        name: 'diff',
        autoWidth: (a: number, b: number) => { return Math.max(a, b) + 1 }
      },
      '+': {
        name: 'sum',
        autoWidth: (a: number, b: number) => { return Math.max(a, b) + 1 }
      },
      '&': {
        name: 'mask',
        autoWidth: (a: number, b: number) => { return Math.max(a, b) }
      },
      '|': {
        name: 'bitset',
        autoWidth: (a: number, b: number) => { return Math.max(a, b) }
      }
    }
    const caller = { '*': 'addMultiplier', '-': 'addSubtractor', '+': 'addAdder', '&': 'addOperation', '|': 'addOperation' }[op]
    // What the result is, for an error message
    const noun = { '*': 'product', '-': 'difference', '+': 'sum', '&': 'AND', '|': 'OR' }[op]
    // An operand is a signal or a literal. `auto` is its part of an auto-sized result's name.
    interface Operand { expr: string, literal?: bigint, width: number, signed: boolean, auto: string }
    const operand = (x: string | Sig | bigint): Operand => {
      if (typeof x === 'bigint') {
        const width = Math.max(1, this.bitWidth(x))
        // The names of auto-sized results come from how literals used to be written; keep them.
        const auto = (x < 0n ? `-${width}'d${-x}` : `${width + 1}'d${x}`).replace('-', 'm').replace("'", '')
        return { expr: '', literal: x, width, signed: x < 0n, auto }
      }
      const sig = this.findSignal(x, true, this.addOperation, true)
      return { expr: x.toString(), width: sigWidth(sig), signed: sig.isSigned === true, auto: x.toString() }
    }
    const a = operand(io.a)
    const b = operand(io.b)
    const signed = a.signed || b.signed
    // In a signed operation an unsigned operand gains a zero sign bit (WIDTH-4), so a sum or
    // difference needs one more bit. A product doesn't: the unsigned operand is never negative.
    const signedWidth = (x: Operand): number => (signed && !x.signed && op !== BinaryOp.MULTIPLY) ? x.width + 1 : x.width
    const naturalWidth = nameMap[op].autoWidth(signedWidth(a), signedWidth(b))

    let result: string | Sig
    let width: number
    if (io.result !== undefined) {
      const resultSig = this.findSignal(io.result, true, this.addOperation, true)
      this.checkResult(caller, io.result.toString(), resultSig)
      if (resultSig.isSigned === undefined && !(resultSig.type instanceof SVType)) {
        resultSig.isSigned = signed
      }
      if (signed && resultSig.type instanceof SVType) {
        throw Error(`${io.result.toString()} is of type ${resultSig.type.qualifiedName()}, which can't hold a signed result: ` +
          'use a plain signed signal, and cast it to the type with addAssign()')
      }
      if (signed && (!(resultSig.isSigned))) throw Error(`${io.result.toString()} must be signed`)
      width = sigWidth(resultSig)
      if (width < naturalWidth) console.warn(`${io.result.toString()} truncated output`)
      result = io.result
    } else {
      const text = (x: string | Sig | bigint): string => x.toString()
      result = this.madeName(`${nameMap[op].name}_${a.auto}x${b.auto}`, `${caller}()`, `the ${noun} of ${text(io.a)} and ${text(io.b)}`,
        'Give one of the two a result')
      width = naturalWidth
      // The same operation again in the same scope redeclares its result, as it always has; in
      // another scope, the declaration would move there, so it throws
      if (this.signals[result] !== undefined && this.signalViews.get(result) !== this.currentView) {
        throw this.duplicateName(`${result} signal already exists`, this.signalViews.get(result))
      }
      this.signals[result] = { type: 'logic', isSigned: signed, width }
      this.tagSignal(result)
    }

    // Plain `a op b`, with no operand cast to the result's width (WIDTH-3). In a signed
    // operation an unsigned signal is `$signed({1'b0, x})` (WIDTH-4). A literal is written at its
    // own width, with the operation's signedness and so, in a signed operation, a sign bit
    // (WIDTH-1). A negative literal is the negation of a signed literal that holds its magnitude
    // and a sign bit: -8 is `-5'sd8`. A result narrower than the natural width gets one outer
    // cast, which keeps its low bits (WIDTH-2).
    const term = (x: Operand): string => {
      if (x.literal === undefined) return (signed && !x.signed) ? `$signed({1'b0, ${x.expr}})` : x.expr
      const v = x.literal < 0n ? -x.literal : x.literal
      return `${x.literal < 0n ? '-' : ''}${Math.max(1, this.bitWidth(v, signed))}'${signed ? 's' : ''}d${v}`
    }
    const expr = `${term(a)} ${op} ${term(b)}`
    this.body += `   assign ${result.toString()} = ${width < naturalWidth ? `${width}'(${expr})` : expr};\n`
    if (typeof result === 'string') {
      return new Sig(result)
    }
    return result
  }

  /**
     * adds an arithmetic multiplier to the generated SystemVerilog module
     * @param io the input/output interface of the multiplier. `a` and `b` are signals or bigint
     * literals. If either is signed, or a negative literal, the product is signed, and an
     * unsigned signal is converted with `$signed({1'b0, x})`. The product is written plain,
     * `a * b`, with no operand casts. Without `result`, it's a new signal as wide as both
     * operands together, which holds every product. With `result`, it's computed at `result`'s
     * width; a narrower `result` gets one outer cast, `W'(a * b)`, which keeps the low bits, and
     * logs a warning. A literal is written at its own width, with a sign bit in a signed product.
     * A negative literal is negated: `a * -8n` gives `a * -5'sd8`.
     *
     * The rules are the SV guide's WIDTH-1 to WIDTH-4, and the same for {@link Module.addAdder} and
     * {@link Module.addSubtractor}, except the auto-sized width.
     * @returns the product result
     * @throws `<signal> signal not found in addOperation()` for an operand or `result` the module
     * doesn't have, or `<signal> array signal used as normal signal in addOperation()` for an array
     * @throws `<result> must be signed` for an unsigned `result` of a signed product, or `<result> is
     * of type <type>, which can't hold a signed result: ...` for a typed one
     * @throws `addMultiplier(<result>): <result> is an enum, ...` or `addMultiplier(<result>): <result> is a
     * constant, ...` for a `result` that takes no product
     * @throws `addMultiplier(): the product of <a> and <b> would be named <name>, the name of the product of
     * <c> and <d>. Give one of the two a result` if, without `result`, two operations on different
     * signals, such as `bus.len` and `bus_len`, would share one name
     * @example A signed 8-bit by unsigned 4-bit product
     * {@includeCode ../../doc-examples/core/addMultiplier.ts#example}
     *
     * The SystemVerilog it emits:
     *
     * {@includeCode ../../../doc/examples/core/addMultiplier/MultiplierExample.sv}
     * @group Arithmetic
     */
  addMultiplier (io: OperationIO): Sig {
    return this.addOperation(BinaryOp.MULTIPLY, io)
  }

  /**
     * adds an arithmetic adder to the generated SystemVerilog module
     * @param io the input/output interface of the adder. `a` and `b` are signals or bigint
     * literals. If either is signed, or a negative literal, the sum is signed, and an unsigned
     * signal is converted with `$signed({1'b0, x})`, which adds a bit. The sum is written plain,
     * `a + b`, with no operand casts. Without `result`, it's a new signal one bit wider than the
     * wider operand, which holds every sum. With `result`, it's computed at `result`'s width; a
     * narrower `result` gets one outer cast, `W'(a + b)`, which keeps the low bits, and logs a
     * warning. A literal is written at its own width, with a sign bit in a signed sum. A negative
     * literal is negated: `a + -8n` gives `a + -5'sd8`.
     * @returns the sum result
     * @throws `<signal> signal not found in addOperation()` for an operand or `result` the module
     * doesn't have, or `<signal> array signal used as normal signal in addOperation()` for an array
     * @throws `<result> must be signed` for an unsigned `result` of a signed sum, or `<result> is
     * of type <type>, which can't hold a signed result: ...` for a typed one
     * @throws `addAdder(<result>): <result> is an enum, ...` or `addAdder(<result>): <result> is a
     * constant, ...` for a `result` that takes no sum
     * @throws `addAdder(): the sum of <a> and <b> would be named <name>, the name of the sum of
     * <c> and <d>. Give one of the two a result` if, without `result`, two operations on different
     * signals, such as `bus.len` and `bus_len`, would share one name
     * @example An 8-bit signal plus a literal, into a named result
     * {@includeCode ../../doc-examples/core/addAdder.ts#example}
     *
     * The SystemVerilog it emits:
     *
     * {@includeCode ../../../doc/examples/core/addAdder/AdderExample.sv}
     * @group Arithmetic
     */
  addAdder (io: OperationIO): Sig {
    return this.addOperation(BinaryOp.ADD, io)
  }

  /**
     * adds an arithmetic subtractor to the generated SystemVerilog module
     * @param io the input/output interface of the subtractor: `a - b`. The widths and signedness
     * follow {@link Module.addAdder}.
     * @returns the difference result
     * @throws `<signal> signal not found in addOperation()` for an operand or `result` the module
     * doesn't have, or `<signal> array signal used as normal signal in addOperation()` for an array
     * @throws `<result> must be signed` for an unsigned `result` of a signed difference, or `<result> is
     * of type <type>, which can't hold a signed result: ...` for a typed one
     * @throws `addSubtractor(<result>): <result> is an enum, ...` or `addSubtractor(<result>): <result> is a
     * constant, ...` for a `result` that takes no difference
     * @throws `addSubtractor(): the difference of <a> and <b> would be named <name>, the name of the difference of
     * <c> and <d>. Give one of the two a result` if, without `result`, two operations on different
     * signals, such as `bus.len` and `bus_len`, would share one name
     * @example A signed difference, auto-sized
     * {@includeCode ../../doc-examples/core/addSubtractor.ts#example}
     *
     * The SystemVerilog it emits:
     *
     * {@includeCode ../../../doc/examples/core/addSubtractor/SubtractorExample.sv}
     * @group Arithmetic
     */
  addSubtractor (io: OperationIO): Sig {
    return this.addOperation(BinaryOp.SUBTRACT, io)
  }

  /**
     * add a constant literal signal to the generated SystemVerilog module: `const logic [W-1:0] name = W'd<value>;`
     * @param name signal name. Without one, `const_w<width><s|u><value>`, with `m` before the
     * magnitude of a negative value. A second call with the same name, value, width and sign
     * returns the constant of the first
     * @param value signal literal value. It's declared with a sized literal at the signal's width.
     * @param isSigned whether the signal is signed or not. A negative value is always signed
     * @param width bit width of the resulting signal. Default: the fewest bits that hold `value`
     * ({@link Module.bitWidth}). Or a type, of an interface's package or the module's own
     * ({@link Module.addType}), which sets the width (types-and-blasted-ports spec §4.4): the
     * constant is declared with the type, `const PacketBus_d8::kind_e <name> = PacketBus_d8::WRITE;`
     * or `const state_e <name> = RUN;`, its value written as the name of the enum member that has
     * it, and a struct or union constant takes only 0, written `'0`. Without a name, it is
     * `const_<package>_<member>`, or `const_<package>_<type>_0`, and without the package for a
     * module's own type
     * @returns the constant's signal
     * @throws `width:<width> is insufficient for value: <value>` for a `width` too narrow for `value`
     * @throws `addConstSignal(<name>): <value> is no member of <type>; ...` for an enum value no
     * member has, `addConstSignal(<name>): a signal of type <type> takes only 0, ...` for a
     * struct or union value that isn't 0, or `addConstSignal(<name>): a constant of type <type>
     * takes no isSigned` for a typed constant that is signed
     * @throws `addConstSignal(<name>): the module already has <declaration>, so <name> can't also be
     * <declaration>` for the name of a port or signal, or of a constant with another value, width,
     * sign or type
     * @example An 8-bit constant
     * {@includeCode ../../doc-examples/core/addConstSignal.ts#example}
     *
     * The SystemVerilog it emits:
     *
     * {@includeCode ../../../doc/examples/core/addConstSignal/ConstSignalExample.sv}
     * @group Signals and ports
     */
  addConstSignal (name: string | undefined, value: bigint, isSigned: boolean = false, width: number | SVType | undefined = undefined): Sig {
    if (width instanceof SVType) return this.addTypedConstant(name, value, isSigned, width)
    const minWidth = this.bitWidth(value, isSigned)
    const resolvedWidth = (width === undefined) ? minWidth : width
    if (value < 0) isSigned = true
    if (resolvedWidth < minWidth) throw Error(`width:${resolvedWidth} is insufficient for value: ${value}`)
    const shared = this.sharedConstant(name ?? this.bigintToSigName(value, isSigned, resolvedWidth), name === undefined)
    return this.declareConstant(shared, { type: 'const logic', value, isSigned, width: resolvedWidth })
  }

  // Declares constant `name`, or, if the module has the name already, checks that it is the same
  // constant, so that one name never stands for two values
  private declareConstant (name: string, def: Signal): Sig {
    const have: Signal | IOSignal | undefined = this.IOs[name] ?? this.signals[name]
    if (have === undefined) {
      this.signals[name] = def
      this.tagSignal(name)
      return new Sig(name)
    }
    // its declaration, such as `const logic [3:0] k = 5`
    const text = (sig: Signal | IOSignal): string =>
      `${isConstant(sig) && sig.type instanceof SVType ? 'const ' : ''}${declaredTypeAndRange(`${this.name}.${name}`, sig)} ${name}${isConstant(sig) ? ` = ${String((sig as Signal).value)}` : ''}`
    if (text(have) !== text(def)) {
      throw Error(`addConstSignal(${name}): the module already has ${text(have)}, so ${name} can't also be ${text(def)}`)
    }
    return new Sig(name)
  }

  // The name a constant is declared by in the current scope. A constant is shared by name; one
  // declared in a view this scope can't see moves out to this scope if this scope encloses its
  // view, and is copied, as <name>_v<k>, beside it if it was named automatically
  private sharedConstant (name: string, autoNamed: boolean): string {
    const scope = this.signalViews.get(name)
    if (this.signals[name] !== undefined && scope !== undefined && !(this.currentView?.isWithin(scope) ?? false)) {
      if (this.currentView === undefined || scope.isWithin(this.currentView)) {
        // This scope encloses that view: the constant moves out to here, and is used wherever it's compiled
        if (this.currentView === undefined) this.signalViews.delete(name)
        else this.signalViews.set(name, this.currentView)
      } else if (autoNamed) {
        // A view beside it: a copy of its own, which is used wherever it's compiled
        for (let k = 2; ; k++) {
          const copy = `${name}_v${k}`
          const copyScope = this.signalViews.get(copy)
          if (this.signals[copy] === undefined || (copyScope !== undefined && (this.currentView?.isWithin(copyScope) ?? false))) return copy
        }
      } else {
        this.checkVisible(`signal ${name}`, scope, 'addConstSignal()')
      }
    }
    return name
  }

  // A constant of a type, an interface's or the module's own, for addConstSignal(): its value is
  // checked here, and written when the module is
  private addTypedConstant (name: string | undefined, value: bigint, isSigned: boolean, type: SVType, where = `addConstSignal(${name ?? type.qualifiedName()})`): Sig {
    if (isSigned) throw Error(`${where}: a constant of type ${type.qualifiedName()} takes no isSigned`)
    const text = typedValue(where, type, value)
    const pkg = type.packageName()
    const prefix = pkg === undefined ? 'const_' : `const_${pkg}_`
    const auto = type instanceof Enum ? `${prefix}${text.split('::').pop() ?? text}` : `${prefix}${type.name}_0`
    return this.declareConstant(this.sharedConstant(name ?? auto, name === undefined), { type, value })
  }

  /**
     * add an array of constant literal signals to the generated SystemVerilog module: one
     * {@link Module.addConstSignal} per value, named `<name>_0`, `<name>_1`, ...
     * @param name signal name: the prefix of each constant's name
     * @param values the literal values of the array
     * @param isSigned whether the signals are signed or not. A negative value's constant is always signed
     * @param width bit width of the resulting signals. Default: each value's own minimum width
     * @returns The array of signals
     * @throws `width:<width> is insufficient for value: <value>` for a `width` too narrow for a value
     * @throws `addConstSignal(<name>_<i>): the module already has ...` as {@link Module.addConstSignal}
     * does, for a name the module already has
     * @example Three coefficients at one width
     * {@includeCode ../../doc-examples/core/addConstSignals.ts#example}
     *
     * The SystemVerilog it emits:
     *
     * {@includeCode ../../../doc/examples/core/addConstSignals/ConstSignalsExample.sv}
     * @group Signals and ports
     */
  addConstSignals (name: string, values: bigint[], isSigned: boolean = false, width: number | undefined = undefined): Sig[] {
    const signalNames = [...Array(values.length).keys()].map((p: number) => { return `${name}_${p}` })
    const retVal: Sig[] = []
    signalNames.forEach((p, i) => {
      retVal.push(this.addConstSignal(p, values[i], isSigned || (values[i] < 0), width))
    })
    return retVal
  }

  /**
     * add a SystemVerilog continuous assign statement: `assign <out> = <in>;`
     * @param io expression that is the right hand side of the assigment
     * @param io.in the right-hand side, written as given; the core doesn't parse it
     * @param io.out the left-hand side, an existing `wire`, `logic` or untyped signal or port, one
     * of an interface's type, or a member select through one, such as `out.word` or `word.head.kind`
     * @returns signal that is the left hand side of the assignment
     * @throws `<out> signal not found in addAssign()` for an `out` the module doesn't have, or
     * `<out> array signal used as normal signal in addAssign()` for an array
     * @throws `<out> signal must be either wire or logic in assign statement` for an `out` of another
     * type, or `<module>.<out>: a signal can't have type 'enum'; ...` for one given that type past the
     * type check
     * @example Masking a bus
     * {@includeCode ../../doc-examples/core/addAssign.ts#example}
     *
     * The SystemVerilog it emits:
     *
     * {@includeCode ../../../doc/examples/core/addAssign/AssignExample.sv}
     * @group Combinational logic
     */
  addAssign (io: { in: Expr, out: string | Sig }): Sig {
    const outSig = this.findSignal(io.out, true, this.addAssign, true)
    declaredType(`${this.name}.${io.out.toString()}`, outSig.type) // throws for 'enum'
    if (isConstant(outSig) || (outSig.type && !(outSig.type instanceof SVType) && (!(outSig.type === 'wire' || outSig.type === 'logic')))) {
      throw Error(`${io.out.toString()} signal must be either wire or logic in assign statement`)
    }
    this.body += `  assign ${io.out.toString()} = ${io.in.toString()};\n`
    if (typeof io.out === 'string') {
      return new Sig(io.out)
    }
    return io.out
  }

  /**
     * add a multiplexer to the TSSV module
     * @param io The input/output signals connected to the multiplexer. `in` needs at least two
     * entries, and `sel` picks one; a `sel` signal wider than it needs is sliced to its low bits.
     * A signal input narrower than `out` is extended to it, with the input's signedness; one wider
     * than `out` is an error. An `Expr` input is used as given. A `sel` value past the last input
     * gives `default`, or all X. A typed `out` keeps its type: each signal input has its type, and
     * the X default is cast to it, `PacketBus_d8::kind_e'('x)`, or `state_e'('x)` for a module's
     * own type.
     *
     * @remarks
     * The mux is an `always_comb` block holding a `unique case` on `sel`, one item per input.
     * @returns signal of the multiplexer output
     * @throws `addMux: <out> needs at least 2 inputs, got <n>` for fewer than two inputs
     * @throws `<signal> signal not found in addMux()` for a `sel` or `out` signal the module doesn't
     * have, or `<signal> array signal used as normal signal in addMux()` for an array
     * @throws `<sel> signal does not have enough bits as Mux select, ...` for a `sel` signal too narrow
     * @throws `<out> is unsupported signal type <type>` for an `out` that isn't `logic`, `reg`,
     * `wire`, untyped or typed
     * @throws `<in> signal not found in addMux(): <type>: it has no field <name>` for an input that
     * selects a member a typed signal doesn't have
     * @throws `addMux: input <in> is <n> bits, wider than <out> (<m> bits)` for a signal input wider than `out`
     * @throws `addMux(<out>): input <in> is <a type or a plain signal>, not of <out>'s type <type>`
     * for a signal input of a typed `out` that doesn't have its type
     * @example A three-input multiplexer with a default
     * {@includeCode ../../doc-examples/core/addMux.ts#example}
     *
     * The SystemVerilog it emits:
     *
     * {@includeCode ../../../doc/examples/core/addMux/MuxExample.sv}
     * @group Combinational logic
     */
  addMux (io: MuxIO): Sig {
    if (io.in.length < 2) throw Error(`addMux: ${io.out.toString()} needs at least 2 inputs, got ${io.in.length}`)
    const selWidth = Math.ceil(Math.log2(io.in.length))
    let selString = io.sel.toString()
    if ((typeof io.sel === 'string') || (io.sel.type === 'Sig')) {
      const selSig = this.findSignal(io.sel, true, this.addMux, true)
      if (sigWidth(selSig) < selWidth) throw Error(`${io.sel.toString()} signal does not have enough bits as Mux select, select signal width: ${sigWidth(selSig)} is less than select width ${selWidth}`)
      if (sigWidth(selSig) > selWidth) {
        selString = `${io.sel.toString()}[${selWidth - 1}:0]`
      }
    }
    const outSig = this.findSignal(io.out, true, this.addMux, true)
    // A typed out keeps its type: its default is all X, cast to the type, since an enum takes no
    // plain value (types-and-blasted-ports spec §4.4), and each signal input must have the type
    const outType = outSig.type instanceof SVType && !isConstant(outSig) ? outSig.type : undefined
    if (outType === undefined) {
      switch (outSig.type) {
        case undefined:
        case 'wire':
          outSig.type = 'logic'
          break
        case 'reg':
        case 'logic':
          break
        default:
          throw Error(`${io.out.toString()} is unsupported signal type ${typeText(`${this.name}.${io.out.toString()}`, outSig)}`)
      }
    }
    let defaultString = outType !== undefined ? `${outType.qualifiedName()}'('x)` : `{${sigWidth(outSig)}{1'bx}}`
    if (io.default) {
      defaultString = io.default.toString()
    }
    const outWidth = sigWidth(outSig)
    let caseAssignments = ''
    let selIndex = 0
    for (const input of io.in) {
      let rhExpr = `${input.toString()}`
      // A signal input narrower than out is extended to it (WIDTH-3); a wider one is an error.
      // An Expr input's width isn't known, so it's used as given.
      if (outType !== undefined && ((typeof input === 'string') || (input.type === 'Sig'))) {
        const inSig = this.findSignal(input, true, this.addMux, true)
        if (!(inSig.type instanceof SVType) || inSig.type.qualifiedName() !== outType.qualifiedName()) {
          const what = inSig.type instanceof SVType ? `of type ${inSig.type.qualifiedName()}` : `a plain ${sigWidth(inSig)}-bit signal`
          throw Error(`addMux(${io.out.toString()}): input ${input.toString()} is ${what}, not of ${io.out.toString()}'s type ${outType.qualifiedName()}`)
        }
      } else if ((typeof input === 'string') || (input.type === 'Sig')) {
        // A string that is no signal of the module is written as given, except a select through a
        // typed signal that names no field: two or more identifiers joined with '.'
        const select = /^[A-Za-z_][\w$]*(\.[A-Za-z_][\w$]*)+$/.test(input.toString())
        if (select && typeof this.memberSelect(input.toString().split('.'), 'addMux()') === 'string') this.findSignal(input, true, this.addMux, true)
        const inSig = this.findSignal(input, false)
        const inWidth = sigWidth(inSig)
        if (inSig !== undefined && inWidth > outWidth) {
          throw Error(`addMux: input ${input.toString()} is ${inWidth} bits, wider than ${io.out.toString()} (${outWidth} bits)`)
        }
        if (inSig !== undefined && inWidth < outWidth) rhExpr = `${outWidth}'(${rhExpr})`
      }
      caseAssignments += `      ${selWidth}'d${selIndex}: ${io.out.toString()} = ${rhExpr};\n`
      selIndex++
    }
    this.body +=
`  always_comb
    unique case(${selString})
${caseAssignments}
      default: ${io.out.toString()} = ${defaultString};
    endcase
`
    if (typeof io.out === 'string') {
      return new Sig(io.out)
    }
    return io.out
  }

  /**
   * Append a raw SystemVerilog snippet to this module's body.
   *
   * By default (`indentMode: 'relative'`), the snippet is normalized before
   * being appended:
   * - Leading and trailing blank lines are removed.
   * - The minimum indentation shared by all non-empty lines is stripped,
   *   so indentation is computed relative to the snippet's own left margin.
   * - Three spaces of indentation are added to every line so the result sits
   *   correctly inside the generated `module … endmodule` block.
   * - A single trailing newline is guaranteed.
   *
   * This makes it safe to pass indented template literals directly from
   * TypeScript without worrying about the surrounding indentation level.
   *
   * Pass `indentMode: 'verbatim'` to append the string exactly as-is, skipping
   * the indent stripping and re-indentation. The trim and newline options still
   * apply in verbatim mode.
   *
   * @param body - SystemVerilog text to append.
   * @param opts - Optional settings.
   * @param opts.indentMode - `'relative'` (default) strips and re-indents
   *   relative to the snippet's own minimum indent; `'verbatim'` appends
   *   without modifying indentation.
   * @param opts.trimLeadingBlankLines - Remove blank lines at the start of the
   *   snippet before processing. Defaults to `true`.
   * @param opts.trimTrailingBlankLines - Remove blank lines at the end of the
   *   snippet before processing. Defaults to `true`.
   * @param opts.ensureTrailingNewline - Guarantee the appended text ends with
   *   a newline. Defaults to `true`.
   * @remarks
   * Use it for logic the `add*()` builders can't express. The text isn't parsed here, but
   * {@link Module.writeSystemVerilogFiles} checks the module's SV, raw text included: it must
   * parse, and every always block in it is checked against the SV guide.
   * @example A function and a use of it
   * {@includeCode ../../doc-examples/core/addBody.ts#example}
   *
   * The SystemVerilog it emits:
   *
   * {@includeCode ../../../doc/examples/core/addBody/BodyExample.sv}
   * @group Raw SystemVerilog
   */
  addBody (body: string, opts?: {
    indentMode?: 'relative' | 'verbatim'
    trimLeadingBlankLines?: boolean
    trimTrailingBlankLines?: boolean
    ensureTrailingNewline?: boolean
  }): void {
    const trimLeading = opts?.trimLeadingBlankLines ?? true
    const trimTrailing = opts?.trimTrailingBlankLines ?? true
    const ensureNewline = opts?.ensureTrailingNewline ?? true

    const lines = body.split('\n')

    if (trimLeading) while (lines.length > 0 && lines[0].trim() === '') lines.shift()
    if (trimTrailing) while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop()

    if (lines.length === 0) return

    if (opts?.indentMode === 'verbatim') {
      const result = lines.join('\n')
      this.body += ensureNewline && !result.endsWith('\n') ? result + '\n' : result
      return
    }

    // compute minimum left indent across non-empty lines
    const minIndent = lines
      .filter(line => line.trim() !== '')
      .reduce((min, line) => {
        const match = line.match(/^(\s*)/)
        return Math.min(min, match ? match[1].length : 0)
      }, Infinity)

    const indent = '   '
    const stripped = lines
      .map(line => line.trim() === '' ? '' : indent + line.slice(minIndent === Infinity ? 0 : minIndent))
      .join('\n')

    this.body += ensureNewline ? stripped + '\n' : stripped
  }

  /**
   * Append a single pre-formatted SystemVerilog line to this module's body.
   *
   * The line is appended verbatim with a trailing newline added. No indentation
   * normalization is performed — the caller is responsible for any leading
   * whitespace. Use {@link addBody} when passing multi-line template literals
   * that benefit from automatic indent stripping.
   *
   * @param line - A single line of SystemVerilog text (no trailing newline needed).
   * @example One assign, indented by the caller
   * {@includeCode ../../doc-examples/core/addBodyLine.ts#example}
   *
   * The SystemVerilog it emits:
   *
   * {@includeCode ../../../doc/examples/core/addBodyLine/BodyLineExample.sv}
   * @group Raw SystemVerilog
   */
  addBodyLine (line: string): void {
    this.body += line + '\n'
  }

  /**
     * print some debug information to the console: the module's name, parameters, ports,
     * signals and body text
     * @group Output and utilities
     */
  debug (): void {
    console.log(this.name)
    console.log(this.params)
    console.log(this.IOs)
    console.log(this.signals)
    console.log(this.body)
    console.log(this.registerBlocks)
  }

  /**
   * Flatten parameters into `// key.path = value` lines.
   * Good for embedding at the top of generated Verilog.
   *
   * @remarks
   * Keys are sorted; a nested object's keys are joined with `.`, and `undefined` values are left
   * out. A subclass overrides it to shorten a parameter, as {@link Registers.RegisterBlock} does
   * for its register map.
   * @param params the parameters to list; default the module's
   * @param opts.prefix the text before each `key = value`; default `// `
   * @param opts.skipName leave out `name`; default `true`
   * @returns one indented line per parameter, joined with newlines
   * @group Output and utilities
   */
  protected formatParametersForComment (
    params: NamedParameters = this.params,
    opts?: {
      prefix?: string
      skipName?: boolean
    }
  ): string {
    return parameterCommentLines(params, opts)
  }

  /**
   * The comment block that names this module's port contracts in its SV, after the Parameters
   * block, or '' for a module without contracts.
   */
  private formatPortContractsAsVerilogComment (): string {
    if (this.contracts.length === 0) return ''
    return [
      '\n   // ------------------------------------------------------------------',
      "   // Port contracts, checked by TSSV's scripts/check-port-contracts.mjs",
      '   // ------------------------------------------------------------------',
      ...this.contracts.map(c => `   // ${contractText(c)}`),
      '   // ------------------------------------------------------------------\n'
    ].join('\n')
  }

  /**
   * The comment block that names this module's reset waivers in its SV, after the port contracts,
   * or '' for a module without waivers.
   */
  private formatResetWaiversAsVerilogComment (): string {
    if (this.waivers.length === 0) return ''
    return [
      '\n   // ------------------------------------------------------------------',
      '   // Reset waivers (SV guide RST-5), checked by writeSystemVerilogFiles()',
      '   // ------------------------------------------------------------------',
      ...this.waivers.map(w => `   // ${w.register}: ${w.reason}`),
      '   // ------------------------------------------------------------------\n'
    ].join('\n')
  }

  private applyFormatter (sv: string): string {
    if (Module.formatterConfig.engine === 'verible') {
      return runVerible(sv, Module.formatterConfig)
    }
    return sv
  }

  /**
   * Writes this module and everything it reaches one definition per file: `<outDir>/<name>.sv`
   * for each module and each interface, each defined once.
   *
   * Each file starts with its file header, then sits inside an include guard, `DEF__<name>__` for
   * what it defines. A module's file includes the files of the interfaces it uses, through an
   * instance or {@link usePackage}, and the modules it instantiates directly. An interface's file
   * includes the files of the other interfaces whose types its own types use
   * ({@link Interface.types}):
   *
   * ```systemverilog
   * // Generated by TSSV. Don't edit this file: change its generator and regenerate.
   * // Generator: Mid, tssv ts/src/modules/Mid/Mid.ts
   * // Spec: doc/modules/Mid/Mid-spec.md
   * `ifndef DEF__mid__
   * `define DEF__mid__
   * `ifdef USE_INCLUDES
   * `include "memory_rd_only_32_32.sv"
   * `include "leaf.sv"
   * `endif //USE_INCLUDES
   *
   * module mid
   *    ...
   * endmodule
   *
   * `endif //!DEF__mid__
   * ```
   *
   * A module with no interfaces and no submodules, and an interface whose types use no other
   * interface's, has the file header and the guard only. The guard lets a file be reached more than once, from two parents or from the
   * command line as well, and still define its module once.
   *
   * The file header traces the file back to the code that built it (`doc/framework/concepts.md`
   * §7). Its Generator line names the class, the repo its source is in (the `name` in the nearest
   * `package.json`) and its source file. Its Spec line, when the class names one with
   * {@link Module.spec}, names the class's spec. It holds no commit hash, date or absolute path,
   * so every run writes the same file.
   *
   * ```typescript
   * const files = top.writeSystemVerilogFiles('build/rtl')   // leaves first, top last
   * ```
   *
   * The files can be built two ways:
   * - With `USE_INCLUDES`, name only the top file and let the includes find the rest:
   *   `verilator --lint-only +define+USE_INCLUDES +incdir+build/rtl build/rtl/top.sv`
   * - Without it, name every file, on the command line or in a filelist:
   *   `verilator --lint-only <every path in files>`
   *
   * The files a module imported with `addSystemVerilogSubmodule()` reads are written untouched,
   * each once, under its own name, inside its `SVIMPORT__<file name without extension>__` guard
   * and nothing else. A generated file never wraps one: the `DEF__` guard is for generated SV
   * only. A module that instantiates an imported one includes all of that import's files, in
   * order. Two different imported files that would share a guard throw, naming both. An imported
   * module has no generated SV of its own, so calling this on one throws: write the module that
   * instantiates it instead.
   *
   * A module that declares port contracts ({@link addNoCombinationalPathContract}) also gets
   * `<outDir>/<name>.contracts.json`, which holds the wrappers scripts/check-port-contracts.mjs
   * lints to check them. It isn't SV, so it isn't among the paths returned.
   *
   * **Views** ({@link inView}, {@link views}; `doc/framework/concepts.md` §9). A file that only
   * views reach is included under those views' `` `ifdef ``s, so a module with views must be
   * built with `USE_INCLUDES`: then a build reads only the files its views need. The returned
   * paths are every file, including those only a view needs, so a build that names every file
   * reads them all.
   * - A module with views also gets `<outDir>/<name>.views.json`: the sets of macros, besides
   *   none, that its views are checked with ({@link defineBuild}). `npm run check:generated-sv`
   *   and `npm run lint:sv` lint each top with every set of every module it reaches. It isn't
   *   SV, so it isn't among the paths returned.
   * - A module that only unlinted views reach ({@link defineView}) is written without the
   *   SV-guide check, and its header has one more line, `// tssv: unchecked: ...`, which
   *   `npm run check:generated-sv`'s scans skip it by.
   * - `options.nullViewDir` names a folder for the null view of each module this call writes
   *   that opted into one ({@link setNullView}).
   *
   * Generated names must be legal SystemVerilog identifiers, because they name files and macros.
   * No two files' names may differ only in case, because they are one file on macOS and Windows.
   * Each name is written once. Elaboration ({@link addSubmodule}, {@link addInterface}) checks
   * that two modules, or two interfaces, with one name are one definition: the same class with the
   * same parameter values. Two `Module` or `Interface` objects built directly, not through a class,
   * have no parameters that describe them, so here they must also write the same SV, apart from the
   * comment that lists their parameters, and two interfaces must use the same types. Where a
   * module isn't written, as a second object of a name or in `options.omit`, the modules and
   * interfaces below it are compared in the same way. Files already in
   * `outDir` that this call doesn't write are left in place. Every file is generated before
   * any is written, so a call that throws writes nothing.
   *
   * `options.omit` names modules written somewhere else, such as a testbench's DUT, which the
   * testbench generator writes once per configuration to a folder of its own
   * (`tssv/lib/tb/testbenchGenerator`). An omitted module is still included by the module that
   * instantiates it, but neither it nor anything below it is written here, unless another
   * module that is written instantiates that too. A build then puts the other folder on the
   * include path as well. Each omitted module must be one this module reaches, and can't be this
   * module itself.
   *
   * Each module it writes is checked against the SV guide first: `verible-verilog-syntax`
   * parses the module's SV, and every always block in it is checked, whether a builder or raw
   * SV ({@link addBody}) wrote it. A syntax error or a broken rule throws, and the error lists
   * every violation in the module. The check runs before formatting, and throws whatever the
   * formatter configuration says, `failOnFormatError: false` and `engine: 'off'` included. The
   * module's signal table says which signals are resets (`isReset`), of which kind, and which
   * are constants. The rules:
   * - COMB-2: a local declared with an initializer must be `automatic`.
   * - COMB-3: no nonblocking assignments in a combinational block: `always_comb`, `always @*`,
   *   or `always` with a list of levels. `<=` as a comparison, as in `if (a <= b)`, is fine.
   * - SEQ-1: in a sequential block (`always_ff`, or `always` with an edge), `=` only for the
   *   block's own locals; every other assignment uses `<=`.
   * - SEQ-4: a sequential block has one clock, on `posedge` or `negedge`. Every term of its
   *   event control that isn't a reset is a clock.
   * - SEQ-5: an async reset is in the event control, on its active edge; a sync reset isn't.
   * - SEQ-6: in a reset branch, no assignment reads one of the module's signals, ports or
   *   interfaces. Constants, parameters and enum values are fine. A reset branch is the `if`
   *   branch of `if (!rst_n)` or the `else` branch of `if (rst_n)`; for an active-high reset, of
   *   `if (rst)` or `if (!rst)`.
   * - RST-2: the module's sequential blocks use one reset kind.
   * - RST-4: a reset isn't generated in logic. This covers each reset that isn't an input port,
   *   and each signal bound to a submodule's reset port. Each must be driven by a submodule
   *   output or a sequential block, or be assigned one of those or an input: as it is, one bit
   *   of it, or inverted (`!r`, `~r`). A reset assigned a literal of 0s and 1s, such as `1'b1`,
   *   is tied off, which passes.
   * - RST-5: every flop has an async reset: each register a sequential block assigns is assigned
   *   in the reset branch of an async reset, unless a reset waiver ({@link addResetWaiver}) names
   *   it. A sync reset doesn't count. Each waiver must name such a flop. A module marked as a
   *   testbench (`markTestbench()`, `tssv/lib/tb/testbench`) is exempt.
   * @param outDir the directory to write to, created if it doesn't exist
   * @param options `omit`: modules written somewhere else, included but not written here;
   *   `nullViewDir`: the folder for the null views ({@link setNullView})
   * @returns the paths written, each after every file it includes, so this module's is last
   * @throws `writeSystemVerilogFiles: <name> was imported with addSystemVerilogSubmodule(), ...`
   * when called on an imported module, and `writeSystemVerilogFiles: <top> can't omit ...` for an
   * omitted module that is this module or one it doesn't reach
   * @throws `<module>: <violation>`, or `<module>: <n> SV-guide violations: ...`, for a module whose SV
   * doesn't parse or breaks one of the rules above
   * @throws `writeSystemVerilogFiles: <name>: the spec of <class>, <path>, isn't in <repo>` for a
   * class whose {@link Module.spec} doesn't exist
   * @throws `writeSystemVerilogFiles: ... can't name a file and its include guard: ...` for a name
   * that isn't a legal identifier, `writeSystemVerilogFiles: ... and ... would be written to ...`
   * for two names that differ only in case, and `writeSystemVerilogFiles: <file> and <file> would
   * both be guarded by <guard>, ...` for two imported files that would share a guard
   * @throws `writeSystemVerilogFiles: two different modules are named <name>: ...` (or
   * `interfaces`) for two `Module` or `Interface` objects built directly that share a name but
   * write different SV, for two interfaces with one name that use different types, or for two
   * objects whose parameters changed after elaboration's check; below a module that isn't written
   * too
   * @throws `writeSystemVerilogFiles: <module or interface> has the name of the SV interface of
   * interface <name>, ...` for a module or interface named as an interface's
   * {@link Interface.svInterfaceName}
   * @throws `<module or interface>.<signal>: a signal can't have type 'enum'; ...` for a port or
   * signal given `type: 'enum'` past the type check
   * @throws `<port>: Array IOs not supported` for a port with `isArray`, `<name> has role/modport
   * inconsistency` or `<name> : inconsistent modports` for an interface port whose role names no
   * modport, and an error naming the declaration for a bad attribute (an illegal name, a string
   * holding a quote, backslash or newline, an unsupported value, or any attribute on an interface signal)
   * @throws `<module>: parameter <name> ...` for a parameter written as a localparam whose name is a
   * port's, a signal's, an interface or submodule instance's, or an SV keyword, or one that
   * {@link Module.localparams} adds that can't be written; and `<package>: parameter <name> ...`
   * for an interface's constant that clashes with one of its package's types or enum members, or
   * an SV keyword, or that {@link Interface.localparams} adds and can't be written
   * @throws `writeSystemVerilogFiles: packages <A> -> <B> -> <A> use each other's types in a
   * cycle, ...` for interfaces whose types use each other's, since a cycle has no file order
   * @throws `<module>: port <name> has type <type>, which belongs to module <owner>: ...` (MOD-7)
   * for a port of a module's own type ({@link Module.addType}), and so for an interface's signal,
   * as `<interface>: signal <name> has ...`, or another module's signal; and `... which belongs to
   * no interface or module: ...` for a type that no `addType()` added
   * @throws `<module>: <type or enum member> and <a port, a signal, ...> share the name <name>,
   * ...` for a type or enum member of the module's own named as a port, a signal, or an interface
   * or submodule instance
   * @throws `writeSystemVerilogFiles: module <name> names package <package>, but ...` for a module
   * whose text names `<package>::` of a package this call writes, without an instance of its
   * interface or a {@link usePackage} declaration. A package this call doesn't write isn't
   * checked, and fails in lint instead
   * @throws the formatter's diagnostic, if it fails and `failOnFormatError` is true (the default)
   * @group Output and utilities
   */
  writeSystemVerilogFiles (outDir: string, options: { omit?: Module[], nullViewDir?: string } = {}): string[] {
    if (this.importedFiles !== undefined) {
      throw Error(`writeSystemVerilogFiles: ${this.name} was imported with addSystemVerilogSubmodule(), so ` +
        'it has no generated SV to write. Write the module that instantiates it')
    }
    // Modules written somewhere else: included by their parents, but not written here
    const omit = new Set(options.omit ?? [])
    if (omit.has(this)) throw Error(`writeSystemVerilogFiles: ${this.name} can't omit itself`)
    const omitted = new Set<Module>()
    // A generated module or interface, written to `<name>.sv` inside its DEF guard, or an imported
    // file, named by its path and written under its own name inside its SVIMPORT guard
    // An interface's unit says whether its file holds a package (types-and-blasted-ports spec §4.1)
    // An interface's unit also gives its SV interface's name, if its file declares one
    interface Unit { kind: 'module' | 'interface' | 'imported file', name: string, file: string, usedBy?: string, contents: () => string, writesPackage?: boolean, svName?: string }
    const units: Unit[] = []
    // The first module and interface met with each name, and where, by `module <name>` or
    // `interface <name>`. Elaboration checked that one name is one definition (#122). A later
    // object with the name is checked again here, where it is dropped: a plain Module or Interface
    // by its SV, which may have changed after elaboration's check, and any other by its parameters
    const met = new Map<string, { item: Module | Interface, where: string }>()
    // The first module and interface with each name met below a module this call doesn't write,
    // which is compared with the others but not written: below a second object of a name met
    // before, which may hold other objects than the first, and in a module in `omit`, whose folder
    // is compiled with this one
    const glanced = new Map<string, { item: Module | Interface, where: string }>()
    // Throws if `item`, met at `where`, and `earlier` aren't one definition
    const compare = (earlier: { item: Module | Interface, where: string }, item: Module | Interface, where: string): void => {
      const clash = earlier.item === item ? undefined : Module.definitionClash(earlier.item, earlier.where, item, where, true)
      if (clash !== undefined) throw Error(`writeSystemVerilogFiles: ${clash}`)
    }
    // Whether `item` is the first met with its name, so its file is written; throws if it and the
    // first object met or glanced with its name aren't one definition
    const meet = (key: string, item: Module | Interface, where: string): boolean => {
      const written = met.get(key)
      if (written !== undefined) {
        compare(written, item, where)
        return false
      }
      const seen = glanced.get(key)
      if (seen !== undefined) compare(seen, item, where)
      met.set(key, { item, where })
      return true
    }
    // The objects glanced at, each once
    const glancedObjects = new Set<Module | Interface>()
    // Compares `item` with the first object met or glanced with its name, without writing it, and
    // returns whether to look below it: not if it is an object already met or glanced
    const glance = (key: string, item: Module | Interface, where: string): boolean => {
      if (glancedObjects.has(item)) return false
      glancedObjects.add(item)
      const earlier = met.get(key) ?? glanced.get(key)
      if (earlier === undefined) glanced.set(key, { item, where })
      else compare(earlier, item, where)
      return earlier?.item !== item
    }
    const glanceInterface = (intf: Interface, where: string): void => {
      const name = intf.interfaceName()
      if (!glance(`interface ${name}`, intf, where)) return
      for (const d of intf.packageDependencies()) glanceInterface(d, `${where}, through the types of ${name}`)
    }
    // Compares the submodules and interfaces below module `m`, met at `where`, without writing them
    const glanceBelow = (m: Module, where: string): void => {
      if (m.importedFiles !== undefined) return
      for (const [inst, { module }] of Object.entries(m.submodules)) {
        if (glance(`module ${module.name}`, module, `${where}.${inst}`)) glanceBelow(module, `${where}.${inst}`)
      }
      const owners = [...Object.values(m.IOs), ...Object.values(m.signals)].flatMap(def => def?.type instanceof SVType && def.type.owner instanceof Interface ? [def.type.owner] : [])
      for (const [inst, intf] of Object.entries(m.interfaces)) glanceInterface(intf, `${where}.${inst}`)
      for (const intf of [...m.usedPackages, ...owners]) glanceInterface(intf, `${where}, through the types it uses`)
    }
    // Each imported file's unit and text, by its guard: a file that several imports read is
    // written once, and two different files that would share a guard throw
    const imported = new Map<string, { unit: Unit, text: string }>()
    // The files of module m's import, each added once; returns their file names, in order
    const importFiles = (m: Module, usedBy: string): string[] => (m.importedFiles ?? []).map(({ path, text }) => {
      const guard = importGuard(path)
      const other = imported.get(guard)
      if (other === undefined) {
        const unit: Unit = { kind: 'imported file', name: path, file: basename(path), usedBy, contents: () => guardSVImport(path, text) }
        imported.set(guard, { unit, text })
        units.push(unit)
        return unit.file
      }
      if (other.text !== text) {
        throw Error(`writeSystemVerilogFiles: ${other.unit.name} and ${path} would both be guarded by ${guard}, ` +
          'so wherever both are compiled the second would be dropped. Rename one of them')
      }
      return other.unit.file
    })
    // Post-order, so each file lands after everything it includes. A local interface bundle's
    // type is usually defined first by the submodule port it connects, which carries modports.
    // The modules some linted RTL reaches: the top, and down through instances that aren't only in
    // views with lint off. The others are written without the SV-guide check.
    const linted = new Set<string>()
    const markLinted = (m: Module): void => {
      if (linted.has(m.name)) return
      linted.add(m.name)
      for (const [inst, { module }] of Object.entries(m.submodules)) {
        if ((m.submoduleViews.get(inst)?.path() ?? []).every(conditionLinted)) markLinted(module)
      }
    }
    markLinted(this)
    // The modules with a null view, each of which also gets <nullViewDir>/<name>.sv
    const nullViews: Module[] = []
    // The packages whose units are being built, outermost first, for the check that packages
    // don't use each other's types in a cycle, which has no file order
    const visiting: string[] = []
    // Adds the unit of `intf`, met at `where`, after the units of the packages its types use, if
    // it is the first met with its name; returns its file's name
    const visitInterface = (intf: Interface, where: string, usedBy: string): string => {
      const name = intf.interfaceName()
      if (visiting.includes(name)) {
        throw Error(`writeSystemVerilogFiles: packages ${[...visiting.slice(visiting.indexOf(name)), name].join(' -> ')} ` +
          'use each other\'s types in a cycle, which has no file order. Move the types one uses into the other\'s package')
      }
      if (meet(`interface ${name}`, intf, where)) {
        for (const [sig, def] of Object.entries(intf.signals)) if (def?.type instanceof SVType) typeOwner(def.type, `${name}: signal ${sig} has`)
        visiting.push(name)
        const deps = intf.packageDependencies().map(d => visitInterface(d, `${where}, through the types of ${name}`, name))
        visiting.pop()
        units.push({ kind: 'interface', name, file: `${name}.sv`, usedBy, contents: () => guardSVFile(name, deps, this.applyFormatter(interfaceSystemVerilog(intf)), generatedHeader(name, intf.origin)), writesPackage: writesPackage(intf), svName: writesSVInterface(intf) ? intf.svInterfaceName() : undefined })
      }
      return `${name}.sv`
    }
    // The packages each module may name in its text: those of its interfaces and those it declares
    // with usePackage(), by module name
    const allowedPackages = new Map<string, Set<string>>()
    // The modules written, each once
    const modulesWritten: Module[] = []
    const visit = (m: Module, where: string, usedBy?: string): void => {
      m.portsFixed = true
      if (!meet(`module ${m.name}`, m, where)) {
        // A second object of one definition: what it holds may still differ from the first's
        if (met.get(`module ${m.name}`)?.item !== m) glanceBelow(m, where)
        return
      }
      modulesWritten.push(m)
      if (m.nullView !== undefined) nullViews.push(m)
      const submoduleFiles: string[] = []
      // A file reached only through views is included under the conditions of each view that
      // reaches it; one reached from the top level, unconditionally
      const conditional = new Map<string, ViewCondition[][]>()
      const unconditional = new Set<string>()
      for (const [inst, { module }] of Object.entries(m.submodules)) {
        let files = [`${module.name}.sv`]
        if (omit.has(module)) {
          omitted.add(module)
          if (glance(`module ${module.name}`, module, `${where}.${inst}`)) glanceBelow(module, `${where}.${inst}`)
          if (module.importedFiles !== undefined) files = module.importedFiles.map(({ path }) => basename(path))
        } else if (module.importedFiles === undefined) {
          visit(module, `${where}.${inst}`, m.name)
        } else {
          files = importFiles(module, m.name)
        }
        for (const file of files) if (!submoduleFiles.includes(file)) submoduleFiles.push(file)
        const scope = m.submoduleViews.get(inst)
        for (const file of files) {
          if (scope === undefined) unconditional.add(file)
          else conditional.set(file, [...(conditional.get(file) ?? []), scope.path()])
        }
      }
      // The files of the packages the module uses: its interfaces', then those of the types on its
      // ports and signals, found through each type's link, then those its own types use, then
      // those it declares, then those of the typed inputs it ties off on a blasted child's unbound
      // interface port. A port, or a signal, of a module's type throws, unless the signal is of a
      // type of this module's own (MOD-7)
      const interfaceFiles: string[] = []
      const packages: Array<[Interface, string]> = [
        ...Object.entries(m.interfaces).map(([inst, intf]): [Interface, string] => [intf, `${where}.${inst}`]),
        ...Object.entries(m.IOs).flatMap(([port, def]): Array<[Interface, string]> =>
          def?.type instanceof SVType ? [[typeOwner(def.type, `${m.name}: port ${port} has`), `${where}.${port}`]] : []),
        ...Object.entries(m.signals).flatMap(([sig, def]): Array<[Interface, string]> =>
          def?.type instanceof SVType && def.type.owner !== m ? [[typeOwner(def.type, `${m.name}: signal ${sig} has`), `${where}.${sig}`]] : []),
        ...Object.values(m.ownTypes).flatMap(t => t.fieldTypes().flatMap((f): Array<[Interface, string]> =>
          f.owner instanceof Interface ? [[f.owner, `${where}.addType(${t.name})`]] : [])),
        ...m.usedPackages.map((intf): [Interface, string] => [intf, `${where}.usePackage(${intf.interfaceName()})`]),
        ...Object.entries(m.submodules).flatMap(([inst, { module, bindings }]) => module.blastedPorts()
          .filter(b => bindings[b.port] === undefined && b.direction === 'input')
          .flatMap((b): Array<[Interface, string]> => b.signal.type instanceof SVType ? [[typeOwner(b.signal.type, `${module.name}: port ${b.name} has`), `${where}.${inst}.${b.name}`]] : []))
      ]
      for (const [intf, at] of packages) {
        const file = visitInterface(intf, at, m.name)
        if (!interfaceFiles.includes(file)) interfaceFiles.push(file)
      }
      allowedPackages.set(m.name, new Set(packages.map(([intf]) => intf.interfaceName())))
      const includes: Array<string | { file: string, under: ViewCondition[] }> = [...interfaceFiles]
      for (const file of submoduleFiles) {
        if (unconditional.has(file)) includes.push(file)
        else for (const under of conditional.get(file) ?? []) includes.push({ file, under })
      }
      const check = linted.has(m.name)
      const header = generatedHeader(m.name, m.origin) + (check ? '' : `${UNCHECKED_MARKER}\n`)
      units.push({ kind: 'module', name: m.name, file: `${m.name}.sv`, usedBy, contents: () => guardSVFile(m.name, includes, m.applyFormatter(m.moduleSystemVerilog(check)), header) })
      if (m.contracts.length > 0) manifests.push(m)
      const sets = check ? viewSets(m.viewGroups) : []
      if (sets.length > 0) viewManifests.push({ module: m.name, lint: sets })
    }
    // The modules with port contracts, each of which gets a <name>.contracts.json
    const manifests: Module[] = []
    // The linted modules with views, each of which gets a <name>.views.json
    const viewManifests: ViewsManifest[] = []
    visit(this, this.name)
    const unreached = [...omit].filter(m => !omitted.has(m)).map(m => m.name)
    if (unreached.length > 0) {
      throw Error(`writeSystemVerilogFiles: ${this.name} can't omit ${unreached.join(', ')}: it doesn't instantiate ` +
        `${unreached.length === 1 ? 'it' : 'them'}, directly or through a submodule`)
    }
    // A package's name is seen in every module compiled after it, so a port, signal or instance of
    // that name hides it: Verilator's -Wall reports VARHIDDEN there, and a port of that name
    // doesn't compile at all (types-and-blasted-ports spec §4.1)
    const packageNames = new Set(units.filter(u => u.kind === 'interface' && u.writesPackage === true).map(u => u.name))
    for (const m of modulesWritten) {
      const declared: Array<[string, string]> = [
        ...[...Object.keys(m.IOs), ...m.blastedPorts().map(b => b.name)].map((n): [string, string] => [n, 'port']),
        ...Object.keys(m.signals).map((n): [string, string] => [n, 'signal']),
        ...Object.keys(m.interfaces).map((n): [string, string] => [n, 'interface instance']),
        ...Object.keys(m.submodules).map((n): [string, string] => [n, 'submodule instance'])
      ]
      for (const [n, what] of declared) {
        if (!packageNames.has(n)) continue
        throw Error(`writeSystemVerilogFiles: module ${m.name}'s ${what} ${n} has the name of package ${n}, which this run ` +
          `writes for interface ${n}. Every module compiled after the package sees that name, so Verilator's -Wall reports ` +
          `VARHIDDEN, and a port of that name doesn't compile. Rename the ${what}, or give the interface another name ` +
          '(types-and-blasted-ports spec §4.1)')
      }
    }

    const describe = (u: Unit): string =>
      `${u.kind} ${u.name} (${u.usedBy === undefined ? 'the top module' : `used by ${u.usedBy}`})`
    const byFileName = new Map<string, Unit>()
    for (const u of units) {
      // A simple SystemVerilog identifier: a letter or underscore, then letters, digits,
      // underscores or `$`. Escaped identifiers (\foo) can't name a file or a macro, so they fail.
      if (u.kind !== 'imported file' && !/^[A-Za-z_][A-Za-z0-9_$]*$/.test(u.name)) {
        throw Error(`writeSystemVerilogFiles: ${describe(u)} can't name a file and its include guard: ` +
          'it is not a legal SystemVerilog identifier')
      }
      const other = byFileName.get(u.file.toLowerCase())
      if (other !== undefined) {
        throw Error(`writeSystemVerilogFiles: ${describe(other)} and ${describe(u)} would be written to ` +
          'the same file on a case-insensitive file system')
      }
      byFileName.set(u.file.toLowerCase(), u)
    }
    // An interface's SV interface is <name>_intf, which no module and no other interface may be
    // named: Verilator rejects two definitions of one name (MODDUP)
    const svNames = new Map(units.flatMap((u): Array<[string, Unit]> => u.svName === undefined ? [] : [[u.svName, u]]))
    for (const u of units) {
      const owner = u.kind === 'imported file' ? undefined : svNames.get(u.name)
      if (owner !== undefined) {
        throw Error(`writeSystemVerilogFiles: ${describe(u)} has the name of the SV interface of ${describe(owner)}, ${u.name}, ` +
          'and Verilator rejects two definitions of one name (MODDUP). Rename one of them')
      }
    }

    // Generate everything before writing anything, so a failure leaves no partial output
    const files = units.map(u => ({ path: join(outDir, u.file), sv: u.contents() }))
    // A module's text may name a package this run writes only if the module has an instance of
    // its interface, uses one of its types on a port or signal, or declares it with usePackage()
    // (types-and-blasted-ports spec §5.2), and never the package of an interface that writes none
    // (§4.1). The scan skips comments and strings, and sees only the interfaces this run writes
    const interfaceUnits = units.filter(u => u.kind === 'interface')
    const written = new Set(interfaceUnits.filter(u => u.writesPackage === true).map(u => u.name))
    const unwritten = new Set(interfaceUnits.filter(u => u.writesPackage !== true).map(u => u.name))
    files.forEach(({ sv }, i) => {
      const u = units[i]
      if (u.kind !== 'module') return
      const code = sv.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, '').replace(/"(?:[^"\\\n]|\\.)*"/g, '""')
      for (const [, pkg] of code.matchAll(/(?<![A-Za-z0-9_$])([A-Za-z_][A-Za-z0-9_$]*)\s*::/g)) {
        if (unwritten.has(pkg)) {
          throw Error(`writeSystemVerilogFiles: module ${u.name} names package ${pkg}, but interface ${pkg} has no constants or ` +
            'types, so it writes no package (types-and-blasted-ports spec §4.1)')
        }
        if (written.has(pkg) && allowedPackages.get(u.name)?.has(pkg) !== true) {
          throw Error(`writeSystemVerilogFiles: module ${u.name} names package ${pkg}, but neither has an instance of its ` +
            'interface, uses one of its types on a port or signal, nor declares it with usePackage(), so its file doesn\'t ' +
            'include the package (types-and-blasted-ports spec §5.2)')
        }
      }
    })
    const contractFiles = manifests.map(m => ({ path: join(outDir, `${m.name}.contracts.json`), json: JSON.stringify(m.contractManifest(), null, 2) + '\n' }))
    const viewFiles = viewManifests.map(v => ({ path: join(outDir, `${v.module}.views.json`), json: JSON.stringify(v, null, 2) + '\n' }))
    const nullViewDir = options.nullViewDir
    const nullFiles = nullViewDir === undefined
      ? []
      : nullViews.map(m => {
        // The stub includes the files of its interface ports, which are in outDir, as the module's own file
        // does. A port's type is the SV interface, `<name>_intf`, and its file is `<name>.sv`.
        // It includes the package of each type on a plain port too
        const includes = [...new Set([
          ...Object.values(m.interfaces).filter(i => i.role !== undefined).map(i => `${i.interfaceName()}.sv`),
          ...Object.entries(m.IOs).flatMap(([port, io]) => io.type instanceof SVType ? [`${typeOwner(io.type, `${m.name}: port ${port} has`).interfaceName()}.sv`] : [])
        ])]
        return { path: join(nullViewDir, `${m.name}.sv`), sv: guardSVFile(m.name, includes, m.applyFormatter(m.nullViewSystemVerilog()), generatedHeader(m.name, m.origin)) }
      })
    mkdirSync(outDir, { recursive: true })
    for (const { path, sv } of files) writeFileSync(path, sv)
    for (const { path, json } of [...contractFiles, ...viewFiles]) writeFileSync(path, json)
    if (nullViewDir !== undefined && nullFiles.length > 0) mkdirSync(nullViewDir, { recursive: true })
    for (const { path, sv } of nullFiles) writeFileSync(path, sv)
    return files.map(f => f.path)
  }

  /**
   * This module's null view, `module <name> ... endmodule`, unformatted, after checking it: the
   * same ports, each output tied to its {@link setNullView} value, and the inputs gathered into
   * one `unused_inputs` net, which Verilator's unused check skips by its name. An interface
   * port's signals are outputs or inputs as its modport says; an `inout` is gathered.
   */
  private nullViewSystemVerilog (): string {
    const ties = { ...this.nullView?.ties }
    const { plain, interfaces } = this.ports()
    // With noInterfacePorts, an interface port's members are plain ports, but a tie still names
    // `<port>.<member>`
    const blasted = new Map(this.blastedPorts().map(b => [b.name, b]))
    const header = plain.map(({ name }) => {
      const b = blasted.get(name)
      if (b !== undefined) return `${b.direction} ${declaredTypeAndRange(`${this.name}.${name}`, b.signal)} ${name}`
      const io = this.IOs[name]
      if (io.isArray) throw Error(`${name}: Array IOs not supported`)
      return `${io.direction} ${declaredTypeAndRange(`${this.name}.${name}`, io)} ${name}`
    })
    for (const { port, type } of interfaces) header.push(`${type}.${this.interfaces[port].role} ${port}`)
    // Every port signal, by the name the stub uses for it, `<port>`, `<port>.<signal>` or a
    // member's plain port `<port>_<member>`, and by the name a tie gives it, `<port>` or
    // `<port>.<signal>`
    const tieOf = (name: string): string => {
      const b = blasted.get(name)
      return b === undefined ? name : `${b.port}.${b.member}`
    }
    const signals = [
      ...plain.map(sig => ({ ...sig, tie: tieOf(sig.name) })),
      ...interfaces.flatMap(({ port, signals }) => signals.map(sig => ({ ...sig, name: `${port}.${sig.name}`, tie: `${port}.${sig.name}` })))
    ]
    for (const key of Object.keys(ties)) {
      if (!key.includes('.')) continue
      if (signals.find(sig => sig.tie === key)?.direction !== 'output') {
        throw Error(`${this.name}: null view: ${key} is not an output signal of an interface port`)
      }
    }
    // A typed output's tie is a member's name, or '0 (types-and-blasted-ports spec §4.4)
    const typeOf = (name: string): SVType | undefined => {
      const [port, member] = name.split('.')
      const type = member === undefined ? this.IOs[port].type : this.interfaces[port].signals[member]?.type
      return type instanceof SVType ? type : undefined
    }
    const literal = (sig: PortSignal & { tie: string }, value: bigint): string => {
      const type = typeOf(sig.tie)
      if (type !== undefined) return typedValue(`${this.name}: null view: ${sig.tie}`, type, value)
      return value === 0n ? "'0" : `${value < 0n ? '-' : ''}${sig.width}'${sig.isSigned ? 's' : ''}d${value < 0n ? -value : value}`
    }
    const assigns = signals.filter(sig => sig.direction === 'output')
      .map(sig => `   assign ${sig.name} = ${literal(sig, ties[sig.tie] ?? 0n)};`)
    const inputs = signals.filter(sig => sig.direction !== 'output').map(sig => sig.name)
    const sink = inputs.length === 0
      ? []
      : ['   logic unused_inputs;', `   assign unused_inputs = &{1'b0, ${inputs.join(', ')}, 1'b0};`]
    const sv = `module ${this.name}
   (
   ${header.join(',\n   ')}
   );
   // Null view of ${this.name}: outputs tied off, inputs unused, nothing below it
${[...sink, ...assigns].join('\n')}
endmodule
`
    checkModule({ name: this.name, signals: { ...this.IOs }, interfaces: interfaces.map(i => i.port), resetBindings: [], resetWaivers: [], testbench: false }, sv)
    return sv
  }

  /**
   * This module's own definition, `module <name> ... endmodule`, unformatted, after checking it
   * against the SV guide. It instantiates its submodules and uses its interfaces but defines
   * neither: `writeSystemVerilogFiles()` writes those to files of their own.
   */
  private moduleSystemVerilog (check = true): string {
    // assemble TSSVParameters
    const paramsArray: string[] = []
    if (this.params) {
      // FIXME - need separate SV Verilog parameter container
      /*
              for (var key of Object.keys(this.params)) {
              let param = this.params[key]
              // console.log(`${key}: ${param} ${typeof param}`)
              if(typeof param === 'number') {
              paramsArray.push(`parameter ${key} = ${param.toString()}`)
              }
              }
            */
    }
    let paramsString = ''
    if (paramsArray.length > 0) {
      paramsString = `    #(${paramsArray.join(',\n    ')})`
    }

    // construct IO definition
    const IOArray: string[] = []
    const signalArray: string[] = []
    const blasted = this.blastedPorts()
    Object.keys(this.IOs).forEach((key) => {
      if (this.IOs[key].isArray) throw Error(`${key}: Array IOs not supported`)
      IOArray.push(`${attributePrefix(`${this.name}.${key}`, this.IOs[key].attributes)}${this.IOs[key].direction} ${declaredTypeAndRange(`${this.name}.${key}`, this.IOs[key])} ${key}`)
    })
    Object.keys(this.interfaces).forEach((key) => {
      const thisInterface = this.interfaces[key]
      if (thisInterface.role) {
        if (thisInterface.modports) {
          const thisModports = thisInterface.modports[thisInterface.role]
          if (!thisModports) throw Error(`${thisInterface.name} : inconsistent modports`)
          /*
                    Object.keys(thisModports).map((name) => {
                        let thisSignal = thisInterface.signals[name]
                        if(!thisSignal) `${thisInterface.name}: modport missing signal ${name}`
                        let rangeString = ""
                        let signString = (thisSignal.isSigned) ? " signed" : ""
                        if((thisSignal.width || 0) > 1) {
                            rangeString = `[${Number(thisSignal.width)-1}:0]`
                        }
                        IOArray.push(`${thisModports[name]} ${thisSignal.type || 'logic'}${signString} ${rangeString} ${name}`)
                    })
                    */
          if (this.blasted) {
            // noInterfacePorts (types-and-blasted-ports spec §7.2): a plain port per member, and
            // inside, a local instance with the port's name, which the assigns below connect
            for (const b of blasted.filter(b => b.port === key)) {
              IOArray.push(`${b.direction} ${declaredTypeAndRange(`${this.name}.${b.name}`, b.signal)} ${b.name}`)
            }
            signalArray.push(`${thisInterface.svInterfaceName()} ${key}()`)
          } else {
            IOArray.push(`${thisInterface.svInterfaceName()}.${thisInterface.role} ${key}`)
          }
        } else {
          throw Error(`${thisInterface.name} has role/modport inconsistency`)
        }
      } else if (!this.interfaceViews.has(key)) {
        signalArray.push(`${thisInterface.svInterfaceName()} ${key}()`)
      }
    })
    const IOString: string = `   ${IOArray.join(',\n   ')}`

    // construct signal list
    const declaration = (key: string): string | undefined => {
      const thisSignal = this.signals[key]
      if (thisSignal) {
        let arrayString = ''
        let valueString = ''
        if (thisSignal.isArray && ((thisSignal.isArray || 0) > 1)) {
          arrayString = ` [0:${(thisSignal.isArray || 0n) - 1n}]`
        }
        if (thisSignal.type === 'const logic') {
          // a sized literal (WIDTH-1): a bare decimal is a 32-bit integer, and wider values go wrong
          const value = thisSignal.value ?? 0n
          if (typeof value === 'bigint') {
            const magnitude = value < 0n ? -value : value
            valueString = ` = ${value < 0n ? '-' : ''}${thisSignal.width ?? 1}'${thisSignal.isSigned ? 's' : ''}d${magnitude}`
          } else {
            valueString = ` = ${value.toString()}`
          }
        }
        let constPrefix = ''
        if (thisSignal.type instanceof SVType && typeof thisSignal.value === 'bigint') {
          // a typed constant (addConstSignal): its value is a member's name, or '0 (spec §4.4)
          constPrefix = 'const '
          valueString = ` = ${typedValue(`addConstSignal(${key})`, thisSignal.type, thisSignal.value)}`
        }
        return `${attributePrefix(`${this.name}.${key}`, thisSignal.attributes)}${constPrefix}${declaredTypeAndRange(`${this.name}.${key}`, thisSignal)} ${key}${arrayString}${valueString}`
      }
      return undefined
    }
    for (const key of Object.keys(this.signals)) {
      const line = this.signalViews.has(key) ? undefined : declaration(key)
      if (line !== undefined) signalArray.push(line)
    }
    let signalString: string = `   ${signalArray.join(';\n   ')}`
    if (signalArray.length > 0) signalString += ';'
    // noInterfacePorts: each member into its local instance, for an input, or out of it
    if (blasted.length > 0) {
      signalString += '\n   // noInterfacePorts: each interface port\'s members, into or out of its local instance\n' +
        blasted.map(b => b.direction === 'input' ? `   assign ${b.port}.${b.member} = ${b.name};` : `   assign ${b.name} = ${b.port}.${b.member};`).join('\n')
    }

    // one always_ff per clock, reset and enable
    const registers = (blocks: typeof this.rootRegisterBlocks): string => {
      let generatedBody = ''
      for (const sensitivity in blocks) {
        for (const resetCondition in blocks[sensitivity]) {
          for (const enable in blocks[sensitivity][resetCondition]) {
            const regs = blocks[sensitivity][resetCondition][enable]
            let resetString = '   '
            if (resetCondition !== '#NONE#') {
              const resetAssignments: string[] = []
              Object.keys(regs).forEach((key) => {
                const reg = regs[key]
                // console.log(reg)
                // '0 for zero; otherwise a literal sized to the register (WIDTH-1). An unsized
                // literal is a 32-bit integer, so a wider value gets a WIDTH warning. A typed
                // register's is a member's name, or '0 (spec §4.4)
                const resetVal = reg.resetVal ?? 0n
                const qSig = this.findSignal(key, false)
                const sign = qSig?.isSigned === true ? 's' : ''
                const resetLiteral = qSig?.type instanceof SVType
                  ? typedValue(`addRegister(${key})`, qSig.type, resetVal)
                  : resetVal === 0n
                    ? "'0"
                    : `${resetVal < 0n ? '-' : ''}${qSig?.width ?? 1}'${sign}d${resetVal < 0n ? -resetVal : resetVal}`
                resetAssignments.push(`           ${key} <= ${resetLiteral};`)
              })
              resetString =
`     if(${resetCondition})
        begin
${resetAssignments.join('\n')}
        end
      else `
            }

            const enableString = (enable === '#NONE#') ? '' : `if(${enable})`

            const functionalAssigments: string[] = []
            Object.keys(regs).forEach((key) => {
              const reg = regs[key]
              // console.log(reg)
              functionalAssigments.push(`           ${key} <= ${reg.d};`)
            })

            generatedBody +=
`
   always_ff ${sensitivity}
${resetString}${enableString}
        begin
${functionalAssigments.join('\n')}
        end
`
          }
        }
      }
      return generatedBody
    }

    // one submodule instance
    const instance = (moduleInstance: string): string => {
      const thisSubmodule = this.submodules[moduleInstance]
      let paramsBind = ''
      const bindingsArray: string[] = []
      const child = thisSubmodule.module
      const blasted = child.blastedPorts()
      for (const binding in thisSubmodule.bindings) {
        const bound = thisSubmodule.bindings[binding].toString()
        if (child.blasted && child.interfaces[binding]?.role !== undefined) {
          // An interface port of a child with noInterfacePorts: one connection per member of its
          // modport, to that member of this module's interface (types-and-blasted-ports spec §7.3)
          for (const b of blasted) if (b.port === binding) bindingsArray.push(`        .${b.name}(${bound}.${b.member})`)
          continue
        }
        bindingsArray.push(`        .${binding}(${bound})`)
      }
      // An interface port of a child with noInterfacePorts that this module leaves unbound: each
      // input member tied to 0, each output left open, both written (types-and-blasted-ports spec §7.5)
      for (const b of blasted) {
        if (thisSubmodule.bindings[b.port] !== undefined) continue
        const tie = b.signal.type instanceof SVType ? typedValue(`${this.name}: ${moduleInstance}.${b.name}'s tie`, b.signal.type, 0n) : "'0"
        bindingsArray.push(b.direction === 'input' ? `        .${b.name}(${tie})` : `        .${b.name}()`)
      }
      const vParamsArray: string[] = []
      for (const p in thisSubmodule.module.verilogParams) {
        let pString
        if ((typeof thisSubmodule.module.params[p] === 'number') ||
            (typeof thisSubmodule.module.params[p] === 'bigint')) {
          pString = thisSubmodule.module.params[p]?.toString()
        } else if (typeof thisSubmodule.module.params[p] === 'string') {
          pString = `"${thisSubmodule.module.params[p]?.toString()}"`
        }
        if (pString !== undefined) {
          vParamsArray.push(`.${p}(${pString})`)
        }
      }
      if (vParamsArray.length > 0) {
        paramsBind = `#(${vParamsArray.join(',')}) `
      }
      return `
    ${thisSubmodule.module.name} ${paramsBind}${moduleInstance}
      (
${bindingsArray.join(',\n')}
      );
`
    }

    let generatedBody = registers(this.rootRegisterBlocks)
    for (const moduleInstance in this.submodules) {
      if (!this.submoduleViews.has(moduleInstance)) generatedBody += instance(moduleInstance)
    }

    // Each view group, after the top level's RTL: `ifdef / `elsif / `else, one branch per view,
    // each with its own declarations, body, registers, instances and nested groups
    const scopeText = (scope: ViewScope): string => {
      this.currentView = scope
      try {
        const own = (views: Map<string, ViewScope>, keys: string[]): string[] => keys.filter(k => views.get(k) === scope)
        const decls = [
          ...own(this.interfaceViews, Object.keys(this.interfaces)).map(k => `${this.interfaces[k].svInterfaceName()} ${k}()`),
          ...own(this.signalViews, Object.keys(this.signals)).flatMap(k => declaration(k) ?? [])
        ]
        return [
          decls.length > 0 ? `   ${decls.join(';\n   ')};\n` : '',
          scope.body,
          registers(scope.registerBlocks),
          ...own(this.submoduleViews, Object.keys(this.submodules)).map(instance),
          groupsText(scope.groups)
        ].join('')
      } finally {
        this.currentView = undefined
      }
    }
    const groupsText = (groups: readonly ViewGroup[]): string => groups.map(group => {
      const lines: string[] = []
      for (const branch of group.branches) {
        const text = scopeText(branch)
        if ('anyOf' in branch.condition) {
          for (const v of branch.condition.anyOf) lines.push(`\`${lines.length === 0 ? 'ifdef' : 'elsif'} ${v}`, text)
        } else {
          lines.push('`else', text)
        }
      }
      return `\n${lines.join('\n')}\n\`endif\n`
    }).join('')
    const viewText = groupsText(this.viewGroups)

    // returns s with a guaranteed trailing newline, or '' if s is blank
    const opt = (s: string): string => {
      if (!s.trim()) return ''
      return s.endsWith('\n') ? s : s + '\n'
    }

    const moduleString: string =
`module ${this.name} ${paramsString}
   (
${IOString}
   );
${opt(formatParametersAsVerilogComment(this.formatParametersForComment(this.params)))}${opt(this.moduleLocalparams())}${opt(this.moduleTypedefs())}${opt(this.formatPortContractsAsVerilogComment())}${opt(this.formatResetWaiversAsVerilogComment())}${opt(signalString)}
${opt(this.rootBody)}${opt(generatedBody)}${opt(viewText)}
endmodule
`

    // the SV guide's rules, on this module's SV; each submodule checked its own. A module with views
    // is checked with no view defined, then once per set in viewSets(), each time seeing only the
    // RTL, instances and waivers that set compiles. Two sets that compile the same RTL here are
    // checked once.
    // The members of the module's interfaces that are resets (isReset), by `<interface>.<member>`,
    // so that the checks see `negedge apb.PRESETn` as a reset; an interface port's take its modport's direction
    const interfaceResets: ModuleTable['signals'] = {}
    for (const [inst, intf] of Object.entries(this.interfaces)) {
      for (const [member, sig] of Object.entries(intf.signals)) {
        if (sig?.isReset === undefined) continue
        const direction = intf.role === undefined ? undefined : intf.modports?.[intf.role]?.[member]
        interfaceResets[`${inst}.${member}`] = { direction, isReset: sig.isReset }
      }
    }
    const checkWith = (set: ViewSet): void => {
      const defineList = set.defines
      const defines = new Set(defineList)
      const resetBindings: ModuleTable['resetBindings'] = []
      for (const instance in this.submodules) {
        if (!isSelected(this.submoduleViews.get(instance), defines)) continue
        const { module, bindings } = this.submodules[instance]
        for (const port in bindings) {
          if (module.IOs[port]?.isReset) resetBindings.push({ instance, port, binding: bindings[port].toString() })
        }
        // A reset member of a bound interface port of a child with noInterfacePorts, such as an
        // APB port's PRESETn: its plain port binds that member of this module's interface
        for (const b of module.blastedPorts()) {
          const bound = bindings[b.port]
          if (b.signal.isReset !== undefined && bound !== undefined) resetBindings.push({ instance, port: b.name, binding: `${bound.toString()}.${b.member}` })
        }
      }
      const src = defineList.map(d => `\`define ${d}\n`).join('') + moduleString
      try {
        checkModule({
          name: this.name,
          signals: { ...this.IOs, ...this.signals, ...interfaceResets },
          interfaces: Object.keys(this.interfaces),
          interfaceTypes: Object.fromEntries(Object.entries(this.interfaces).flatMap(([inst, intf]) =>
            Object.entries(intf.signals).flatMap(([sig, def]) => def?.type instanceof SVType ? [[`${inst}.${sig}`, def.type]] : []))),
          resetBindings,
          resetWaivers: this.resetWaivers.filter(w => isSelected(this.waiverViews.get(w.register), defines)),
          testbench: moduleString.split('\n').some(line => line.trim() === TESTBENCH_MARKER)
        }, src)
      } catch (e) {
        if (defineList.length === 0 || !(e instanceof Error)) throw e
        throw Error(`${e.message} (${describeSet(set)})`)
      }
    }
    if (check) {
      const checked = new Set([''])
      checkWith({ defines: [] })
      for (const set of viewSets(this.viewGroups)) {
        const key = effectiveKey(this.viewGroups, set)
        if (checked.has(key)) continue
        checked.add(key)
        checkWith(set)
      }
    }

    return moduleString
  }

  /**
   * This module's parameters as localparams, inside their waiver, or '' if it writes none
   * (types-and-blasted-ports spec §6, {@link Module.localparams}). A parameter may not take the
   * name of a port, a signal, an interface or submodule instance, or one of the module's own types
   * or enum members; a clash with a name that only body text declares shows up in lint.
   */
  private moduleLocalparams (): string {
    if (this.importedFiles !== undefined) return ''
    const taken = this.declaredNames()
    for (const [name, what] of typeNames(this.name, Object.values(this.ownTypes), 'the module')) taken.set(name, what)
    const request = (this.constructor as typeof Module).localparams
    return localparamBlock(localparams(this.params, request, taken, this.name).map(l => l.declaration))
  }

  /**
   * This module's own types ({@link Module.addType}) as `typedef`s, each after the types of its own
   * that it uses, or '' if it has none. A type or an enum member may not take the name of a port, a
   * signal, or an interface or submodule instance; a localparam's clash with one throws in
   * {@link moduleLocalparams}.
   */
  private moduleTypedefs (): string {
    const own = Object.values(this.ownTypes)
    if (own.length === 0) return ''
    const taken = this.declaredNames()
    for (const [name, what] of typeNames(this.name, own, 'the module')) {
      const other = taken.get(name)
      if (other !== undefined) throw Error(`${this.name}: ${what} and ${other} share the name ${name}, which the module declares once. Rename one of them`)
    }
    return typeClosure(own).filter(t => t.owner === this).map(t => t.definition().split('\n').map(line => `   ${line}`).join('\n') + '\n').join('')
  }

  // The names this module declares besides its parameters and types, each with what it names:
  // its ports, its signals, and its interface and submodule instances
  private declaredNames (): Map<string, string> {
    const taken = new Map<string, string>()
    for (const name of Object.keys(this.submodules)) taken.set(name, 'a submodule instance')
    for (const name of Object.keys(this.interfaces)) taken.set(name, 'an interface instance')
    for (const name of Object.keys(this.signals)) taken.set(name, 'a signal')
    for (const name of Object.keys(this.IOs)) taken.set(name, 'a port')
    for (const b of this.blastedPorts()) taken.set(b.name, 'a port')
    return taken
  }

  // The body text of the module's top level; a view scope keeps its own
  private rootBody = ''
  // The body builders append to the body of the scope they are called in
  private get body (): string {
    return this.currentView?.body ?? this.rootBody
  }

  private set body (text: string) {
    if (this.currentView !== undefined) this.currentView.body = text
    else this.rootBody = text
  }

  /**
   * set by addSystemVerilogSubmodule() on the module it imports: the files it read, untouched
   * @internal
   */
  protected importedFiles?: ReadonlyArray<{ path: string, text: string }>
  // Set by addSystemVerilogSubmodule() on the module it imports: the real path of the file that
  // declares the module, which is what the name check compares (#122)
  private importedFrom?: string

  // The name record of the check that one name is one definition (#122), keyed `module <name>`
  // or `interface <name>`: for each module and interface name in this module's subtree, this
  // module included, the first object met with that name and its path from this module
  private readonly definitions = new Map<string, { item: Module | Interface, path: readonly string[] }>()
  // Each module that instantiates this one, with the instance's name, so that a name recorded
  // below this module after it was instantiated reaches their records too
  private readonly parents: Array<{ module: Module, instance: string }> = []
  // The interfaces whose packages this module's own text names, declared with usePackage()
  private readonly usedPackages: Interface[] = []
  // The module's own types, by name, in the order addType() added them
  private ownTypes: Readonly<Record<string, SVType>> = {}
  // Set by setNoInterfacePorts(): the module writes its interface ports as plain ports
  private blasted = false
  // Set once the module's ports were read, by addSubmodule(), ports() or writeSystemVerilogFiles(),
  // after which setNoInterfacePorts() throws
  private portsFixed = false

  // The registers of the module's top level; a view scope keeps its own
  private readonly rootRegisterBlocks: Record<string, Record<string, Record<string, Record<string, { d: string, resetVal?: bigint }>>>> = {}
  /** the registers of the scope add* calls go in: registers in different views never share a block @internal */
  protected get registerBlocks (): Record<string, Record<string, Record<string, Record<string, { d: string, resetVal?: bigint }>>>> {
    return this.currentView?.registerBlocks ?? this.rootRegisterBlocks
  }

  // The view scope add* calls go in, or undefined at the module's top level
  private currentView: ViewScope | undefined = undefined
  // The view groups opened at the module's top level, in call order
  private readonly viewGroups: ViewGroup[] = []
  // The scope each signal, submodule instance, local interface bundle and reset waiver declared
  // inside a view belongs to; anything not listed is at the top level
  private readonly signalViews = new Map<string, ViewScope>()
  private readonly submoduleViews = new Map<string, ViewScope>()
  private readonly interfaceViews = new Map<string, ViewScope>()
  private readonly waiverViews = new Map<string, ViewScope>()
  // The names that madeName() gave, each with the name it was made from and what it is
  private readonly madeNames = new Map<string, { name: string, what: string }>()
  // Set by setNullView(): the module's null view, written by writeSystemVerilogFiles()
  private nullView?: { ties: Record<string, bigint> }

  /** @internal */
  protected verilogParams: Record<string, boolean>
}

/** @internal */
export function serialize (obj: any, indent?: number, bigIntSuffix = 'n'): string {
  const serialized = JSON.stringify(obj, function (key, value) {
    if (typeof value === 'bigint') {
      return `0x${value.toString(16)}${bigIntSuffix}`
    }
    return value
  }, indent)
  return serialized
}

/** @internal */
export function deserialize (serialized: string): any {
  const revived = JSON.parse(serialized, (key, value) => {
    const hexPattern = /^0x[0-9a-fA-F]+n$/
    if (typeof value === 'string' && hexPattern.test(value)) {
      return BigInt(value.slice(0, -1))
    }
    return value
  })
  return revived
}

/** @internal */
export default { Module, Sig, Expr }
