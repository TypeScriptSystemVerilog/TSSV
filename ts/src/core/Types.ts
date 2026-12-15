/**
 * User types for TSSV interfaces: enums, packed structs and packed unions (spike #255,
 * `doc/ideas/types-and-blasted-ports/types-and-blasted-ports-spec.md` §4.4 and §5.2).
 *
 * A type belongs to the interface object whose `types` holds it: the base class links it when the
 * interface's constructor assigns `this.types`. TSSV then names it in full, `<package>::<type>`,
 * and includes the interface's file wherever it is used.
 * @module Types
 */

/** What a type needs of the interface it belongs to */
export interface TypeOwner {
  /** the package's name: the interface's expanded name */
  interfaceName: () => string
}

/** A field of a struct, or a member of a union: a width, or a type */
export interface TypeField {
  /** the field's name */
  name: string
  /** its width in bits, for a plain `logic` field; default 1 */
  width?: number
  /** its type, from this interface or another one */
  type?: SVType
  /** declares a plain field `signed` */
  isSigned?: boolean
}

const STRUCT_OR_UNION_NAME = /^[A-Za-z_][A-Za-z0-9_]*_t$/
const ENUM_NAME = /^[A-Za-z_][A-Za-z0-9_]*_e$/

/** A user type: an enum, a packed struct or a packed union */
export abstract class SVType {
  /** the type's name in its package, such as `word_t` */
  readonly name: string
  /** the interface whose package declares it; set when the interface assigns `types` */
  owner?: TypeOwner

  constructor (name: string) {
    this.name = name
  }

  /** the width in bits */
  abstract get width (): number

  /** the `typedef` that declares it in its package */
  abstract definition (): string

  /** the types it uses directly, in its fields or members */
  abstract fieldTypes (): SVType[]

  /** the package that declares it; throws if it belongs to no interface */
  packageName (): string {
    if (this.owner === undefined) {
      throw Error(`type ${this.name} belongs to no interface: assign it to an interface's types`)
    }
    return this.owner.interfaceName()
  }

  /** its full name, `<package>::<type>`, as every use writes it */
  qualifiedName (): string {
    return `${this.packageName()}::${this.name}`
  }

  /** a reference from inside a package: its own types by name, another package's in full */
  protected refFrom (pkg: TypeOwner, t: SVType): string {
    return t.owner === pkg ? t.name : t.qualifiedName()
  }

  /** a field's declaration inside this type's package */
  protected fieldDecl (f: TypeField): string {
    const pkg = this.owner
    if (pkg === undefined) throw Error(`type ${this.name} belongs to no interface`)
    if (f.type !== undefined) return `${this.refFrom(pkg, f.type)} ${f.name};`
    const w = f.width ?? 1
    return `logic${f.isSigned === true ? ' signed' : ''}${w > 1 ? ` [${w - 1}:0]` : ''} ${f.name};`
  }
}

/** A field's width: its type's, or its own */
export function fieldWidth (f: TypeField): number {
  return f.type !== undefined ? f.type.width : (f.width ?? 1)
}

/** An enum, `typedef enum logic [W-1:0] { A = W'd0, ... } name_e` */
export class Enum extends SVType {
  readonly bits: number
  readonly members: Record<string, bigint>

  /**
   * @param name the type's name, ending in `_e`
   * @param width its width in bits
   * @param members each member's name and value
   */
  constructor (name: string, width: number, members: Record<string, number | bigint>) {
    super(name)
    if (!ENUM_NAME.test(name)) throw Error(`enum ${name}: an enum type's name ends in _e`)
    if (!Number.isInteger(width) || width < 1) throw Error(`enum ${name}: width ${width} is not a positive integer`)
    this.bits = width
    this.members = {}
    for (const [m, v] of Object.entries(members)) {
      const value = BigInt(v)
      if (value < 0n || value >= (1n << BigInt(width))) throw Error(`enum ${name}: ${m} = ${value} doesn't fit ${width} bits`)
      this.members[m] = value
    }
    if (Object.keys(this.members).length === 0) throw Error(`enum ${name}: no members`)
  }

  get width (): number { return this.bits }

  fieldTypes (): SVType[] { return [] }

  definition (): string {
    const items = Object.entries(this.members).map(([m, v]) => `${m} = ${this.bits}'d${v}`)
    return `typedef enum logic${this.bits > 1 ? ` [${this.bits - 1}:0]` : ''} {\n    ${items.join(',\n    ')}\n  } ${this.name};`
  }
}

/** A packed struct; the first field is the most significant */
export class PackedStruct extends SVType {
  readonly fields: TypeField[]
  /** the pad field a union added, if any */
  padBits = 0

  /**
   * @param name the type's name, ending in `_t`
   * @param fields its fields, most significant first
   */
  constructor (name: string, fields: TypeField[]) {
    super(name)
    if (!STRUCT_OR_UNION_NAME.test(name)) throw Error(`struct ${name}: a struct type's name ends in _t`)
    if (fields.length === 0) throw Error(`struct ${name}: no fields`)
    const names = new Set<string>()
    for (const f of fields) {
      if (names.has(f.name)) throw Error(`struct ${name}: field ${f.name} twice`)
      names.add(f.name)
    }
    this.fields = [...fields]
  }

  get width (): number { return this.fields.reduce((w, f) => w + fieldWidth(f), 0) }

  fieldTypes (): SVType[] { return this.fields.flatMap(f => f.type !== undefined ? [f.type] : []) }

  /** adds a pad field at the top, so the struct is `to` bits wide; called by a union */
  padTo (to: number): void {
    const short = to - this.width
    if (short <= 0) return
    let padName = 'pad'
    for (let i = 1; this.fields.some(f => f.name === padName); i++) padName = `pad${i}`
    this.fields.unshift({ name: padName, width: short })
    this.padBits += short
  }

  definition (): string {
    const pad = this.padBits > 0 ? ` // padded by TSSV with ${this.padBits} bits` : ''
    return `typedef struct packed {\n    ${this.fields.map(f => this.fieldDecl(f)).join('\n    ')}\n  } ${this.name};${pad}`
  }
}

/**
 * A packed union. A struct member narrower than the widest gets a pad field at its top; a plain
 * member is widened. Either way the union reports it in its package.
 */
export class PackedUnion extends SVType {
  readonly members: TypeField[]
  /** what padding did, for the package's comment */
  readonly padding: string[] = []

  /**
   * @param name the type's name, ending in `_t`
   * @param members its members
   */
  constructor (name: string, members: TypeField[]) {
    super(name)
    if (!STRUCT_OR_UNION_NAME.test(name)) throw Error(`union ${name}: a union type's name ends in _t`)
    if (members.length === 0) throw Error(`union ${name}: no members`)
    this.members = members.map(m => ({ ...m }))
    const widest = Math.max(...this.members.map(fieldWidth))
    for (const m of this.members) {
      const w = fieldWidth(m)
      if (w === widest) continue
      if (m.type instanceof PackedStruct) {
        m.type.padTo(widest)
        this.padding.push(`${m.name}: ${m.type.name} padded from ${w} to ${widest} bits`)
      } else if (m.type === undefined) {
        m.width = widest
        this.padding.push(`${m.name}: widened from ${w} to ${widest} bits`)
      } else {
        throw Error(`union ${name}: member ${m.name} of type ${m.type.name} is ${w} bits, not ${widest}, and only a struct can be padded`)
      }
    }
  }

  get width (): number { return Math.max(...this.members.map(fieldWidth)) }

  fieldTypes (): SVType[] { return this.members.flatMap(f => f.type !== undefined ? [f.type] : []) }

  definition (): string {
    return `typedef union packed {\n    ${this.members.map(f => this.fieldDecl(f)).join('\n    ')}\n  } ${this.name};`
  }
}

/**
 * Every type that `types` uses, its own and other packages', with each type after the types it
 * uses: the order a package declares them in
 */
export function typeClosure (types: SVType[]): SVType[] {
  const out: SVType[] = []
  const visiting = new Set<SVType>()
  const visit = (t: SVType): void => {
    if (out.includes(t)) return
    if (visiting.has(t)) throw Error(`type ${t.name} contains itself`)
    visiting.add(t)
    for (const f of t.fieldTypes()) visit(f)
    visiting.delete(t)
    out.push(t)
  }
  for (const t of types) visit(t)
  return out
}

/** SystemVerilog's reserved words that a parameter or member name could collide with */
export const SV_KEYWORDS = new Set([
  'alias', 'always', 'always_comb', 'always_ff', 'always_latch', 'and', 'assert', 'assign', 'assume',
  'automatic', 'before', 'begin', 'bind', 'bins', 'binsof', 'bit', 'break', 'buf', 'bufif0', 'bufif1',
  'byte', 'case', 'casex', 'casez', 'cell', 'chandle', 'checker', 'class', 'clocking', 'cmos', 'config',
  'const', 'constraint', 'context', 'continue', 'cover', 'covergroup', 'coverpoint', 'cross', 'deassign',
  'default', 'defparam', 'design', 'disable', 'dist', 'do', 'edge', 'else', 'end', 'endcase', 'endchecker',
  'endclass', 'endclocking', 'endconfig', 'endfunction', 'endgenerate', 'endgroup', 'endinterface',
  'endmodule', 'endpackage', 'endprimitive', 'endprogram', 'endproperty', 'endspecify', 'endsequence',
  'endtable', 'endtask', 'enum', 'event', 'eventually', 'expect', 'export', 'extends', 'extern', 'final',
  'first_match', 'for', 'force', 'foreach', 'forever', 'fork', 'forkjoin', 'function', 'generate', 'genvar',
  'global', 'highz0', 'highz1', 'if', 'iff', 'ifnone', 'ignore_bins', 'illegal_bins', 'implements',
  'implies', 'import', 'incdir', 'include', 'initial', 'inout', 'input', 'inside', 'instance', 'int',
  'integer', 'interconnect', 'interface', 'intersect', 'join', 'join_any', 'join_none', 'large', 'let',
  'liblist', 'library', 'local', 'localparam', 'logic', 'longint', 'macromodule', 'matches', 'medium',
  'modport', 'module', 'nand', 'negedge', 'nettype', 'new', 'nexttime', 'nmos', 'nor', 'noshowcancelled',
  'not', 'notif0', 'notif1', 'null', 'or', 'output', 'package', 'packed', 'parameter', 'pmos', 'posedge',
  'primitive', 'priority', 'program', 'property', 'protected', 'pull0', 'pull1', 'pulldown', 'pullup',
  'pulsestyle_ondetect', 'pulsestyle_onevent', 'pure', 'rand', 'randc', 'randcase', 'randsequence',
  'rcmos', 'real', 'realtime', 'ref', 'reg', 'reject_on', 'release', 'repeat', 'restrict', 'return',
  'rnmos', 'rpmos', 'rtran', 'rtranif0', 'rtranif1', 's_always', 's_eventually', 's_nexttime', 's_until',
  's_until_with', 'scalared', 'sequence', 'shortint', 'shortreal', 'showcancelled', 'signed', 'small',
  'soft', 'solve', 'specify', 'specparam', 'static', 'string', 'strong', 'strong0', 'strong1', 'struct',
  'super', 'supply0', 'supply1', 'sync_accept_on', 'sync_reject_on', 'table', 'tagged', 'task', 'this',
  'throughout', 'time', 'timeprecision', 'timeunit', 'tran', 'tranif0', 'tranif1', 'tri', 'tri0', 'tri1',
  'triand', 'trior', 'trireg', 'type', 'typedef', 'union', 'unique', 'unique0', 'unsigned', 'until',
  'until_with', 'untyped', 'use', 'uwire', 'var', 'vectored', 'virtual', 'void', 'wait', 'wait_order',
  'wand', 'weak', 'weak0', 'weak1', 'while', 'wildcard', 'wire', 'with', 'within', 'wor', 'xnor', 'xor'
])
