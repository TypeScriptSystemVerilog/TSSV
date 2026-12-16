// SV text that the two simulation-only tops share, SimTop and FPGASimTop: string literals, and the
// harness's clocks.
import { type ClockDomain } from './Harness.js'

/** `s` inside an SV string literal: each backslash and each double quote escaped with a backslash. */
export const svString = (s: string): string => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
/** `s` as literal text in a $display format: an SV string with each `%` doubled. */
export const svFormat = (s: string): string => svString(s).replace(/%/g, '%%')

/**
 * The clocks of a harness with `domains`, each on its own net, `clk_<d>`: or, without domains, its
 * one clock, `clk`, of period 10.
 */
export function clockLines (domains: readonly ClockDomain[]): string[] {
  if (domains.length === 0) return ['// Clock', "initial clk = 1'b0;", 'always #5 clk = ~clk;']
  return domains.flatMap(d => {
    const phase = d.phase ?? 0
    return [
      '',
      `// Clock ${d.name}: period ${d.period}${phase === 0 ? '' : `, phase ${phase}`}`,
      'initial begin',
      `  clk_${d.name} = 1'b0;`,
      ...(phase === 0 ? [] : [`  #${phase};`]),
      `  forever #${d.period / 2} clk_${d.name} = ~clk_${d.name};`,
      'end'
    ]
  })
}
