// Scoped views: RTL that a module emits under `ifdef, selected by SV macros at build time.
// Module.inView() and Module.views() open a scope; every add* call made inside it is tagged with
// that scope, and emission wraps the scope's RTL in the matching `ifdef / `elsif / `else.
// doc/framework/concepts.md §9.

/**
 * The condition one view scope adds to its enclosing scope: any of `anyOf` defined, or, for the
 * `default` branch of {@link Module.views}, none of `noneOf` defined.
 */
export type ViewCondition =
  | {
    /** the views, any one of which selects the RTL */
    anyOf: readonly string[]
  }
  | {
    /** the views of a `default` branch's group: the RTL is selected when none is defined */
    noneOf: readonly string[]
  }

/** How a view's RTL is checked */
export interface ViewOptions {
  /**
   * whether the view's RTL is linted and checked against the SV guide (default true). A
   * simulation-only view (#232) sets it false: the modules reached only through it are written
   * unchecked, and builds that leave its macro undefined never read them.
   */
  lint?: boolean
}

/** The RTL of one branch of a view group: what the add* calls made inside it wrote */
export class ViewScope {
  /** the RTL text the body builders appended, in call order */
  body = ''
  /** this scope's registers, keyed as {@link Module.addRegister} keys them */
  registerBlocks: Record<string, Record<string, Record<string, Record<string, { d: string, resetVal?: bigint }>>>> = {}
  /** the view groups opened inside this scope, in call order */
  readonly groups: ViewGroup[] = []

  constructor (
    /** the enclosing scope, or undefined for a branch at the module's top level */
    readonly parent: ViewScope | undefined,
    /** what selects this branch */
    readonly condition: ViewCondition) {}

  /** the conditions from the module's top level down to this scope */
  path (): ViewCondition[] {
    return [...(this.parent?.path() ?? []), this.condition]
  }

  /** whether `scope` is this scope or encloses it */
  isWithin (scope: ViewScope): boolean {
    return this === scope || (this.parent?.isWithin(scope) ?? false)
  }
}

/** One inView() or views() call: its branches, in the order they are emitted */
export interface ViewGroup {
  branches: ViewScope[]
}

const viewOptions = new Map<string, Required<ViewOptions>>()
// The named builds, defineBuild()'s registry: each build's views, in definition order
const builds = new Map<string, readonly string[]>()

/**
 * Declares how a view's RTL is checked. A view that is never declared is linted.
 * @param name the view's macro
 * @param options how its RTL is checked
 */
export function defineView (name: string, options: ViewOptions): void {
  checkViewName(name)
  viewOptions.set(name, { lint: options.lint ?? true })
}

/**
 * Declares a named build: views that a project defines together, such as a vendor's view and a
 * low-latency view. Every module that uses any of them is checked with the whole set too, and CI lints
 * it (`<name>.views.json`).
 * @param name the build's name, for messages
 * @param views the views it defines
 */
export function defineBuild (name: string, views: readonly string[]): void {
  // A build name: a letter or underscore, then letters, digits or underscores
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw Error(`defineBuild: ${JSON.stringify(name)} is not a legal build name`)
  if (views.length === 0) throw Error(`defineBuild: build ${name} has no views`)
  views.forEach(checkViewName)
  const twice = views.find((v, i) => views.indexOf(v) !== i)
  if (twice !== undefined) throw Error(`defineBuild: build ${name} names ${twice} twice`)
  const old = builds.get(name)
  if (old !== undefined && old.join(' ') !== views.join(' ')) {
    throw Error(`defineBuild: build ${name} is already defined, as ${old.join(', ')}`)
  }
  builds.set(name, [...views])
}

/** whether a view's RTL is linted: false for a view declared with `lint: false` */
function viewLinted (view: string): boolean {
  return viewOptions.get(view)?.lint ?? true
}

/** whether RTL under `condition` is linted: false if it needs an unlinted view defined */
export function conditionLinted (condition: ViewCondition): boolean {
  return !('anyOf' in condition) || condition.anyOf.every(viewLinted)
}

/** throws unless `name` can be a macro name */
export function checkViewName (name: string): void {
  // A simple SystemVerilog identifier: a letter or underscore, then letters, digits, underscores
  // or `$`. A macro name can't be an escaped identifier.
  if (!/^[A-Za-z_][A-Za-z0-9_$]*$/.test(name)) throw Error(`view ${JSON.stringify(name)} is not a legal macro name`)
}

/** whether the RTL of `scope` (undefined: the module's top level) is compiled with `defines` defined */
export function isSelected (scope: ViewScope | undefined, defines: ReadonlySet<string>): boolean {
  return scope === undefined || scope.path().every(c =>
    'anyOf' in c ? c.anyOf.some(v => defines.has(v)) : c.noneOf.every(v => !defines.has(v)))
}

/** a condition as people read it, for error messages: `view A or B`, `the default branch beside A and B` */
export function describeCondition (condition: ViewCondition): string {
  return 'anyOf' in condition ? `view ${condition.anyOf.join(' or ')}` : `the default branch beside ${condition.noneOf.join(' and ')}`
}

/**
 * Wraps `text` so that it is compiled only when every condition in `path` holds, outermost first.
 * An `anyOf` with several views repeats the text under `ifdef / `elsif, because neither Verilator
 * nor Verible takes an expression after `ifdef.
 */
export function wrapInConditions (path: readonly ViewCondition[], text: string): string {
  const [outer, ...inner] = path
  if (outer === undefined) return text
  const body = wrapInConditions(inner, text)
  if ('anyOf' in outer) {
    return [...outer.anyOf.flatMap((v, i) => [`\`${i === 0 ? 'ifdef' : 'elsif'} ${v}`, body]), '`endif'].join('\n')
  }
  if (outer.noneOf.length === 1) return [`\`ifndef ${outer.noneOf[0]}`, body, '`endif'].join('\n')
  return [...outer.noneOf.map((v, i) => `\`${i === 0 ? 'ifdef' : 'elsif'} ${v}`), '`else', body, '`endif'].join('\n')
}

/**
 * The macro sets that select each branch of `groups` and of the groups nested in them, with
 * `base` defined as well: one set per branch, and one per view of an `anyOf` with several.
 * A `default` branch adds no macro. Sets that would define an unlinted view are left out when
 * `lintedOnly` is set.
 */
export function branchDefines (groups: readonly ViewGroup[], base: readonly string[] = [], lintedOnly = true): string[][] {
  const sets: string[][] = []
  for (const group of groups) {
    for (const branch of group.branches) {
      if (lintedOnly && !conditionLinted(branch.condition)) continue
      const choices = 'anyOf' in branch.condition ? branch.condition.anyOf.map(v => [...base, v]) : [[...base]]
      for (const defines of choices) {
        sets.push(defines)
        sets.push(...branchDefines(branch.groups, defines, lintedOnly))
      }
    }
  }
  return sets
}

/**
 * The header line of a module that only unlinted views reach: written without the SV-guide check,
 * and skipped by `npm run check:generated-sv`'s scans, which match this line
 */
export const UNCHECKED_MARKER = "// tssv: unchecked: only views that aren't linted reach this module"

/** what `<name>.views.json` holds: the sets of macros, besides none, to lint a module's views with */
export interface ViewsManifest {
  /** the module */
  module: string
  /** each set of macros; a named build's set carries its name */
  lint: ViewSet[]
}

/** One set of macros a module with views is checked with */
export interface ViewSet {
  /** the macros it defines */
  defines: readonly string[]
  /** the named build it comes from (`Module.defineBuild()`); none for the set that selects a branch */
  build?: string
}

/** the views that `groups`, and the groups nested in them, test */
function viewsUsed (groups: readonly ViewGroup[], used = new Set<string>()): Set<string> {
  for (const group of groups) {
    for (const branch of group.branches) {
      const condition = branch.condition
      for (const v of 'anyOf' in condition ? condition.anyOf : condition.noneOf) used.add(v)
      viewsUsed(branch.groups, used)
    }
  }
  return used
}

/**
 * The sets of macros, besides none, that a module whose view groups are `groups` is checked and
 * linted with: one per branch ({@link branchDefines}), then each named build that defines a view
 * the groups test. A set that defines an unlinted view is left out, and so is a build with one.
 * A set already listed, in any order, is listed once.
 */
export function viewSets (groups: readonly ViewGroup[]): ViewSet[] {
  const sets: ViewSet[] = branchDefines(groups).map(defines => ({ defines }))
  const used = viewsUsed(groups)
  for (const [build, views] of builds) {
    if (views.some(v => used.has(v)) && views.every(viewLinted)) sets.push({ defines: views, build })
  }
  const seen = new Set<string>()
  return sets.filter(({ defines }) => {
    const key = [...defines].sort().join(' ')
    if (defines.length === 0 || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * The macros of `set` that change what the RTL of a module whose view groups are `groups`
 * compiles, sorted: two sets with the same key compile the same RTL in that module.
 */
export function effectiveKey (groups: readonly ViewGroup[], set: ViewSet): string {
  const used = viewsUsed(groups)
  return set.defines.filter(v => used.has(v)).sort().join(' ')
}

/** how a set is named in a message: `with A, B defined` or `in build X: A, B defined` */
export function describeSet (set: ViewSet): string {
  return `${set.build === undefined ? 'with' : `in build ${set.build}:`} ${set.defines.join(', ')} defined`
}
