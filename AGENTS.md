# AGENTS.md — TSSV

## Project Overview

TSSV (TypeScript SystemVerilog) is a meta-HDL framework that generates synthesizable SystemVerilog from TypeScript. Designers write TypeScript classes that extend `Module`, then call `writeSystemVerilogFiles()` to emit `.sv` files — similar to Chisel for Scala, but targeting SystemVerilog designers. TSSV also provides a framework for block testbenches whose harness is synthesizable (`ts/src/tb/`, `doc/framework/testbench.md`). Out of scope: a simulator of its own, formal verification, synthesis, and place-and-route.

## Repo Structure

```
ts/src/core/          Framework base classes: Module, Sig, Expr, Interface, Registers; the types of an interface's package (Types.ts: Enum, PackedStruct, PackedUnion)
ts/src/modules/       Pre-built parameterized modules, one folder each (FIR, SRAM, SFIFO, AFIFO, ROM, LZC, LFSR, AXI4XBar, shift, IpXactComponent, APB_to_Memory, AXI4Lite_to_Memory, ...)
ts/src/interfaces/    Signal-bundle definitions — AMBA 2–5 (100+ specs), TileLink, Memory
ts/src/tools/         CLI utilities: xml_interface_build (XML→TSSV)
ts/src/tb/            Testbench framework, tier 1 (tssv/lib/tb/...): SimTop, FPGATop (a harness's top on an FPGA) with its register map and simulation, Harness, PatternMemory with its record layouts (patternRecord) and pattern file writer (patternFile), VectorPlayer, VectorChecker, WaveDrom replay vectors (wavedromVectors), directed tables written as rows (directedTable), the record-stream injector and checker (RecordInjector, RecordChecker, recordStream), Throttle, TrafficPhases, the testbench marker (markTestbench). Throttle and the record streams use LFSR, a building block in ts/src/modules/
ts/test/              Runnable demo scripts; each writes its output under sv-examples/
ts/test/models/       Shared test helpers: Memory bus models (slave, master BFM), a generator of self-checking RegisterBlock testbenches, lint wrappers, the include guard for hand-written SV (`guardSV`), reading back emitted SV (`emitted`), the one filelist for a testbench outside `sv-examples/`
ts/doc-examples/core/ One script per builder example in the core's reference (npm run docs:examples); not tests
ts/test/tb/           Example testbenches on the testbench framework: an LFSR check from pattern files, PatternMemory in both modes, the record streams, and SliceOrder, SliceCycle, SFIFOWave (an SFIFO timing-diagram replay) and LoadBus, built by the testbench generator from configuration and testcase files
out/                  Compiled JS — git-ignored, rebuilt with npx tsc
sv-examples/          Generated SystemVerilog — git-ignored, each test regenerates its own; never hand-edit
verilatorTB/          Verilator simulation harness with C++ driver and GTKWave script
doc/framework/        How the framework works and how to use it: concepts, register blocks,
                      core API reference, simulation, block testbenches
doc/interfaces/       Writing interface classes (signal bundles)
doc/reference/        Generated API reference for the core (npm run docs) — never hand-edit
doc/examples/core/    SV the builder examples emit, which the reference includes (npm run docs:examples) — never hand-edit
doc/modules/          One folder per module: doc/modules/<Module>/<Module>-spec.md
doc/templates/        Templates for new docs (module spec, TB spec)
doc/tutorials/        Worked examples (FIR, end to end)
doc/tools/            CLI tool docs
doc/ideas/            Design notes and spike specs, each marked with its status
doc/rtl-style/        Style guides for the emitted SV and for the TypeScript, with their checks
doc/process/          Repo process specs (issue-workflow.md)
scripts/              Helper scripts, among them gen-sv (regenerate SV and diff it against a base), rtl-pr (open an issue's RTL PR) and the other rtl-* scripts behind the "Generated RTL reviewed" check and the rtl-main job, test-skips.sh (tests runAllTests.sh and gen-sv skip), the testbench checks check-harness.mjs and check-test-structure.mjs, and check-port-contracts.mjs, which checks the port contracts modules declare; a project runs all three through its link to TSSV. view-sets.mjs gives lint-sv.sh the sets of views to lint each unit with
fpga/synth/           Vivado synthesis of any FPGATop the testbench generator wrote: stage it with prep.sh, run run.sh where Vivado is
ci/image/             CI toolchain image (tssv-ci): Dockerfile, VERSION tag, smoke test
.github/              Issue forms, PR template, commit template, workflows (test.yml, ci-image.yml, docs-reference.yml, dco.yml)
```

Docs live under `doc/`, never under `ts/`. A module's spec is always at
`doc/modules/<Module>/<Module>-spec.md`, named with the module's exact class name, and the
module class's JSDoc points to it with `@see`. The spec's `Source:` header names the module's
folder, `ts/src/modules/<Module>/`, however many files it holds.

## Key Documents

| Document | Authoritative For |
|---|---|
| `ts/src/core/Base.ts` | All builder APIs: `addSignal`, `addRegister`, `addSubmodule`, `addCombAlways`, etc. |
| `doc/reference/README.md` | The core's API reference (`Base.ts`, `Registers.ts`, `SVModuleHeader.ts`, `SVFileList.ts`, `Paths.ts`, `PortContract.ts`, `Types.ts`, and the `Memory` interface): one markdown page per file, generated from the JSDoc by `npm run docs`. Never hand-edit |
| `doc/framework/concepts.md` | How a module is elaborated and emitted: parameters and module naming, `Sig`/`Expr` and signal metadata, interfaces and binding checks, an interface's package with its constants and types, typed signals and ports, `usePackage()`, `noInterfacePorts` and which Yosys front end a typed design needs, submodule binding (`autoBind`, `createMissing`, `autoWidthExtension`), `addRegister` grouping, emission one guarded file per module (`writeSystemVerilogFiles`) and building it with `USE_INCLUDES`, port contracts and their check, the Verible formatter, importing SV, views (RTL under `` `ifdef ``: `inView`, `views`, named builds, the checks and `views.json` for each view, the null view). Read before changing `ts/src/core/` |
| `doc/framework/registers.md` | `RegisterBlock`: register types and the logic they generate, the YAML → `scripts/gen_regblock.sh` flow, RALF output (`writeRALF`), current limitations |
| `doc/interfaces/adding-an-interface.md` | Writing an interface class: the signal/modport pattern (`AXI4.ts`), its types and constants, AMBA file naming, generating a draft from IP-XACT XML with `xml_interface_build` |
| `doc/framework/simulation.md` | The `verilatorTB/` flow: TS → SV → Verilator → VCD → GTKWave, Makefile variables, driver macros |
| `doc/framework/testbench.md` | Block testbenches on the framework in `ts/src/tb/`: a synthesizable harness under the sim-only `SimTop`, the three tiers and their import rule, the tier-1 components, pattern memories and their two modes, the cycle tables' timing, record streams (the injector, the checker's modes, LFSR payloads, ties, throttling), pass and fail, simulation-only checks, clock domains, the testbench generator (the DUT configuration file and its schema, a harness built from a configuration and a testcase, the load port, SimTop's loader, the output and `regression.txt`, what it checks, the TB spec), the checks `check-harness`, `check-test-structure` and `check-port-contracts` and how a project runs them, writing a testbench, the evidence that each check can fail |
| `doc/framework/fpga-top.md` | `FPGATop`, which runs a harness on an FPGA: building one, running a testcase from a host, the register map, what a board supplies, how signals cross clocks, and how it is tested |
| `doc/framework/pattern-files.md` | The pattern file format, for a generator in any language: record layouts from an interface, the header and object comments, underscores between fields, hex padding and digit groups, a checker's `care` field, the testcase manifest and what its reader refuses, and how a preloaded or reloaded memory loads them |
| `doc/framework/examples/StreamSlice-tb-spec.md` | SliceOrder's TB spec, the testbench generator's example, written from the TB spec template |
| `doc/modules/<Module>/<Module>-spec.md` | One per module in `ts/src/modules/`: parameters, IOs, behavior, timing, test plan |
| `doc/templates/module-spec-template.md` | The template for a new module's spec |
| `doc/templates/tb-spec-template.md` | The template for a DUT's TB spec, `doc/modules/<DUT>/<DUT>-tb-spec.md`: block diagram, clocks, configurations, each interface's pattern format, testcases, checks, how outputs are matched, run modes, evidence |
| `doc/tutorials/fir.md` | FIR walkthrough: every construct in the module and its testbench, then compile, generate and simulate |
| `doc/rtl-style/README.md` | Index of the two style guides and their checks (`npm run check:rtl-style`) |
| `doc/rtl-style/sv-style/sv-coding-style.md` | SV guide: rules for the SystemVerilog a module emits (`COMB`, `SEQ`, `RST`, `LATCH`, `WIDTH`, `SYN`, `LINT`, `PKG` rule IDs) |
| `doc/rtl-style/tssv-style/tssv-coding-style.md` | TSSV guide: rules for the TypeScript that generates it: parameters and widths, module structure, builder choice, naming, tests (`PARAM`, `MOD`, `BUILD`, `IDENT`, `TEST` rule IDs) |
| `doc/ideas/body-formatting-spike-spec.md`, `doc/ideas/body-formatting-spike-implementation-plan.md` | Why and how `addBody()` and the Verible formatter were added (implemented) |
| `doc/ideas/scoped-views-spike.md` | Scoped views (#109 proposal, implemented by #247): RTL that only some builds compile, under `` `ifdef ``. The API and the emission rule for each open point, each with an example and the SV it emits; the null view and how a build picks it up; the alternatives considered. `doc/framework/concepts.md` §9 describes the code |
| `doc/ideas/types-and-blasted-ports/types-and-blasted-ports-spec.md` | Packages for interfaces, typed ports and blasted interface ports (#255 proposal, implemented by epic #257): an interface's file holds a package with its constants and its enums, packed structs and unions, if it has any, and its SV interface as `{NAME}_intf`; modules use the types on ports and in their text (`usePackage()`), write their parameters as localparams, and can write their interface ports as plain ports (`noInterfacePorts`); names on #179 and #122; the tool results, including which Yosys front end a typed design needs, the spike's findings, and the epic's tasks. Its examples, each with a `check.sh`, are in `examples/` beside it. `doc/framework/concepts.md` §2 and §4 describe the code |
| `doc/process/issue-workflow.md` | Issue-driven workflow: Issue Types, templates, branch/commit/PR conventions, AC gating, the merge method, stacked PRs and where a change asked for in a stacked PR's review goes |
| `README.md` | Machine setup (agent-first; pinned Node/Verible/Verilator), quick-start demo, roadmap |
| `CONTRIBUTING.md` | The license (Apache-2.0) and the DCO sign-off every commit needs, including the rule for commits an agent writes |
| `CLAUDE.md` | Notes specific to Claude Code as a tool; defers to this file for everything else |

## GitHub Issue-Driven Workflow

All work — human- or agent-initiated — is tracked through a GitHub issue with explicit
Acceptance Criteria (AC), implemented on a branch named after that issue, and merged via a
PR that closes it only once every AC item is verified true. `doc/process/issue-workflow.md`
is the authoritative spec; this section is the operating procedure an agent follows.

**Tooling**: `gh` CLI, authenticated as the human operator's own account with `repo` scope
(`gh auth status` to check). No separate bot credentials.

**Classification**:
- **Type** — native Issue Type, exactly one, org-level: `Idea`, `Epic`, `Task`, `Subtask`,
  `Bug`, `Docs`, `Spike`, `Chore`. Set with `gh issue create --type <Type>` or
  `gh issue edit <n> --type <Type>`. `--template` only seeds the body text — it does *not*
  apply the template's `type:` key, so always pass `--type` explicitly from the CLI.
- **Status** — exactly one, on the [TSSV project board](https://github.com/orgs/TypeScriptSystemVerilog/projects/4),
  not a label: `Triage` → `Ready` → `In Progress` → `In Review` (or `Blocked` at any
  point) → `Done`. Issues are auto-added to the board when filed. Closing an issue sets
  `Status = Done` automatically and vice versa, so never track doneness separately.
  Editing Status from the CLI needs the `project` scope (`gh auth refresh -s project`,
  then `gh project item-edit`); the board UI is the normal path.
- **Labels** — none required; Type carries the classification. Stock labels (`duplicate`,
  `wontfix`, `question`, `good first issue`, `help wanted`) are still fine as attribute tags.
- **Relationships** — native sub-issues for hierarchy (`gh issue edit <child> --parent <n>`)
  and native dependencies for real blockers (`gh issue edit <n> --add-blocked-by <m>`).
  Don't record either as prose in the body.

**Lifecycle an agent runs, end to end:**

1. **Create the issue.** When a human prompts new work in chat, turn it into an issue
   before writing any code: `gh issue create --type <Type> --template <type>.yml` (or fill
   the same fields via `--body`). Every issue must have an Acceptance Criteria checklist of
   concrete, checkable items — not "works correctly." If it's a child of an epic or a
   larger task, link it with `gh issue edit <n> --parent <parent>`.
2. **Branch.** `git checkout -b <type>/<issue-number>-<kebab-slug> --no-track origin/main`
   (never work on `main` directly). The `--no-track` matters: without it the branch's
   upstream is `origin/main`, and a push that targets the upstream lands on `main`. If the
   work needs another open PR's branch, start from that branch instead and stack the PR on
   it (`doc/process/issue-workflow.md` §8). Assign the issue
   (`gh issue edit <n> --add-assignee @me`) and backfill the branch into the issue body's
   `Links` field (`doc/process/issue-workflow.md` §5).
3. **Implement**, committing with the template in `.github/COMMIT_TEMPLATE.txt`:
   `<type>(#<issue>): <summary>` where `<type>` is a Conventional-Commits tag (`feat`,
   `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, `build`) describing the diff,
   independent of the issue's Issue Type. Commit with `git commit -s`: every commit needs a
   DCO sign-off, and the `dco` check fails a PR without one. The sign-off carries the git
   identity of the person running the session, never the agent's own (`CONTRIBUTING.md`).
4. **Narrate progress as issue comments**, not by rewriting the issue body: what was tried,
   decisions/deviations from the original scope.
5. **Open the PR** with `gh pr create` (`--base <parent-branch>` for a stacked PR),
   following `.github/PULL_REQUEST_TEMPLATE.md`: body has `Closes #<issue-number>`,
   reproduces the Acceptance Criteria checklist from the issue, and states the test plan
   (commands actually run). If the PR changes generated DUT RTL, run `scripts/rtl-pr`, which
   opens its RTL PR, and name that PR in the description; if not, say so
   (`doc/process/issue-workflow.md` §5, "Showing the generated SV"). Backfill the PR into the
   issue's `Links` field.
6. **Verify AC before checking any box.** Run the build/tests/lint the checklist calls for
   (`npx tsc`, `node out/test/test_<Name>.js`, `bash runAllTests.sh`, `npx eslint .`,
   `npm run check:docs`, `verilator --lint-only ...`), confirm the actual output, then check
   boxes in the PR description accordingly.
7. **Hand off for merge — do not merge unilaterally.** Merging is the human's call. Report
   the PR as ready and wait. If a review asks for a change to a PR that has others stacked
   above it, the change goes in that PR or on top of the stack, whichever disrupts the stack
   less (`doc/process/issue-workflow.md` §8, "A change asked for in review"). Merge with
   **Create a merge commit**, not squash or rebase: it keeps each commit as it was reviewed, and
   a PR stacked on this one keeps showing only its own commits (`doc/process/issue-workflow.md`
   §8, "Stacked PRs"). Once merged, confirm the issue auto-closed via `Closes #`.

## Conventions

- **Naming**: module classes PascalCase; TypeScript variables and parameters camelCase; SV ports and signals lower snake_case (TSSV guide IDENT-1, IDENT-2); interface files follow exact AMBA spec naming (e.g. `AXI4-Lite.ts`)
- **Generated files**: `sv-examples/`, `doc/reference/`, `doc/examples/`, and `out/` must never be manually edited. `doc/reference/` and `doc/examples/` are committed: after changing the core's API, its JSDoc or a builder example, run `npm run docs:examples` and then `npm run docs`, and commit the result in the same PR
- **New module pattern**: see "Adding a New Module" under Core Architecture below
- **Docs**: every doc lives under `doc/` and is listed in Key Documents above; no `.md` files under `ts/`. A module's spec is `doc/modules/<Module>/<Module>-spec.md`. `npm run check:docs` checks both
- **RTL coding style**: a module follows both style guides. Its TypeScript follows the TSSV guide, `doc/rtl-style/tssv-style/tssv-coding-style.md`. The SV it emits, especially `addCombAlways()`/`addSequentialAlways()`/`addLatchAlways()` bodies, follows the SV guide, `doc/rtl-style/sv-style/sv-coding-style.md`. Cite rule IDs (e.g. `BUILD-4`, `COMB-2`) in reviews and lint waivers
- **Code style**: `eslint-config-love` (strict TS). Notable disabled rules: `strict-boolean-expressions`, `prefer-nullish-coalescing`, `naming-convention`. Run `npx eslint .` before committing
- **TypeScript**: strict mode, and `noUncheckedIndexedAccess` is on, so array accesses return `T | undefined`; handle accordingly. Module system `NodeNext` (ESM), target ES2020
- **Paths**: TSSV doesn't resolve a path it's given against the cwd. A path to `addSystemVerilogSubmodule()` or `IpXactComponent` starts with a root, as in `'$TSSV_ROOT/ts/test/leaf.sv'`, or is otherwise absolute; a relative one throws. `TSSV_ROOT` (`ts/src/core/Paths.ts`) is the root of the running checkout, and loading TSSV sets `$TSSV_ROOT` to it. Node's `fs` doesn't expand `$NAME`: use `expandPath()` before your own `fs` calls, and write `'$TSSV_ROOT/...'`, not the expanded path, where a path ends up in emitted SV. `doc/framework/concepts.md` §8

## Core Architecture

### Module (`ts/src/core/Base.ts`)
Every TSSV component extends `Module`. A module is constructed with:
- `params` — typed parameter bag; drives parameterization, and the module name is derived from its values. Only a class that opts in (`static takesName = true`, parameters extending `NamedParameters`) takes a `name` instead (#179, `doc/framework/concepts.md` §2)
- `IOs` — port map (`{ name: { direction, width } }`)
- `signals` — internal wire declarations
- `body` — optional raw SV string

Builder methods add logic inside the constructor. Nothing is emitted until `writeSystemVerilogFiles()`:

| Method | Purpose |
|---|---|
| `addSignal()` | Declare internal signals |
| `addRegister()` | Create a DFF with clock/reset/enable bindings |
| `addCombAlways()` / `addSequentialAlways()` / `addLatchAlways()` | Add always blocks |
| `addAssign()` | Continuous assignment |
| `addSubmodule()` / `addSystemVerilogSubmodule()` | Instantiate a child `Module`, or existing SV files (paths, or `.f` filelists), with port bindings |
| `addMultiplier()`, `addAdder()`, `addMux()`, etc. | Arithmetic/logic primitives |
| `addInterface()` | Add an `Interface` bundle to the module |
| `usePackage()` | Declare an interface's package that the module's own text names; its `ref()` writes a name in full |
| `addType()` | Declare a type that only the module's own logic uses, such as a state machine's state enum, written as a `typedef` in the module (TSSV guide MOD-7). An interface declares its types with its own `addType()` |
| `setNoInterfacePorts()` | Write the module's interface ports as plain ports, `<port>_<member>` |
| `addBody()` / `addBodyLine()` | Append raw SV to the module body |
| `writeSystemVerilogFiles()` | Write the module and everything it reaches, one guarded file per module and interface; build with `+define+USE_INCLUDES +incdir+<dir> <dir>/<top>.sv`. It is the only way to emit SV |

### Interface (`ts/src/core/Base.ts`)
`Interface` wraps a group of signals with modports. An instance's role picks one of its modports (`inward` or `outward`; the generated AMBA5 `*_rtl.ts` classes use `master`/`slave`). An instance without a role is a local bundle, not a port. Interfaces in `ts/src/interfaces/` follow this pattern: each file defines a class with `signals` and `modports`, and adds any types with `addType()`. Each interface writes one file, `{NAME}.sv`, holding the package `{NAME}` with its constants and types, and the SV interface `{NAME}_intf`; a module can type its ports with the package's types, or write its interface ports as plain ports with `setNoInterfacePorts()`. How roles, SV type names, binding checks, packages and types work is in `doc/framework/concepts.md` §4; how to write a new one, its types and constants included, is in `doc/interfaces/adding-an-interface.md`.

### Signals and Expressions
- `Sig` — a named signal reference
- `Expr` — a string expression (combinational), used in assignments and bindings

### Adding a New Module
1. Create `ts/src/modules/<Module>/<Module>.ts` (plus an `index.ts` re-export, like the existing modules) and extend `Module`
2. Define a typed `Parameters` interface
3. Declare IOs as a port map
4. In the constructor, build logic with `add*()` methods
5. Add a test in `ts/test/modules/test_<Module>.ts` that instantiates the class and writes each configuration's SV under `sv-examples/<Module>/dut/<instance>/` with `writeSystemVerilogFiles()`. A `dut/` folder holds only the configuration's design, never a testbench: its testbench files go beside it, such as in `sv-examples/<Module>/tb/`. A testbench the testbench generator builds gets its DUT from `buildDut` (doc/framework/testbench.md)
6. `npx tsc && node out/test/modules/test_<Module>.js` to generate and inspect the SV output
7. Follow `doc/rtl-style/tssv-style/tssv-coding-style.md` for the TypeScript and `doc/rtl-style/sv-style/sv-coding-style.md` for every SV string you write, especially `addCombAlways()`/`addSequentialAlways()` bodies, and lint the output with `verilator --lint-only -Wall +define+USE_INCLUDES +incdir+<dir> <dir>/<top>.sv`
8. Write its spec from `doc/templates/module-spec-template.md` at `doc/modules/<Module>/<Module>-spec.md`, add `@see doc/modules/<Module>/<Module>-spec.md` to the class's JSDoc, and set `static spec = 'doc/modules/<Module>/<Module>-spec.md'` on the class, which names the spec in the file header of each file it generates (`doc/framework/concepts.md` §7)

## Current Implementation State

| Area | Status | Notes |
|---|---|---|
| Core framework (`Base.ts`, `Registers.ts`) | Complete | `Module` base class with the full builder API. Emits SV one guarded file per module and interface with `USE_INCLUDES` submodule includes (`writeSystemVerilogFiles()`, #172), the only way to emit SV since the single-string API was removed (#188). Views: RTL under `` `ifdef `` that only some builds compile, checked and linted with each set of views, and null views (#247; `doc/framework/concepts.md` §9). Names: a class opts in to `name` (`static takesName = true`, #179), and one name is one definition, checked during elaboration (#122). Packages, types and blasted ports (epic #257; `doc/framework/concepts.md` §2 and §4): each interface's file holds a package `{NAME}` with its parameters as constants and its enums, packed structs and unions, if it has any, beside its SV interface `{NAME}_intf`; typed ports and signals, with the type checked on bindings, reset checks and written values; a module's own types, with `addType()`, as an interface's are added (#313); `usePackage()` for a module's own text; a module's parameters as localparams; and `setNoInterfacePorts()`, which writes a module's interface ports as plain ports and its parents' bindings member by member |
| AMBA 2–5 interfaces | Complete | 100+ files across AHB, APB, ATB, AXI, AXI4, ACE, CHI, CXS, LPI, GFB, LTI, P/Q-Channel |
| TileLink + Memory interfaces | Complete | |
| Built-in modules | Complete | FIR, SRAM, SFIFO, AFIFO, TwoClockRegFile, GrayPointer, CDCSynchronizer, ROM, LZC, LFSR, AXI4XBar, shift, IpXactComponent, APB_to_Memory, AXI4Lite_to_Memory |
| CLI tools | Complete | `xml_interface_build` |
| Verilator simulation harness | Complete | `verilatorTB/` — full TS→SV→binary→VCD flow |
| Testbench framework (`ts/src/tb/`) | Tier 1, pattern memories, record streams | `SimTop`, `Harness`, `VectorPlayer`, `VectorChecker`, `wavedromVectors`, `markTestbench`, and the checks `check-harness` and `check-test-structure` (#196). `PatternMemory`, preloaded or reloaded, and the pattern file writer; the cycle tables read pattern memories (#197). `RecordInjector` and `RecordChecker` (inOrder, perSource, cycleExact, ties), LFSR payloads, `Throttle` and `TrafficPhases` (#198). Clocks and resets for several domains, with a two-domain AFIFO example (#199). Ready isolation as a port contract, `addNoCombinationalPathContract()`, checked by `check-port-contracts` (#201). The testbench generator from DUT configuration files and testcases, a harness's load port and SimTop's loader for reloaded mode in simulation, and the TB spec template (#200); cycle tables built by the generator, from testcases that name their configurations (#223), in both modes (#225). Tier 1's `Lfsr` (xorshift) replaced by the `LFSR` module (`ts/src/modules/LFSR/`: any width, a polynomial library to width 168, a maximal-length check, an advance of any number of shifts per step, and `LFSRModel`), which tiers 1 and 2 may import as a building block (#210). Directed cycle tables written as rows, a pattern-file object per case (`directedTable`, #226). Simulation-only checks in a harness, `Harness.simOnly()`, in the builds that define `TSSV_SIM` and out of the synthesizable harness (#232). `FPGATop`, a harness's top on an FPGA: its load port and result on an AXI4-Lite port, with a register map, a simulation of it, and Vivado synthesis scripts (#202) |
| Verible integration | Complete | Default formatter for emitted SV (`ts/src/tools/formatters/verible.ts`); SV import header parser (`ts/src/core/SVModuleHeader.ts`); SV-guide check of each emitted module (`ts/src/core/ModuleBody.ts` reads it, `ts/src/core/ModuleCheck.ts` checks it) |
| RTL style guides (`doc/rtl-style/`) | Complete | SV guide and TSSV guide, each with its checks (`npm run check:rtl-style`). The core and every module follow both (#59): `writeSystemVerilogFiles()` checks each module it emits, and `npm run check:generated-sv` fails on any finding in the SV the test scripts generate. CI runs both |
| API reference (`doc/reference/`) | Core only | Markdown generated from the core's JSDoc by `npm run docs`; CI fails a PR whose reference is stale. Modules, interfaces and tools aren't covered yet |
| Formal test runner | Not implemented | Tests are standalone scripts run via `node out/test/test_<Name>.js`; `runAllTests.sh` runs them all |
| CI | Complete | `.github/workflows/test.yml`, in the `tssv-ci` image: build, ESLint, `runAllTests.sh`, `npm run lint:sv`, `npm run check:generated-sv`, `npm run check:port-contracts`, the RTL-style checks, and the `verilatorTB/` testbenches (`sfifo_sim`, `sram_sim`, `twoclockregfile_sim`, `cdcsynchronizer_sim`, `graypointer_sim`, `afifo_sim`, `regblock_read_sim`, `regblock_types_sim`, `registers_sim`, `fir_sim`, `lzc_sim`, `shift_sim`, `apb_to_memory_sim`, `rom_sim`), `npm run check:test-structure`, and the testbench framework's examples (`tb_examples_sim`) and generated testbenches (`tb_regression_sim`), and the runs that must fail (`tb_failing_sim`). Runs on PRs and on pushes to `main` |

## Common Tasks — Where to Start

- **Adding a new module**: read `doc/framework/concepts.md` (how elaboration, binding and emission fit together), `ts/src/core/Base.ts` (builder API), `doc/rtl-style/tssv-style/tssv-coding-style.md` (rules for the TypeScript), `doc/rtl-style/sv-style/sv-coding-style.md` (rules for the emitted SV), then `ts/src/modules/FIR/FIR.ts` with `doc/modules/FIR/FIR-spec.md` as a reference implementation; follow "Adding a New Module" above
- **Adding a new interface**: read `doc/interfaces/adding-an-interface.md`, which walks through `ts/src/interfaces/AMBA/AMBA4/AXI4/r0p0_0/AXI4.ts` as the pattern and covers file naming and `xml_interface_build`
- **Using the register helpers**: read `doc/framework/registers.md` (including its "Current limitations"), then `ts/src/core/Registers.ts`
- **Running a single test**: `npx tsc && node out/test/test_<Name>.js` — output lands in `sv-examples/`. Most module tests are under `out/test/modules/` (FIR's and APB_to_Memory's are not)
- **Running all tests**: `bash runAllTests.sh`. It exits nonzero if any script fails, and skips the scripts that need tools outside the pinned toolchain (listed with the reason in `scripts/test-skips.sh`)
- **Seeing what a change does to the generated SV**: `scripts/gen-sv --base origin/main [test ...]` regenerates `sv-examples/` here and on the base, and diffs the two; without `--base` it only regenerates. A PR that changes generated DUT RTL shows it in an RTL PR, which `scripts/rtl-pr` opens; `sv-examples/` is a worktree on the `rtl/main` branch, or `rtl/<N>` in an issue worktree ([`doc/process/issue-workflow.md`](doc/process/issue-workflow.md#showing-the-generated-sv) §5)
- **CI**: `.github/workflows/test.yml` runs on every PR and every push to `main`, except changes that only touch Markdown or `doc/` (but `doc/modules/` and `doc/rtl-style/` changes do run it, because the tests read them). The toolchain is the `tssv-ci` image from `ci/image/`; bump its tag in both workflows that use it (`test.yml`, and `docs-reference.yml`'s `examples` job) after publishing a new one. Add a new self-checking `verilatorTB/` target to `test.yml` as its own step
- **Prerequisite — Verible**: `verible-verilog-format` and `verible-verilog-syntax` must be on `PATH` (see README.md). Generated SV is Verible-formatted by default and generation fails without it; `addSystemVerilogSubmodule()` parses imported SV headers, and `writeSystemVerilogFiles()` parses each module it emits to check it against the SV guide (`ts/src/core/ModuleCheck.ts`), with `verible-verilog-syntax`
- **Linting generated SV**: `verilator --lint-only +define+USE_INCLUDES +incdir+sv-examples/<dir> sv-examples/<dir>/<top>.sv` for one design; `npm run lint:sv` (`scripts/lint-sv.sh`) for everything the test scripts wrote, after `bash runAllTests.sh`. Test scripts write SV with `writeSystemVerilogFiles()`, and each file includes the files it needs under `USE_INCLUDES`, so the scripts lint each file that no other file in its directory includes, and its lint reaches the rest. SV a test writes by hand to instantiate a design includes it the same way (`guardSV`, `ts/test/models/guardSV.ts`): a testbench, or the `lintWrapper` a module with interface ports needs as its lint top. A testbench outside `sv-examples/`, such as `verilatorTB/tb_APB_to_Memory.sv`, is tied to the design by a `<top>.f` filelist (`ts/test/models/lintFilelist.ts`). A file imported with `addSystemVerilogSubmodule()` is copied in inside its `SVIMPORT__` guard and is linted through its parent, but isn't generated SV. `npm run check:generated-sv` runs `-Wall` and the SV guide's scans on the same files, and fails on any finding ([`doc/rtl-style/sv-style/README.md`](doc/rtl-style/sv-style/README.md#generated-sv)). Mark a generated testbench with `markTestbench()` (`ts/src/tb/testbench.ts`) so SYN-1 skips it
- **Simulating**: `cd verilatorTB && make` then `./rungtkwave.sh <name>.vcd`; details in `doc/framework/simulation.md`
- **Writing a block testbench**: read `doc/framework/testbench.md`, then the examples in `ts/test/tb/`. Write its TB spec from `doc/templates/tb-spec-template.md`. Build the harness from `ts/src/tb/` with no test content: the testbench generator builds it from configuration files and testcases (pattern files, `doc/framework/pattern-files.md`). Run `check-harness` on it, and show each check failing on a broken DUT in the TB spec and the PR
- **Timing diagrams in markdown docs**: GitHub doesn't render WaveDrom, so put the JSON in a `<!-- wavedrom <file>.svg ... -->` comment followed by `![...](<file>.svg)`, then run `npm run render:wavedrom` to write the SVG next to the doc. Never hand-edit the SVG. `npm run check:wavedrom` fails if any SVG is missing, stale or unlinked, and the `docs-reference` workflow runs it on every PR. Example: `doc/modules/SFIFO/SFIFO-spec.md`
- **Changing or adding docs**: `npm run check:docs` (`scripts/check-docs.mjs`) checks the doc layout: every module in `ts/src/modules/` has its spec in `doc/modules/` and the other way round, each module class's `@see` points to its spec, no `.md` files under `ts/`, every doc under `doc/` is reachable from Key Documents (listed there, or linked from a doc that is), and every relative link in the repo's markdown resolves (skipping `doc/reference/`, which TypeDoc checks). It names the file and the check for each failure. The `docs-reference` workflow runs it on every PR. Add a new doc to Key Documents, or link it from an index listed there
- **Learning the framework end to end**: `doc/framework/concepts.md`, then `doc/tutorials/fir.md`
- **Reviewing a change to the core** (`ts/src/core/`): `doc/framework/concepts.md` states the behavior the change must keep or deliberately alter

---

## Documentation

The core's API reference is generated by **TypeDoc** with `typedoc-plugin-markdown` from the JSDoc in `ts/src/core/Base.ts`, `Registers.ts`, `SVModuleHeader.ts`, `SVFileList.ts`, `Paths.ts`, `PortContract.ts` and `Types.ts`, and in `ts/src/interfaces/Memory.ts`. It is written to `doc/reference/` as markdown, one page per source file plus a `README.md` index and an SVG per `@wavedrom` diagram, and committed. Never hand-edit those files. Regenerate them with:

```bash
npm run docs
```

The options are in `typedoc.config.mjs`. Entries carry no source line numbers, so the reference changes only when the API or its comments do, and its diff in a PR shows the API change. The `docs-reference` workflow (`.github/workflows/docs-reference.yml`) regenerates the reference on every PR and on pushes to `main`, and fails if the result differs from what is committed. It also runs `npm run check:wavedrom` for the diagrams in hand-written docs and `npm run check:docs` for the doc layout and markdown links. Its `examples` job, in the `tssv-ci` image, reruns the builder examples and fails if their SV under `doc/examples/` is stale.

What the reference shows: exported items and public and protected members, except those tagged `@internal` (`excludeInternal`). A protected member of `Module` that TSSV modules or tssv-noc generators use (`params`, `IOs`, `submodules`, `interfaces`, `nameHash()`, the `formatParametersForComment()` hook) is documented like a public one. Tag any other protected helper, and any export that isn't API, `/** @internal */`. Every type that appears in a public signature is exported, so it has its own entry: TypeDoc warns "referenced by ... but not included in the documentation" when one isn't.

Every item in the reference has a comment, and every member of an exported interface or class does too. `npm run docs` fails on any validation warning (`treatValidationWarningsAsErrors` in `typedoc.config.mjs`): an undocumented item (`notDocumented`), a link that doesn't resolve, or a type in a public signature that isn't exported. The few items left undocumented on purpose are listed in `intentionallyNotDocumented`, each with its reason; TypeDoc also fails when one of them gets documented or leaves the reference, so take it off the list then. JSDoc outside the core isn't rendered anywhere yet, but write it to the same conventions.

### JSDoc comment conventions

Place a `/** ... */` block directly above every exported class, interface, type, and public method. Use these tags:

| Tag | Purpose | Example |
|---|---|---|
| *(plain text)* | Description of the item | `/** Container for a named SV signal */` |
| `@param name desc` | Document a constructor or method parameter | `@param instanceName the name for this instance` |
| `@returns desc` | Document the return value | `@returns the resulting interface` |
| `@param io.field desc` | Document one field of an object parameter whose type is written inline | `@param io.rShift the number of bits to shift right` |
| `@remarks` | Behavior and rules beyond the summary: merging, defaults, tables of modes | `@remarks Registers that share the same clock, reset and enable are merged ...` |
| `@throws desc` | One per error the code raises, quoting its message, with `<...>` for the variable parts | ``@throws `<name> signal already exists` if ...`` |
| `@example title` | A builder's example (below), or a fenced code block | `@example A registered valid` |
| `@wavedrom label` | Attach a timing diagram, rendered to SVG in the reference (see below) | `@wavedrom Write cycle` |

An object parameter with more than 3 fields gets a named, exported type, such as `RegisterIO` and `MuxIO`, with a comment on each field: the reference then shows one link instead of the whole type in one table row. Callers don't change, since TypeScript's typing is structural. A smaller one stays inline, with an `@param io.<field>` line per field.

Facts about how several functions fit together (elaboration, binding, emission) belong in `doc/framework/concepts.md`, not in one function's JSDoc; the JSDoc links there.

### Builder groups and examples

`Module`'s builders are grouped in `doc/reference/Base.md` by what they add, in the order `groupOrder` in `typedoc.config.mjs` gives: Signals and ports, Registers, Combinational logic, Sequential logic, Arithmetic, Hierarchy, Raw SystemVerilog, Output and utilities. **A new builder needs a `@group <one of those>` tag and an example.** A method without `@group` lands under the generic "Methods" heading. A new group goes in `groupOrder` too.

An example shows the call and the SystemVerilog it emits. The SV is generated by running the example, never hand-written. To add one, for a builder `addFoo`:

1. Copy `ts/doc-examples/core/addRegister.ts` to `ts/doc-examples/core/addFoo.ts`. Build a minimal module named `FooExample` around one `addFoo` call, put the call (with any line a reader needs to follow it) between `// #region example` and `// #endregion example`, and end with `writeExample('addFoo', m)`.
2. Run `npm run docs:examples`. It builds, empties `doc/examples/core/`, and runs every example, so `addFoo` writes `doc/examples/core/addFoo/FooExample.sv` (plus the SV of any module it instantiates). Show the whole module unless it is over 40 lines.
3. Add the example to `addFoo`'s JSDoc in `ts/src/core/Base.ts`, before its `@group`. Paths are relative to `Base.ts`. The text after `@example` is the example's title:

   ```typescript
   /**
    * ...
    * @example A one-line title
    * {@includeCode ../../doc-examples/core/addFoo.ts#example}
    *
    * The SystemVerilog it emits:
    *
    * {@includeCode ../../../doc/examples/core/addFoo/FooExample.sv}
    * @group Arithmetic
    */
   ```
4. Run `npm run docs` and commit `ts/doc-examples/`, `doc/examples/` and `doc/reference/`. `npm run docs` fails if an included file is missing. Running `npm run docs:examples` twice leaves no diff.

Every `add*` builder has one; `addRegister` is the model. An example that imports existing SV keeps the file under `ts/doc-examples/core/sv/` (see `addSystemVerilogSubmodule`). The title must be plain text: TypeDoc warns about markup in it. `@example` is markdown, not code, even without a fenced block (`jsDocCompatibility.exampleTag: false`), so an `@example` that shows code fences it, as on `SVAttributes`.

### Timing diagrams with `@wavedrom`

`@wavedrom` is a block tag (registered in `typedoc.config.mjs`). Text on the tag's line is the diagram's label. Put the WaveDrom JSON in a fenced ` ```json ``` ` block after it, and nothing else in the tag. In the core's reference, `scripts/typedoc-wavedrom.mjs` turns each tag into the same `<!-- wavedrom <file>.svg ... -->` form that hand-written docs use ("Timing diagrams in markdown docs" above), and `npm run docs` renders it to an SVG beside the page, named after the documented item and the label (`doc/reference/Memory-zero-wait-write.svg`). Give each diagram on an item a different label. A malformed tag, invalid JSON, or JSON containing `--` fails `npm run docs`. The comment must sit directly above an exported declaration; a comment that is attached to nothing, or to a non-exported function, appears nowhere.

```typescript
/**
 * @wavedrom Write on `regs`
 *
 * ```json
 * {
 *   "signal": [
 *     {"name": "clk",     "wave": "p........."},
 *     {"name": "data_wr", "wave": "03........", "data": ["D"]},
 *     {"name": "we",      "wave": "01.0......"}
 *   ]
 * }
 * ```
 */
```

Working examples are on `Memory` in `ts/src/interfaces/Memory.ts` (four bus cycles, shown in `doc/reference/Memory.md`) and on `FIR_Ports` in `ts/src/modules/FIR/FIR.ts`. FIR is outside the reference's scope, so its diagram is also copied into `doc/modules/FIR/FIR-spec.md`. `Memory`'s diagrams draw arrows with WaveDrom's `node` and `edge` keys. Name the nodes with capital letters: WaveDrom prints lowercase node names on the diagram.
