/**
 * User types: enums, packed structs and packed unions (types-and-blasted-ports spec §4.4 and
 * §5.2), and SystemVerilog's reserved words.
 *
 * A type belongs to the interface or module whose `addType()` added it. An interface's type is
 * written in the interface's package, and named in full, `<package>::<type>`, everywhere else. A
 * module's type is written as a `typedef` in the module, named bare, and only the module's own
 * signals, constants and text use it.
 * @module Types
 */

/**
 * SystemVerilog's reserved words (IEEE 1800-2017 Annex B). A name TSSV writes as a declaration,
 * such as a module's localparam, must not be one of them.
 */
export const SV_KEYWORDS: ReadonlySet<string> = new Set([
  'accept_on', 'alias', 'always', 'always_comb', 'always_ff', 'always_latch', 'and', 'assert', 'assign',
  'assume', 'automatic', 'before', 'begin', 'bind', 'bins', 'binsof', 'bit', 'break', 'buf', 'bufif0',
  'bufif1', 'byte', 'case', 'casex', 'casez', 'cell', 'chandle', 'checker', 'class', 'clocking', 'cmos',
  'config', 'const', 'constraint', 'context', 'continue', 'cover', 'covergroup', 'coverpoint', 'cross',
  'deassign', 'default', 'defparam', 'design', 'disable', 'dist', 'do', 'edge', 'else', 'end', 'endcase',
  'endchecker', 'endclass', 'endclocking', 'endconfig', 'endfunction', 'endgenerate', 'endgroup',
  'endinterface', 'endmodule', 'endpackage', 'endprimitive', 'endprogram', 'endproperty', 'endspecify',
  'endsequence', 'endtable', 'endtask', 'enum', 'event', 'eventually', 'expect', 'export', 'extends',
  'extern', 'final', 'first_match', 'for', 'force', 'foreach', 'forever', 'fork', 'forkjoin', 'function',
  'generate', 'genvar', 'global', 'highz0', 'highz1', 'if', 'iff', 'ifnone', 'ignore_bins', 'illegal_bins',
  'implements', 'implies', 'import', 'incdir', 'include', 'initial', 'inout', 'input', 'inside', 'instance',
  'int', 'integer', 'interconnect', 'interface', 'intersect', 'join', 'join_any', 'join_none', 'large',
  'let', 'liblist', 'library', 'local', 'localparam', 'logic', 'longint', 'macromodule', 'matches',
  'medium', 'modport', 'module', 'nand', 'negedge', 'nettype', 'new', 'nexttime', 'nmos', 'nor',
  'noshowcancelled', 'not', 'notif0', 'notif1', 'null', 'or', 'output', 'package', 'packed', 'parameter',
  'pmos', 'posedge', 'primitive', 'priority', 'program', 'property', 'protected', 'pull0', 'pull1',
  'pulldown', 'pullup', 'pulsestyle_ondetect', 'pulsestyle_onevent', 'pure', 'rand', 'randc', 'randcase',
  'randsequence', 'rcmos', 'real', 'realtime', 'ref', 'reg', 'reject_on', 'release', 'repeat', 'restrict',
  'return', 'rnmos', 'rpmos', 'rtran', 'rtranif0', 'rtranif1', 's_always', 's_eventually', 's_nexttime',
  's_until', 's_until_with', 'scalared', 'sequence', 'shortint', 'shortreal', 'showcancelled', 'signed',
  'small', 'soft', 'solve', 'specify', 'specparam', 'static', 'string', 'strong', 'strong0', 'strong1',
  'struct', 'super', 'supply0', 'supply1', 'sync_accept_on', 'sync_reject_on', 'table', 'tagged', 'task',
  'this', 'throughout', 'time', 'timeprecision', 'timeunit', 'tran', 'tranif0', 'tranif1', 'tri', 'tri0',
  'tri1', 'triand', 'trior', 'trireg', 'type', 'typedef', 'union', 'unique', 'unique0', 'unsigned', 'until',
  'until_with', 'untyped', 'use', 'uwire', 'var', 'vectored', 'virtual', 'void', 'wait', 'wait_order',
  'wand', 'weak', 'weak0', 'weak1', 'while', 'wildcard', 'wire', 'with', 'within', 'wor', 'xnor', 'xor'
])

/**
 * Where a type is declared: in an interface's package, `{ package: <interface's expanded name> }`,
 * or in a module's own text, `{ module: <module name> }`
 */
export type TypeScope =
  | {
    /** the package's name: the interface's expanded name */
    package: string
  }
  | {
    /** the module's name */
    module: string
  }

/** What a type needs of the interface or module it belongs to: where that declares its types */
export interface TypeOwner {
  /** where the owner declares its types */
  typeScope: () => TypeScope
}

/**
 * The owner of a type, as an error message names it: the package's name, or `module <name>`
 * @internal
 */
export function ownerName (owner: TypeOwner): string {
  const scope = owner.typeScope()
  return 'package' in scope ? scope.package : `module ${scope.module}`
}

/**
 * A field of a struct, or a member of a union: a plain `logic` field of a width, or a field of
 * another type, from the same interface or another one. It has one of `width` and `type`.
 */
export interface TypeField {
  /** the field's name */
  name: string
  /** its width in bits, for a plain `logic` field; default 1 */
  width?: number
  /** its type: an enum, a struct or a union */
  type?: SVType
  /** declares a plain field `signed` */
  isSigned?: boolean
}

/**
 * A value for {@link SVType.pack}: for a plain field, a number or bigint; for an enum, a member's
 * name or its value; for a struct, an object with a value for some of its fields, the others 0;
 * for a union, an object with a value for one of its members. A number or bigint is also taken
 * as a struct's or union's bits as they are.
 */
export type PackValue = number | bigint | string | { [field: string]: PackValue }

/**
 * A value from {@link SVType.unpack}: for a plain field, a bigint; for an enum, the name of the
 * member with that value, or the value if no member has it; for a struct, an object with each
 * field's value; for a union, an object with each member's view of the same bits.
 */
export type UnpackedValue = bigint | string | { [field: string]: UnpackedValue }

/** A field of a struct or union, and where it sits */
export interface FieldPosition {
  /** the field */
  field: TypeField
  /** its lowest bit in the struct or union */
  lsb: number
}

/** What {@link SVType.member} returns: the field a member select names, and where it is */
export interface SelectedField {
  /** the field, with its type or its width */
  field: TypeField
  /** its bit range, counted from bit 0 of the type the select starts from */
  range: BitRange
}

/** A field's bits within its type, `[msb:lsb]` */
export interface BitRange {
  /** the most significant bit */
  msb: number
  /** the least significant bit */
  lsb: number
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_$]*$/

// Throws unless `name` is a legal SystemVerilog identifier that isn't an SV keyword
function checkName (where: string, what: string, name: string): void {
  if (!IDENTIFIER.test(name)) throw Error(`${where}: ${what} ${JSON.stringify(name)} is not a legal SystemVerilog identifier`)
  if (SV_KEYWORDS.has(name)) throw Error(`${where}: ${what} ${name} is an SV keyword`)
}

// `value` as `width` bits, two's complement if `signed`; throws if it doesn't fit
function toBits (where: string, value: PackValue, width: number, signed: boolean): bigint {
  if (typeof value !== 'bigint' && !(typeof value === 'number' && Number.isInteger(value))) {
    throw Error(`${where}: ${JSON.stringify(String(value))} is not a whole number`)
  }
  const v = BigInt(value)
  const low = signed ? -(1n << BigInt(width - 1)) : 0n
  const high = signed ? 1n << BigInt(width - 1) : 1n << BigInt(width)
  if (v < low || v >= high) throw Error(`${where}: ${v} doesn't fit ${width}${signed ? ' signed' : ''} bits`)
  return v < 0n ? v + (1n << BigInt(width)) : v
}

// `width` bits as a value, negative if `signed` and the top bit is set
function fromBits (bits: bigint, width: number, signed: boolean): bigint {
  return signed && (bits >> BigInt(width - 1)) === 1n ? bits - (1n << BigInt(width)) : bits
}

/** A field's width: its type's, or its own */
function fieldWidth (f: TypeField): number {
  return f.type !== undefined ? f.type.width : (f.width ?? 1)
}

// Checks a field or member, and returns a copy of it
function checkField (where: string, f: TypeField, names: Set<string>): TypeField {
  checkName(where, 'field', f.name)
  if (names.has(f.name)) throw Error(`${where}: field ${f.name} is declared twice`)
  names.add(f.name)
  if (f.type !== undefined && (f.width !== undefined || f.isSigned !== undefined)) {
    throw Error(`${where}: field ${f.name} has a type, so it takes no width or isSigned`)
  }
  if (f.width !== undefined && (!Number.isInteger(f.width) || f.width < 1)) {
    throw Error(`${where}: field ${f.name}'s width ${f.width} is not a positive whole number`)
  }
  return { ...f }
}

/**
 * A user type: an enum, a packed struct or a packed union. Every type is packed, and each has a
 * name that is unique among its owner's types. Types are compared by their full names, so two
 * objects that describe one type, from two objects of one interface class with the same
 * parameters, are the same type.
 */
export abstract class SVType {
  /** the type's name in its package, such as `word_t` */
  readonly name: string
  /**
   * The interface or module that declares it, set when its `addType()` adds the type. A type
   * belongs to one owner.
   */
  owner?: TypeOwner

  constructor (name: string) {
    this.name = name
  }

  /** the width in bits */
  abstract get width (): number

  /** the types it uses directly, in its fields or members */
  abstract fieldTypes (): SVType[]

  /** the `typedef` that declares it in its package or module, unformatted */
  abstract definition (): string

  /**
   * The value's bits, for a test that drives a signal of this type.
   * @param value the value ({@link PackValue})
   * @returns the bits, as a bigint of {@link SVType.width} bits
   * @throws `<type>: ...` for a field or member it doesn't have, a member name the enum doesn't
   * have, or a value that doesn't fit
   */
  abstract pack (value: PackValue): bigint

  /**
   * The value of the bits, for a test that reads a signal of this type.
   * @param bits the bits, as a bigint of {@link SVType.width} bits
   * @returns the value ({@link UnpackedValue})
   * @throws `<type>: ...` for bits that don't fit its width
   */
  abstract unpack (bits: bigint): UnpackedValue

  /**
   * The field `name`, and its lowest bit in this type, or undefined if there is no such field.
   * An enum has no fields.
   */
  protected fieldAt (name: string): FieldPosition | undefined {
    void name
    return undefined
  }

  /**
   * The bit range of a field, or of a field of a field, within this type: `'head.dest'` names
   * `dest` in the field `head`. The first field of a struct holds its top bits, and every member
   * of a union holds them all.
   * @param path the field's name, or the names down to it, joined with `.`
   * @returns its range, `[msb:lsb]`, counted from bit 0 of this type
   * @throws `<type>: it has no field <name>`, or `<type>: field <name> is plain, ...`, for a name
   * that isn't a field
   */
  range (path: string): BitRange {
    return this.member(path).range
  }

  /**
   * The field that a member select names, such as `'head.kind'`, and its bit range within this
   * type. A builder takes the width of a member select through a typed signal, such as
   * `word.head.kind`, from it.
   * @param path the field's name, or the names down to it, joined with `.`
   * @returns the field, with its type or its width, and its range, `[msb:lsb]`, counted from bit 0
   * of this type
   * @throws as {@link SVType.range} does
   */
  member (path: string): SelectedField {
    const [name, ...rest] = path.split('.')
    const at = this.fieldAt(name)
    if (at === undefined) throw Error(`${this.name}: it has no field ${name}`)
    if (rest.length === 0) return { field: at.field, range: { msb: at.lsb + fieldWidth(at.field) - 1, lsb: at.lsb } }
    if (at.field.type === undefined) throw Error(`${this.name}: field ${name} is plain, so it has no field ${rest[0]}`)
    const inner = at.field.type.member(rest.join('.'))
    return { field: inner.field, range: { msb: at.lsb + inner.range.msb, lsb: at.lsb + inner.range.lsb } }
  }

  /**
   * The package that declares it: the expanded name of the interface whose `addType()` added it.
   * Undefined for a module's own type, which the module declares in its text.
   * @throws `type <name> belongs to no interface or module: ...` if no `addType()` added it
   */
  packageName (): string | undefined {
    if (this.owner === undefined) {
      throw Error(`type ${this.name} belongs to no interface or module: add it with an interface's or a module's addType()`)
    }
    const scope = this.owner.typeScope()
    return 'package' in scope ? scope.package : undefined
  }

  /**
   * A name that its owner declares, such as its own or an enum member's, as written outside the
   * owner's package: `<package>::<name>` for an interface's type, and `<name>` for a module's
   * @param name the name
   * @returns the name as written
   * @throws as {@link SVType.packageName} does
   */
  qualify (name: string): string {
    const pkg = this.packageName()
    return pkg === undefined ? name : `${pkg}::${name}`
  }

  /**
   * Its full name, as every use outside its package writes it: `<package>::<type>` for an
   * interface's type, and the bare name for a module's own type
   * @throws as {@link SVType.packageName} does
   */
  qualifiedName (): string {
    return this.qualify(this.name)
  }

  /** how this type's owner names `t`: its own types by name, another package's in full */
  protected nameFor (t: SVType): string {
    return t.packageName() === this.packageName() ? t.name : t.qualifiedName()
  }

  /** a field's declaration in this type's definition, with a comment if it has one */
  protected fieldDeclaration (f: TypeField, comment?: string): string {
    const note = comment !== undefined ? `  // ${comment}` : ''
    if (f.type !== undefined) return `${this.nameFor(f.type)} ${f.name};${note}`
    const w = f.width ?? 1
    return `logic${f.isSigned === true ? ' signed' : ''}${w > 1 ? ` [${w - 1}:0]` : ''} ${f.name};${note}`
  }

  /** `bits` checked against the width */
  protected checkBits (bits: bigint): bigint {
    if (bits < 0n || bits >= (1n << BigInt(this.width))) throw Error(`${this.name}: ${bits} doesn't fit ${this.width} bits`)
    return bits
  }

  /** a field's bits from its value */
  protected packField (f: TypeField, value: PackValue): bigint {
    if (f.type !== undefined) return f.type.pack(value)
    return toBits(`${this.name}.${f.name}`, value, f.width ?? 1, f.isSigned === true)
  }

  /** a field's value from its bits */
  protected unpackField (f: TypeField, bits: bigint): UnpackedValue {
    if (f.type !== undefined) return f.type.unpack(bits)
    return fromBits(bits, f.width ?? 1, f.isSigned === true)
  }
}

/**
 * An enum, written as `typedef enum logic [W-1:0] { A = W'd0, ... } <name>;`. Its members are
 * declared beside it, in its package or module, so each member's name is unique there.
 */
export class Enum extends SVType {
  /** each member's name and value */
  readonly members: Readonly<Record<string, bigint>>
  private readonly bits: number

  /**
   * @param name the type's name, ending in `_e`
   * @param width its width in bits
   * @param members each member's name and value; the values are unique
   * @throws `enum <name>: ...` for a name that doesn't end in `_e`, a width that isn't a positive
   * whole number, no members, a member name that isn't a legal identifier or is an SV keyword, or
   * a value that doesn't fit or that two members share
   */
  constructor (name: string, width: number, members: Record<string, number | bigint>) {
    super(name)
    const where = `enum ${name}`
    checkName(where, 'the name', name)
    if (!name.endsWith('_e')) throw Error(`${where}: an enum type's name ends in _e`)
    if (!Number.isInteger(width) || width < 1) throw Error(`${where}: width ${width} is not a positive whole number`)
    this.bits = width
    const byValue = new Map<bigint, string>()
    const out: Record<string, bigint> = {}
    for (const [m, v] of Object.entries(members)) {
      checkName(where, 'member', m)
      const value = toBits(`${where}: member ${m}`, v, width, false)
      const other = byValue.get(value)
      if (other !== undefined) throw Error(`${where}: members ${other} and ${m} share the value ${value}`)
      byValue.set(value, m)
      out[m] = value
    }
    if (byValue.size === 0) throw Error(`${where}: it has no members`)
    this.members = out
  }

  get width (): number { return this.bits }

  fieldTypes (): SVType[] { return [] }

  definition (): string {
    const items = Object.entries(this.members).map(([m, v]) => `${m} = ${this.bits}'d${v}`)
    return `typedef enum logic${this.bits > 1 ? ` [${this.bits - 1}:0]` : ''} {\n  ${items.join(',\n  ')}\n} ${this.name};`
  }

  pack (value: PackValue): bigint {
    if (typeof value === 'string') {
      const v = this.members[value]
      if (v === undefined) throw Error(`${this.name}: it has no member ${value}`)
      return v
    }
    return toBits(this.name, value, this.bits, false)
  }

  unpack (bits: bigint): UnpackedValue {
    this.checkBits(bits)
    return Object.entries(this.members).find(([, v]) => v === bits)?.[0] ?? bits
  }
}

/**
 * A packed struct. The first field is the most significant: it holds the struct's top bits.
 */
export class PackedStruct extends SVType {
  /** its fields, most significant first, with any pad field a union added at the top */
  readonly fields: TypeField[]
  /** the bits of the pad field a union added, or 0 */
  padBits = 0
  // the comment on a field, by its name: who padded it
  private readonly comments = new Map<string, string>()

  /**
   * @param name the type's name, ending in `_t`
   * @param fields its fields, most significant first
   * @throws `struct <name>: ...` for a name that doesn't end in `_t`, no fields, a field name
   * that isn't a legal identifier or is an SV keyword or is declared twice, or a field with both
   * a type and a width, or a width that isn't a positive whole number
   */
  constructor (name: string, fields: TypeField[]) {
    super(name)
    const where = `struct ${name}`
    checkName(where, 'the name', name)
    if (!name.endsWith('_t')) throw Error(`${where}: a struct type's name ends in _t`)
    if (fields.length === 0) throw Error(`${where}: it has no fields`)
    const names = new Set<string>()
    this.fields = fields.map(f => checkField(where, f, names))
  }

  get width (): number { return this.fields.reduce((w, f) => w + fieldWidth(f), 0) }

  fieldTypes (): SVType[] { return this.fields.flatMap(f => f.type !== undefined ? [f.type] : []) }

  /**
   * Adds a pad field at the top, so that the struct is `to` bits wide. A union calls it for a
   * narrower struct member. The field is `pad`, or `pad1`, `pad2`, ... if the struct has a `pad`.
   * @param to the width
   * @param by the union, for the field's comment
   * @returns the pad field's width
   * @throws `struct <name>: ...` if it already belongs to an interface or a module, whose
   * declaration of it would change, or a union already padded it
   */
  padTo (to: number, by: string): number {
    const short = to - this.width
    if (short <= 0) return 0
    if (this.owner !== undefined) {
      throw Error(`struct ${this.name}: union ${by} would pad it, but it already belongs to ${ownerName(this.owner)}, ` +
        'whose declaration of it would change. Build the union before you add the struct with addType(), or pad the struct by hand')
    }
    if (this.padBits > 0) {
      throw Error(`struct ${this.name}: union ${by} would pad it to ${to} bits, but a union already padded it to ${this.width}`)
    }
    let padName = 'pad'
    for (let i = 1; this.fields.some(f => f.name === padName); i++) padName = `pad${i}`
    this.fields.unshift({ name: padName, width: short })
    this.comments.set(padName, `padding by TSSV, for ${by}`)
    this.padBits = short
    return short
  }

  protected fieldAt (name: string): FieldPosition | undefined {
    let lsb = this.width
    for (const field of this.fields) {
      lsb -= fieldWidth(field)
      if (field.name === name) return { field, lsb }
    }
    return undefined
  }

  definition (): string {
    return `typedef struct packed {\n  ${this.fields.map(f => this.fieldDeclaration(f, this.comments.get(f.name))).join('\n  ')}\n} ${this.name};`
  }

  pack (value: PackValue): bigint {
    if (typeof value !== 'object') return this.checkBits(toBits(this.name, value, this.width, false))
    let bits = 0n
    for (const [name, v] of Object.entries(value)) {
      const at = this.fieldAt(name)
      if (at === undefined) throw Error(`${this.name}: it has no field ${name}`)
      bits |= this.packField(at.field, v) << BigInt(at.lsb)
    }
    return bits
  }

  unpack (bits: bigint): UnpackedValue {
    this.checkBits(bits)
    const out: Record<string, UnpackedValue> = {}
    for (const field of this.fields) {
      const { lsb } = this.fieldAt(field.name) as { lsb: number }
      out[field.name] = this.unpackField(field, (bits >> BigInt(lsb)) & ((1n << BigInt(fieldWidth(field))) - 1n))
    }
    return out
  }
}

/**
 * A packed union. Every member has the width of the widest: a narrower struct member gets a pad
 * field at its top ({@link PackedStruct.padTo}), and a narrower plain member is widened.
 * {@link PackedUnion.padding} reports each.
 */
export class PackedUnion extends SVType {
  /** its members */
  readonly members: TypeField[]
  /** what padding did, one line per member it changed */
  readonly padding: string[] = []
  // the comment on a member, by its name: who widened it
  private readonly comments = new Map<string, string>()

  /**
   * @param name the type's name, ending in `_t`
   * @param members its members
   * @throws `union <name>: ...` for a name that doesn't end in `_t`, no members, a member name
   * that isn't a legal identifier or is an SV keyword or is declared twice, a narrower member that
   * is an enum or a union, which can't be padded, or a narrower struct that can't be
   * ({@link PackedStruct.padTo})
   */
  constructor (name: string, members: TypeField[]) {
    super(name)
    const where = `union ${name}`
    checkName(where, 'the name', name)
    if (!name.endsWith('_t')) throw Error(`${where}: a union type's name ends in _t`)
    if (members.length === 0) throw Error(`${where}: it has no members`)
    const names = new Set<string>()
    this.members = members.map(m => checkField(where, m, names))
    const widest = Math.max(...this.members.map(fieldWidth))
    for (const m of this.members) {
      const w = fieldWidth(m)
      if (w === widest) continue
      if (m.type instanceof PackedStruct) {
        const pad = m.type.padTo(widest, name)
        this.padding.push(`${m.name}: struct ${m.type.name} padded from ${w} to ${widest} bits, with ${m.type.fields[0].name} [${pad - 1}:0] at its top`)
      } else if (m.type === undefined) {
        m.width = widest
        this.comments.set(m.name, `widened by TSSV from ${w} bits`)
        this.padding.push(`${m.name}: widened from ${w} to ${widest} bits`)
      } else {
        throw Error(`${where}: member ${m.name} of type ${m.type.name} is ${w} bits, not ${widest}, and only a struct can be padded`)
      }
    }
  }

  get width (): number { return Math.max(...this.members.map(fieldWidth)) }

  fieldTypes (): SVType[] { return this.members.flatMap(f => f.type !== undefined ? [f.type] : []) }

  protected fieldAt (name: string): FieldPosition | undefined {
    const field = this.members.find(m => m.name === name)
    return field === undefined ? undefined : { field, lsb: 0 }
  }

  /**
   * @throws `union <name>: ...` if its members' widths differ: a struct member padded since, for
   * another union
   */
  definition (): string {
    const widths = new Set(this.members.map(fieldWidth))
    if (widths.size > 1) {
      throw Error(`union ${this.name}: its members are ${this.members.map(m => `${m.name} ${fieldWidth(m)}`).join(', ')} bits wide, ` +
        'not one width: a member struct was padded for another union since')
    }
    return `typedef union packed {\n  ${this.members.map(m => this.fieldDeclaration(m, this.comments.get(m.name))).join('\n  ')}\n} ${this.name};`
  }

  pack (value: PackValue): bigint {
    if (typeof value !== 'object') return this.checkBits(toBits(this.name, value, this.width, false))
    const entries = Object.entries(value)
    if (entries.length !== 1) throw Error(`${this.name}: a union's value names one member, not ${entries.length}`)
    const [[name, v]] = entries
    const at = this.fieldAt(name)
    if (at === undefined) throw Error(`${this.name}: it has no member ${name}`)
    return this.packField(at.field, v)
  }

  unpack (bits: bigint): UnpackedValue {
    this.checkBits(bits)
    return Object.fromEntries(this.members.map(m => [m.name, this.unpackField(m, bits)]))
  }
}

/**
 * Every type that `types` uses, its own and other owners', each after the types it uses: the
 * order a package or a module declares its own in
 */
export function typeClosure (types: readonly SVType[]): SVType[] {
  const out: SVType[] = []
  const seen = new Set<SVType>()
  const visit = (t: SVType): void => {
    if (seen.has(t)) return
    seen.add(t)
    for (const f of t.fieldTypes()) visit(f)
    out.push(t)
  }
  for (const t of types) visit(t)
  return out
}
