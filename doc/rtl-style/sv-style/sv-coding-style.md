# SystemVerilog Coding Style

Rules for the SystemVerilog that TSSV modules emit. They apply to everything a module generates,
and most of all to the raw SV strings passed to `addCombAlways()`, `addSequentialAlways()`,
`addLatchAlways()`, `addBody()` and the constructor `body`. The builders type-check signal
names, but not those strings. `writeSystemVerilogFiles()` checks the always blocks in them
against some of the rules, COMB-2, COMB-3, SEQ-1, SEQ-4, SEQ-5, SEQ-6, RST-2, RST-4 and RST-5,
and fails generation on a violation (`rules.json` lists each rule's checks).

Rules for the TypeScript that generates the SV, such as which builder to use and how to
compute widths, are in the TSSV coding guide,
[`../tssv-style/tssv-coding-style.md`](../tssv-style/tssv-coding-style.md). A module follows
both guides. Rules that moved there keep a *moved* note here, so their old IDs still resolve.

Every rule has a stable ID (`COMB-1`, `SEQ-5`, …). Cite the ID in reviews, commit messages
and lint waivers. Never renumber a rule: if one is retired, mark it *retired* and leave
its number in place.

**MUST** rules are required. A violation is a bug unless an inline waiver explains it
(LINT-3). **SHOULD** rules are the default; deviate only with a reason in a comment.

## Quick checklist

Before you open a PR that touches generated RTL:

- [ ] Every `always_comb` assigns a default to every output before any `if`/`case` (COMB-1)
- [ ] Every local variable in an always block is `automatic` or uninitialized (COMB-2)
- [ ] `=` only in comb blocks; in sequential blocks, `<=` for registers and `=` only for block-local `automatic` temporaries (COMB-3, SEQ-1)
- [ ] Each signal is driven from exactly one place (COMB-5)
- [ ] Every flop has an async reset, or a reset waiver that gives a reason (RST-5)
- [ ] Every literal has a width, `+ - *` are written plain, and a deliberate wrap has one outer cast (WIDTH-1 to WIDTH-3)
- [ ] Carries and signs survive: full-width intermediates, mixed signedness converted, `>>>` only on signed values, compares of one width and signedness (WIDTH-4 to WIDTH-6, WIDTH-9, WIDTH-10)
- [ ] `verilator --lint-only -Wall` on the pinned Verilator (5.052) is clean for the generated `.sv` (LINT-1)
- [ ] Text names a package's constants, types and enum members in full, with no `import`, and an SV interface as `{NAME}_intf` (PKG-1, PKG-2)
- [ ] A module with `noInterfacePorts` names `<port>.<member>` in its text, and every parent binds its interface ports (PKG-4)

## 1. Combinational logic (`addCombAlways`)

**COMB-1 (MUST): Assign every output a default at the top of the block.**
Put the defaults before any `if`, `case` or loop. Then any path that doesn't assign an
output keeps the default, and no latch is inferred.

<!-- lint: dont LATCH
input  logic [1:0] req
output logic [1:0] grant
-->
```systemverilog
// Don't: when neither branch is taken, grant holds its old value, so a latch is inferred
always_comb begin : arb
  if (req[0]) grant = 2'b01;
  else if (req[1]) grant = 2'b10;
end
```

<!-- lint: do
input  logic [1:0] req
output logic [1:0] grant
-->
```systemverilog
// Do
always_comb begin : arb
  grant = '0;
  if (req[0]) grant = 2'b01;
  else if (req[1]) grant = 2'b10;
end
```

**COMB-2 (MUST): Declare a local variable inside an always block `automatic`, or don't initialize it in its declaration.**
A variable declared in a procedural block is *static* by default (IEEE 1800-2023 §6.21).
An initializer in its declaration runs once, at time zero, not on every evaluation. The
value then carries over between evaluations, which is storage, so a latch is inferred.
Verilator ≥ 5.048 reports this as `IMPLICITSTATIC` and `LATCH`. Older versions accept
it silently.

This is the tssv-noc#129 bug. The `flit_commit` block in tssv-noc's `ControlUnit.ts` was:

<!-- lint: dont IMPLICITSTATIC LATCH
input  logic [3:0] layer_rdy
output logic [1:0] sel
output logic       valid
-->
```systemverilog
// Don't: static locals, initialized once at time zero
always_comb begin : flit_commit
  logic [1:0] layer_idx   = 2'd0;
  logic       layer_found = 1'b0;
  for (int i = 0; i < 4; i++) begin
    if (!layer_found && layer_rdy[i]) begin
      layer_idx   = 2'(i);
      layer_found = 1'b1;
    end
  end
  sel   = layer_idx;
  valid = layer_found;
end
```

<!-- lint: do
input  logic [3:0] layer_rdy
output logic [1:0] sel
output logic       valid
-->
```systemverilog
// Do: automatic locals are re-created, and re-initialized, on every evaluation
always_comb begin : flit_commit
  automatic logic [1:0] layer_idx   = 2'd0;
  automatic logic       layer_found = 1'b0;
  for (int i = 0; i < 4; i++) begin
    if (!layer_found && layer_rdy[i]) begin
      layer_idx   = 2'(i);
      layer_found = 1'b1;
    end
  end
  sel   = layer_idx;
  valid = layer_found;
end
```

<!-- lint: do
input  logic [3:0] layer_rdy
output logic [1:0] sel
output logic       valid
-->
```systemverilog
// Also fine: declare without an initializer, assign first thing in the body
always_comb begin : flit_commit
  logic [1:0] layer_idx;
  logic       layer_found;
  layer_idx   = 2'd0;
  layer_found = 1'b0;
  for (int i = 0; i < 4; i++) begin
    if (!layer_found && layer_rdy[i]) begin
      layer_idx   = 2'(i);
      layer_found = 1'b1;
    end
  end
  sel   = layer_idx;
  valid = layer_found;
end
```

Loop variables declared in the `for` header (`for (int i = 0; ...)`) are automatic
already and need no keyword.

**COMB-3 (MUST): Use blocking assignments (`=`) only.** No `<=` in combinational logic.
Verilator reports this as `COMBDLY`.

<!-- lint: dont COMBDLY
input  logic [3:0] a
input  logic [3:0] b
output logic [3:0] total
-->
```systemverilog
// Don't
always_comb begin : sum
  total <= a + b;
end
```

<!-- lint: do
input  logic [3:0] a
input  logic [3:0] b
output logic [3:0] total
-->
```systemverilog
// Do
always_comb begin : sum
  total = a + b;
end
```

**COMB-4 (MUST): Give every `case` a `default`, even when the listed items look exhaustive.**
Use `unique case` or `priority case` only when the designer means the stated
property. Both change what synthesis may assume, and violating it is a
simulation/synthesis mismatch. Verilator reports a missing default as `CASEINCOMPLETE`.

<!-- lint: dont CASEINCOMPLETE LATCH
input  logic [1:0] sel
input  logic a
input  logic b
input  logic c
output logic y
-->
```systemverilog
// Don't: sel == 2'b11 assigns nothing, so a latch is inferred unless a default precedes it
always_comb begin : dec
  case (sel)
    2'b00: y = a;
    2'b01: y = b;
    2'b10: y = c;
  endcase
end
```

<!-- lint: do
input  logic [1:0] sel
input  logic a
input  logic b
input  logic c
output logic y
-->
```systemverilog
// Do
always_comb begin : dec
  case (sel)
    2'b00:   y = a;
    2'b01:   y = b;
    2'b10:   y = c;
    default: y = '0;
  endcase
end
```

**COMB-5 (MUST): Drive each signal from exactly one place.** That place is one `always_comb`,
one `assign`, or one submodule output. Never split a signal's assignments across two
always blocks, or across an always block and an `assign`. Verilator reports this as
`MULTIDRIVEN`.

<!-- lint: dont MULTIDRIVEN
input  logic busy
input  logic flush
output logic ready
-->
```systemverilog
// Don't: ready is driven from two places
assign ready = ~busy;
always_comb begin : flush_ctl
  if (flush) ready = 1'b0;
end
```

<!-- lint: do
input  logic busy
input  logic flush
output logic ready
-->
```systemverilog
// Do: one block owns ready
always_comb begin : ready_ctl
  ready = ~busy;
  if (flush) ready = 1'b0;
end
```

**COMB-6 (MUST): Avoid combinational loops and reads before writes.**
Within a block, don't read a signal before the block assigns it in the same evaluation,
unless it's a true input. Across blocks, no signal may depend combinationally on itself.
Verilator reports these as `UNOPTFLAT`/`ALWCOMBORDER`.

<!-- lint: dont ALWCOMBORDER
input  logic a
input  logic b
output logic y
logic tmp;
-->
```systemverilog
// Don't: tmp is read before this evaluation assigns it, so it uses the previous value
always_comb begin : calc
  y   = tmp + 1'b1;
  tmp = a & b;
end
```

<!-- lint: do
input  logic a
input  logic b
output logic y
logic tmp;
-->
```systemverilog
// Do: assign before reading
always_comb begin : calc
  tmp = a & b;
  y   = tmp + 1'b1;
end
```

**COMB-7** *(moved)*: now BUILD-4 in the [TSSV guide](../tssv-style/tssv-coding-style.md).

**COMB-8** *(moved)*: now BUILD-2 in the [TSSV guide](../tssv-style/tssv-coding-style.md).

**COMB-9 (SHOULD): Name every always block** (`begin : flit_commit`). Lint messages,
waveforms and coverage reports then point at a meaningful scope.

<!-- lint: dont
input  logic a
input  logic b
output logic y
-->
```systemverilog
// Don't
always_comb begin
  y = a & b;
end
```

<!-- lint: do
input  logic a
input  logic b
output logic y
-->
```systemverilog
// Do
always_comb begin : both_set
  y = a & b;
end
```

## 2. Sequential logic (`addSequentialAlways`, `addRegister`)

**SEQ-1 (MUST): Use nonblocking assignments (`<=`) for every variable visible outside the block.**
Use `=` only for `automatic` variables declared inside the `always_ff`. Give each one a value
before reading it (COMB-2), so it carries no state between clock edges. Never assign the same
variable with both `=` and `<=`. Verilator reports `=` to a non-local variable as `BLKSEQ`.

<!-- lint: dont BLKSEQ
input  logic clk
input  logic rst_n
input  logic vld_nxt
output logic vld_q
-->
```systemverilog
// Don't
always_ff @(posedge clk or negedge rst_n) begin : vld_reg
  if (!rst_n) vld_q = 1'b0;
  else        vld_q = vld_nxt;
end
```

<!-- lint: do
input  logic clk
input  logic rst_n
input  logic vld_nxt
output logic vld_q
-->
```systemverilog
// Do
always_ff @(posedge clk or negedge rst_n) begin : vld_reg
  if (!rst_n) vld_q <= 1'b0;
  else        vld_q <= vld_nxt;
end
```

**SEQ-2 (SHOULD): Compute next state in a separate combinational block.**
By default, compute next state in an `always_comb` (`foo_nxt`), then register it. Keep
arithmetic, muxing and decode out of `always_ff`, apart from reset and enable.

<!-- lint: do
input  logic       clk
input  logic       rst_n
input  logic       inc
output logic [7:0] cnt_q
logic [7:0] cnt_nxt;
-->
```systemverilog
always_comb begin : cnt_next
  cnt_nxt = cnt_q;
  if (inc) cnt_nxt = cnt_q + 8'd1;
end

always_ff @(posedge clk or negedge rst_n) begin : cnt_reg
  if (!rst_n) cnt_q <= '0;
  else        cnt_q <= cnt_nxt;
end
```

**Exception: next-state logic used only by this block's registers can be written inside the
`always_ff`** with block-local `automatic` temporaries (SEQ-1). This keeps the logic next to
the registers it feeds, and event-driven simulators evaluate it once per clock edge rather
than on every input change. Declare the temporaries, with defaults, in a **named**
`begin`/`end` inside the `else` branch:
- The name gives the temporaries a scope (`cnt_reg.cnt_next`) for debuggers and simulators
  that can probe automatic variables. Verilator's waveform tracing (FST or VCD) does not
  dump them.
- Keeping them inside the `else` leaves the async-reset `if`/`else` as the entire body,
  which synthesis tools recognize as the async-reset template.

<!-- lint: do
input  logic       clk
input  logic       rst_n
input  logic       clr
input  logic       inc
input  logic       dec
output logic [7:0] cnt_q
output logic       wrap_q
-->
```systemverilog
// Also fine: next-state logic private to this register group
always_ff @(posedge clk or negedge rst_n) begin : cnt_reg
  if (!rst_n) begin
    cnt_q  <= '0;
    wrap_q <= 1'b0;
  end else begin : cnt_next
    automatic logic [7:0] cnt_nxt  = cnt_q;
    automatic logic       wrap_nxt = 1'b0;
    if (clr) begin
      cnt_nxt = '0;
    end else if (inc && !dec) begin
      cnt_nxt  = cnt_q + 8'd1;
      wrap_nxt = (cnt_q == 8'hFF);
    end else if (dec && !inc) begin
      cnt_nxt = cnt_q - 8'd1;
    end
    cnt_q  <= cnt_nxt;
    wrap_q <= wrap_nxt;
  end
end
```

Move the logic out to a separate `always_comb` with `foo_nxt` signals when:
- **Assertions, coverage or formal** need the next-state value. Automatic variables can't be
  referenced hierarchically (IEEE 1800-2023 §6.21), so concurrent SVA, bind files,
  covergroups and formal tools can't reach them.
- **Other logic** uses the value, such as a lookahead flag, a bypass or a forward. Don't
  duplicate the logic.
- **You need the value in a Verilator waveform** (`--trace-fst`) while debugging.

**SEQ-3** *(moved)*: now BUILD-3 in the [TSSV guide](../tssv-style/tssv-coding-style.md).

**SEQ-4 (MUST): Use one clock per sequential block, and one edge.**

<!-- lint: dont
input  logic clk_a
input  logic clk_b
input  logic d
output logic q
-->
```systemverilog
// Don't
always_ff @(posedge clk_a or posedge clk_b) begin : sync
  q <= d;
end
```

<!-- lint: do
input  logic clk_a
input  logic rst_n
input  logic da
output logic qa
-->
```systemverilog
// Do: one block per clock; the crossing goes through a synchronizer (SYN-3)
always_ff @(posedge clk_a or negedge rst_n) begin : a_reg
  if (!rst_n) qa <= '0;
  else        qa <= da;
end
```

**SEQ-5 (MUST): Make the sensitivity list match the reset kind.**
An async reset appears in the sensitivity list (`or negedge rst_n` for `lowasync`). A sync
reset doesn't.

<!-- lint: dont
input  logic       clk
input  logic       rst_n
input  logic [1:0] st_nxt
output logic [1:0] st_q
localparam logic [1:0] IDLE = 2'd0;
-->
```systemverilog
// Don't: rst_n is lowasync, but it's missing from the sensitivity list,
// so the reset only takes effect on a clock edge
always_ff @(posedge clk) begin : st_reg
  if (!rst_n) st_q <= IDLE;
  else        st_q <= st_nxt;
end
```

<!-- lint: do
input  logic       clk
input  logic       rst_n
input  logic [1:0] st_nxt
output logic [1:0] st_q
localparam logic [1:0] IDLE = 2'd0;
-->
```systemverilog
// Do
always_ff @(posedge clk or negedge rst_n) begin : st_reg
  if (!rst_n) st_q <= IDLE;
  else        st_q <= st_nxt;
end
```

In TSSV, `addRegister` and `addSequentialAlways` build this list from the declared clock and
reset, as long as the body leaves the header out (TSSV guide BUILD-4).

**SEQ-6 (MUST): Reset values must be constants.** Don't reset a register to another
signal's value.

<!-- lint: dont
input  logic        clk
input  logic        rst_n
input  logic [31:0] cfg_base
input  logic [31:0] base_nxt
output logic [31:0] base_q
-->
```systemverilog
// Don't
always_ff @(posedge clk or negedge rst_n) begin : base_reg
  if (!rst_n) base_q <= cfg_base;
  else        base_q <= base_nxt;
end
```

<!-- lint: do
input  logic        clk
input  logic        rst_n
input  logic [31:0] base_nxt
output logic [31:0] base_q
-->
```systemverilog
// Do
always_ff @(posedge clk or negedge rst_n) begin : base_reg
  if (!rst_n) base_q <= 32'h0000_1000;
  else        base_q <= base_nxt;
end
```

## 3. Reset policy

**RST-1** *(moved)*: now MOD-4 in the [TSSV guide](../tssv-style/tssv-coding-style.md).

**RST-2 (MUST): Use one reset kind per module.** Don't mix sync and async resets, or
active-high and active-low, inside a module.

**RST-3 (SHOULD): Reset control state; leave wide datapath registers unreset.**
Reset FSM state, valid bits, counters and pointers. A data register that's always
written before it's read, and that no control state depends on, doesn't need a reset. Omitting
it saves area and reset fan-out. Name it in a reset waiver with that reason (RST-5).

**RST-4 (MUST): Never generate a reset in logic.** Don't use a combinational expression
as a reset. Reset synchronizers live in a dedicated, reviewed module. A reset tied to a constant,
such as an unused bus's `assign bus.PRESETn = 1'b1;`, isn't logic.

**RST-5 (MUST): Give every flop an async reset, unless a reset waiver names it.** Every
register that a sequential block assigns must be assigned in the reset branch of an async reset.

- A sync reset doesn't count. A module that needs one (MOD-4's exception) waives its flops.
- A waiver gives a reason. Waive a memory, or a datapath register that RST-3 leaves unreset.
- Declare a waiver in the module's TypeScript, next to the register:
  `addResetWaiver('data_q', 'RST-3: datapath, read only while vld_q is high')`. The module's SV
  lists its waivers in a comment block, so a review sees each one.
- A waiver names the register as the SV writes it, with any member selects (`bus.data`), and
  without index or part selects (`mem` for `mem[addr]`).
- `writeSystemVerilogFiles()` checks every module it writes, in TSSV and in any project that uses
  it. It fails on a flop with no async reset and no waiver, and on a waiver that names no such
  flop. A project needs no other command.
- A module marked as a testbench (`markTestbench()`, [`testbench.md`](../../framework/testbench.md))
  is exempt, as it is from SYN-1: it is never hardware.

<!-- lint: dont
input  logic       clk
input  logic       en
output logic [3:0] cnt_q
-->
```systemverilog
// Don't: cnt_q has no reset, so it starts at X
always_ff @(posedge clk) begin : cnt_reg
  if (en) cnt_q <= cnt_q + 4'd1;
end
```

<!-- lint: do
input  logic       clk
input  logic       rst_n
input  logic       vld_in
input  logic [7:0] d
output logic       vld_q
output logic [7:0] data_q
-->
```systemverilog
// Do: the valid bit resets. The data it qualifies has a waiver, which the SV lists
// ------------------------------------------------------------------
// Reset waivers (SV guide RST-5), checked by writeSystemVerilogFiles()
// ------------------------------------------------------------------
// data_q: RST-3: datapath, read only while vld_q is high
// ------------------------------------------------------------------
always_ff @(posedge clk or negedge rst_n) begin : vld_reg
  if (!rst_n) vld_q <= 1'b0;
  else        vld_q <= vld_in;
end

always_ff @(posedge clk) begin : data_reg
  if (vld_in) data_q <= d;
end
```

## 4. Latches

This section's only rule moved to the TSSV guide. A latch inferred by accident is a bug (COMB-1,
COMB-2).

**LATCH-1** *(moved)*: now BUILD-5 in the [TSSV guide](../tssv-style/tssv-coding-style.md).

## 5. Widths and arithmetic

[`sv/width/width_examples.sv`](sv/width/width_examples.sv) shows every rule in this section
applied to width-parameterized code. The names in brackets below are outputs in that file.
`npm run check:rtl-style` lints it and checks every output against exact integer arithmetic
at widths from 8 to 64 bits, including non-powers of two. The examples use an SV parameter
`W` so that one file can be checked at many widths. In TSSV code the preferred style is
different (TSSV guide PARAM-3): compute widths in TypeScript and emit them as numbers, so `(W+1)'(c)`
becomes `${w + 1}'(c)` in the template and `17'(c)` in the SV. The rules are the same either
way.

Lint misses the most common width bugs, so WIDTH-4, WIDTH-5 and WIDTH-6 apply even when lint
is clean.

Every lint run passes the common waivers file, [`common_waivers.vlt`](common_waivers.vlt)
(section 8). It waives `WIDTHEXPAND` on the operands of `+` and `-`, which lets arithmetic be
written plain (WIDTH-3), and on the operand of a unary minus, such as a negated literal
(WIDTH-1), and nothing else: compares (with one gap, in WIDTH-10), port connections and every
`WIDTHTRUNC` are still reported. Lint doesn't catch a dropped carry
(WIDTH-2), a change of signedness (WIDTH-9) or a compare of mixed signedness (WIDTH-10) either.

**WIDTH-1: Literals.**
- (MUST) Give every literal an explicit width: `1'b1`, `4'd9`, `3'sd3` [`u_inc`, `u_mul_lit`,
  `s_sub_lit`]. Never write an unsized `'d3` or `'sd3`, or a bare decimal: both are 32-bit
  integers, which widen the expression and go wrong for values over 32 bits.
- (MUST) Use `'0` for all-zeros at any width [`u_is_zero`]. `'x` and `'z` fills are fine too.
- (MUST) Use replication for all ones of a given width [`u_ones`]. Never use `'1`: it means
  all ones, though it looks like the decimal 1.
- (MUST) Use only sized literals in concatenations and replications: `{a[W-2:0], 1'b0}`.
- (MUST) Cast integer parameters to the width they're used at [`u_lim`, `u_at_lim`].
- (MUST) In signed expressions, use signed literals (`3'sd3`), never `3'd3` [`s_sub_lit`,
  `s_is_neg`]. An unsigned literal makes the whole expression unsigned, so `sa < 1'd0` is
  always false.
- (MUST) Size a literal operand of `+`, `-` or `*` to its own value: the bits it needs, plus a
  sign bit when it's signed (`a + 3'd5`, `sa - 3'sd3`). Like any operand, it's extended to the
  operation's width (WIDTH-3). Elsewhere, write a literal at the width it's used at: a
  compare's (WIDTH-10), an assignment's or a reset value's.
- (MUST) Write a negative literal as a negated positive one that holds its magnitude and a sign
  bit: -8 is `-5'sd8`, never `-4'sd8`, since `4'sd8` is already -8 and negating it gives +8.
  Verilator flags a value too large for its width, except in a negative signed literal:
  `-4'sd9` is silent. The common waivers cover the `WIDTHEXPAND` a negated literal raises in a
  wider expression, as in `sa * -4'sd5` [`s_mul_lit`].

**WIDTH-2 (MUST): Let the target hold the result's natural growth; mark a deliberate wrap
with one outer cast.** Addition and subtraction grow by one bit, and multiplication by the
sum of its operand widths. Make the target wide enough to hold that result [`u_add_full`,
`s_add_full`, `u_mul_full`, `s_mul_full`, `u_mul_narrow`]. When the target keeps fewer bits on
purpose, including a single dropped carry, cast the whole operation to the target's width:
`assign s8 = 8'(a8 + b8);` [`u_add_wrap`, `u_inc`, `s_add_wrap`, `s_sub_lit`, `u_mul_lo`].
Only the cast marks it: an unmarked dropped carry, `c8 = a8 + b8`, lints clean, so review
checks it.

**WIDTH-3 (MUST): Write add, subtract and multiply plain; don't cast operands to match
widths.** An operation is as wide as its target or its widest operand, and a narrower operand
is extended with its own signedness, so `a + c` needs no cast [`u_add_narrow`, `s_add_narrow`,
`u_mul_narrow`]. The common waivers cover the `WIDTHEXPAND` that `+` and `-` raise for it, and
Verilator doesn't check the operand widths of `*`. An operand cast changes no bit of the
result, and it reads wrong: `16'(tap) * 16'(coeff)` looks like a 16 × 16 multiplier, where
`tap * coeff` says what it does. An unsigned operand of a signed operation still needs
`$signed({1'b0, x})` (WIDTH-4).

Elsewhere, such as in an assignment, a compare (WIDTH-10) or a mux input, extend a narrower
value with a cast [`u_zext`, `s_sext`]. `W'(x)` extends with `x`'s own signedness: zero for
unsigned, sign for signed. Never add or remove signedness around an extension:
`W'($unsigned(sc))` zero-extends a negative value (wrong), and lint is clean.

**WIDTH-4 (MUST): Convert unsigned to signed with `$signed({1'b0, x})`.** Note the width growth
by one bit [`s_add_mixed`, `s_mul_mixed`, `s_from_u`]. Never use `$signed(x)`: it turns a large
unsigned value negative. Never mix the two signednesses without converting first: `sa * b` is
computed unsigned, and lint is clean.

**WIDTH-5 (MUST): Shift unsigned values with `>>` and signed ones with `>>>`, from an operand
wide enough for the result.** `>>>` is an arithmetic shift only when its operand is signed
[`s_sra_fix`, `s_sra_var`, `u_shr_fix`, `u_shr_var`]. Bad: `sa >> S` and `$unsigned(sa) >>> sh`
both lint clean and drop the sign. A shift has no natural growth: its result is as wide as its
operand's context. Use a cast, a concatenation or both so the result holds every bit it needs
and is extended correctly. For a lossless left shift, cast the operand to the target width
first [`u_shl_full`, `s_sla_full`], or concatenate the zeros [`u_shl_cat`]. Shift a literal
at the result's width: `W'(1'b1) << sh`, or for -1, all ones made signed [`u_onehot`, `u_mask`,
`s_neg_pow`].

**WIDTH-6 (MUST): Name an intermediate that needs more bits than the result.** An operation is
only as wide as its context: the target, or its widest operand. In `(a + b) >> 1`, the sum is
W bits and the carry is lost. A cast to the result width can't recover it:
`W'((a + b) >> 1)` still drops the carry. Compute the full-width value in a
named signal, then shift or slice it [`u_avg` uses `u_add_full`; `s_mul_q` uses `s_prod`].
In a comparison, widening one operand widens the whole compare [`u_sum_gt`].

**WIDTH-7 (MUST): Truncate with a slice, or with a cast for an expression or a signed result.**
Slice a signal [`u_trunc`]. Cast an expression, which can't be sliced [`u_trunc_sum`]. A
slice is always unsigned; cast a signed value to keep it signed [`s_trunc`].

**WIDTH-8** *(moved)*: now PARAM-3 in the [TSSV guide](../tssv-style/tssv-coding-style.md).

**WIDTH-9 (MUST): Give a result the signedness of its operation; make any change explicit.**
A signed operation goes to a signed target, and an unsigned one to an unsigned target
[`s_add_full`, `u_add_full`]. Change signedness only with `$signed(...)` or `$unsigned(...)`
[`u_sa_bits`, `s_from_u`]. Verilator doesn't check this: `u8 = sa8` and `s9 = a8 + b8` both
lint clean, so review checks it.

**WIDTH-10 (MUST): Compare operands of equal width and the same signedness.** A compare has no
target to widen it, so size both operands to one width and give them one signedness
[`u_at_lim`, `s_is_neg`, `s_lt_mixed`, `u_sum_gt`]. `WIDTHEXPAND` enforces the width, with one
gap: when an operand is itself a `+`, a `-` or a negation, Verilator reports the mismatch on
that operation, as `Operator ADD expects`, and the common waivers hide it. Name the sum, or
cast it to the compare's width (WIDTH-6). Verilator doesn't check signedness: `sa < a`
compares unsigned and lints clean, so review checks it.

## 6. Naming and structure

This section's rules moved to the TSSV guide.

**NAME-1** *(moved)*: now IDENT-1 in the [TSSV guide](../tssv-style/tssv-coding-style.md).

**NAME-2** *(moved)*: now BUILD-6 in the [TSSV guide](../tssv-style/tssv-coding-style.md).

**NAME-3** *(moved)*: now BUILD-1 in the [TSSV guide](../tssv-style/tssv-coding-style.md).

## 7. Synthesizability

**SYN-1 (MUST): Keep testbench-only constructs out of RTL.** Never emit any of these into
a synthesizable module:
- `initial` blocks
- `#` delays
- `$display` and other tasks
- `force`/`release`
- `casex`

Use `casez` only with intent and a comment. All of these are fine in testbenches. A test
script marks each testbench it generates, so the checks can tell it from RTL
([README.md](README.md#generated-sv)).

There is one exception: a pattern memory's preload. This is a line that is exactly
`initial $readmemh("<file>", <array>);`, or the same with `$readmemb`. FPGA tools build it as
the initial contents of a block RAM, which lets a synthesizable test harness carry its test
content in a file and not in its RTL ([testbench.md](../../framework/testbench.md)).
`PatternMemory` (`ts/src/tb/PatternMemory.ts`) emits it. The scan accepts that line and nothing
more. Each of these is still a finding:
- a `begin` … `end` around the call;
- a second statement on the line;
- an address range;
- `$readmem` anywhere else.

**SYN-2 (MUST): No gated or generated clocks.** Clock gating goes through a dedicated,
reviewed clock-gate cell or module.

**SYN-3 (MUST): Synchronize every signal that crosses a clock domain explicitly.**
The crossing goes through a synchronizer module. Never sample another domain's signal
directly.

**SYN-4 (SHOULD): Use the existing `SRAM`/`ROM`/`SFIFO`/`TwoClockRegFile` modules for
memories** instead of ad-hoc arrays, so that inferred memory behavior stays consistent.
`TwoClockRegFile` is the one for a memory written on one clock and read on another. A test
harness keeps its test content in `PatternMemory`.

## 8. Lint and verification

**LINT-1 (MUST): The generated output must lint clean.**
Every module's generated `.sv` must pass `verilator --lint-only -Wall` with zero warnings,
given the common waivers file (below), on the pinned Verilator version, currently 5.052, built
from source per `README.md`. Newer Verilator releases catch bugs that older ones accept (COMB-2
is one), so lint on the pin, not on a distro package.

**LINT-2** *(moved)*: now TEST-1 in the [TSSV guide](../tssv-style/tssv-coding-style.md).

**LINT-3 (MUST): Scope every waiver as narrowly as possible, and justify it.**
A waiver wraps only the offending line or block, cites the rule or explains why the
warning is a false positive, and is emitted from TypeScript next to the code it covers.

<!-- lint: do
input  logic [31:0] cfg_in
output logic [3:0]  mode
-->
```systemverilog
/* verilator lint_off UNUSEDSIGNAL */  // only the low bits are used; upper bits reserved by spec
logic [31:0] cfg_word;
/* verilator lint_on UNUSEDSIGNAL */
assign cfg_word = cfg_in;
assign mode     = cfg_word[3:0];
```

**Waiver files.** Three kinds of Verilator configuration file hold waivers outside the source:

- **The common waivers file**, [`common_waivers.vlt`](common_waivers.vlt). Every lint run passes
  it: `scripts/lint-sv.sh`, `lint()` in `doc/rtl-style/tools/verilator.mjs` (which
  `check-generated-sv.mjs` and this guide's checks use), `lint-style-examples.mjs`, and the
  lint steps in `verilatorTB/Makefile`. It holds only three waivers, matched by message text:
  `WIDTHEXPAND` on the operands of `+` and of `-` (WIDTH-3), and on the operand of a unary
  minus (WIDTH-1). Compares (with the gap WIDTH-10 describes), port connections and every
  `WIDTHTRUNC` are still reported. A change to it is reviewed like a change to this guide.
- **A design-specific waivers file**, passed only when linting that design, such as
  `verilatorTB/regblock_read_waivers.vlt`. Each waiver in it is as narrow as it can be and says
  why, as LINT-3 asks of an in-source waiver. Never add a design's waiver to the common file.
- **The harness waivers file**, [`harness_waivers.vlt`](harness_waivers.vlt). Only
  `scripts/check-harness.mjs` passes it, when it lints a testbench harness without its SimTop
  ([`doc/framework/testbench.md`](../../framework/testbench.md)). It waives `UNUSEDSIGNAL` on a
  checker's `err_*` first-error registers, which only SimTop reads, by hierarchical reference.

## 9. Packages and interfaces

Each TSSV interface writes one file, `{NAME}.sv`, where `{NAME}` is its expanded name, such as
`memory_bidi_32_32`. The file holds the package `{NAME}`, with the interface's constants and
types, if it has either, and, if the interface declares signals, the SV interface `{NAME}_intf`
([concepts.md §4](../../framework/concepts.md#4-interfaces)). A module may write its interface
ports as plain ports, with `noInterfacePorts`. These rules cover the SV around them, most of all
the text a module passes to the builders. The TSSV guide's MOD-7 to MOD-9 cover the TypeScript.

**PKG-1 (MUST): Name a package's constant, type or enum member in full, `<package>::<name>`; never
`import` a package.**
TSSV names every type in full and writes no `import`: Yosys's own reader rejects an `import` in a
module header and in a package, and a wildcard import brings every name of the package into the
module, where one can clash with a signal. Text names a package the same way, through
`usePackage()`'s `ref()` (TSSV guide MOD-8). The generated-SV check fails on an `import` of a
package, which Verilator accepts.

<!-- lint: do file
-->
```systemverilog
package Cmd;
  typedef enum logic [1:0] { NOP = 2'd0, READ = 2'd1, WRITE = 2'd2 } op_e;
endpackage

module decode (
  input  Cmd::op_e op,
  output logic     is_write
);
  assign is_write = (op == Cmd::WRITE);
endmodule
```

<!-- lint: dont file
-->
```systemverilog
package Cmd;
  typedef enum logic [1:0] { NOP = 2'd0, READ = 2'd1, WRITE = 2'd2 } op_e;
endpackage

// Don't: Verilator accepts an import in the header; Yosys's own reader doesn't
module decode
  import Cmd::*;
(
  input  op_e  op,
  output logic is_write
);
  assign is_write = (op == WRITE);
endmodule
```

**PKG-2 (MUST): Name an SV interface `{NAME}_intf`, and its file and its package, if it has one,
`{NAME}`.** TSSV writes them so, and Verilator stops on a package and an interface of one name
(`MODDUP`). TSSV writes the package only when it holds constants or types; an SV interface with no
package keeps the `_intf` name, so the name doesn't change when a package is added. Code that writes
an SV interface's name, such as a testbench generator or a hand-written testbench, takes it from
`svInterfaceName()` or writes the `_intf` name; `interfaceName()` names only the package and the
file. The generated-SV check fails on an SV interface whose name doesn't
end in `_intf`.

<!-- lint: do file
-->
```systemverilog
package Cmd;
  typedef enum logic [1:0] { NOP = 2'd0, READ = 2'd1, WRITE = 2'd2 } op_e;
endpackage

interface Cmd_intf;
  Cmd::op_e op;
  modport sink (input op);
endinterface

module decode (
  Cmd_intf.sink c,
  output logic  is_write
);
  assign is_write = (c.op == Cmd::WRITE);
endmodule

module top (
  input  Cmd::op_e op,
  output logic     is_write
);
  Cmd_intf bus ();
  assign bus.op = op;
  decode u_decode (.c(bus), .is_write(is_write));
endmodule
```

<!-- lint: dont file MODDUP
-->
```systemverilog
package Cmd;
  typedef enum logic [1:0] { NOP = 2'd0, READ = 2'd1, WRITE = 2'd2 } op_e;
endpackage

// Don't: the package and the interface share a name
interface Cmd;
  Cmd::op_e op;
  modport sink (input op);
endinterface
```

**PKG-3 (MUST): Keep the constants TSSV writes in their `UNUSEDPARAM` waiver, and add no
waiver of your own around a package or an interface.**
TSSV writes three waivers around an interface's file and a module's constants, each with its
justification (LINT-3):

- `UNUSEDPARAM` around the localparams of a package or a module, which TSSV writes from the
  parameters. Text may name only some of them, and Verilator's `-Wall` flags each one nothing
  uses.
- `DECLFILENAME` around the SV interface, since the file is named after the package.
- `TIMESCALEMOD` around a package, in a run that imports an SV file that sets a `` `timescale ``:
  a package read before that file has none.

A localparam that a module's own text declares, such as a state encoding (TSSV guide PARAM-4),
sits outside the waiver: if nothing uses it, Verilator flags it, as it should.

<!-- lint: do file
-->
```systemverilog
package Cfg;
  /* verilator lint_off UNUSEDPARAM */  // the parameters, for text that may name only some (LINT-3)
  localparam int unsigned depth = 16;
  localparam int unsigned dataWidth = 8;
  /* verilator lint_on UNUSEDPARAM */
endpackage

module last_entry (
  input  logic [3:0] count,
  output logic       last
);
  assign last = (count == 4'(Cfg::depth - 1));
endmodule
```

<!-- lint: dont file UNUSEDPARAM
-->
```systemverilog
package Cfg;
  localparam int unsigned depth = 16;
  localparam int unsigned dataWidth = 8;  // Don't: no waiver, and no user names it
endpackage

module last_entry (
  input  logic [3:0] count,
  output logic       last
);
  assign last = (count == 4'(Cfg::depth - 1));
endmodule
```

**PKG-4 (MUST): In a module with `noInterfacePorts`, name `<port>.<member>`, never the plain
port; in its parent, bind every member.**
TSSV writes such a module's interface port `<port>` as one plain port `<port>_<member>` per member,
and inside, a local instance named `<port>` with one assign per member
([concepts.md §4](../../framework/concepts.md#interface-ports-as-plain-ports-nointerfaceports)).
The module's own text names `<port>.<member>`, as it does without the setting. Text that drives
`<port>_<member>` drives it a second time, which Verilator doesn't flag, so review checks it. A
parent that leaves such a port unbound writes each output member open, `.<port>_<member>()`,
which Verilator's `-Wall` reports as `PINCONNECTEMPTY` (LINT-1). Bind the port, as MOD-6 of the
TSSV guide asks; TSSV then connects it member by member.

<!-- lint: do file
-->
```systemverilog
interface rd_intf;
  logic [7:0] ADDR;
  logic [7:0] DATA;
  modport inward (input ADDR, output DATA);
endinterface

module server (
  input  logic [7:0] mem_ADDR,
  output logic [7:0] mem_DATA
);
  rd_intf mem ();  // written by TSSV, with the assigns
  assign mem.ADDR = mem_ADDR;
  assign mem_DATA = mem.DATA;

  assign mem.DATA = ~mem.ADDR;  // the module's own text
endmodule

module top (
  input  logic [7:0] addr,
  output logic [7:0] data
);
  rd_intf bus ();
  assign bus.ADDR = addr;
  assign data = bus.DATA;
  server u_server (.mem_ADDR(bus.ADDR), .mem_DATA(bus.DATA));
endmodule
```

<!-- lint: dont file PINCONNECTEMPTY
-->
```systemverilog
module server (
  input  logic [7:0] mem_ADDR,
  output logic [7:0] mem_DATA
);
  assign mem_DATA = ~mem_ADDR;
endmodule

module top (
  input logic [7:0] addr
);
  // Don't: mem left unbound, so its output member is open
  server u_server (.mem_ADDR(addr), .mem_DATA());
endmodule
```

## Maintaining this document

This guide lives in `doc/rtl-style/sv-style/` with the examples and checks that verify it; see
[README.md](README.md) there. Every rule needs an entry in `rules.json` saying how it's
verified. Run `npm run check:rtl-style` after any change to a rule or an example.

`npm run lint:style-examples` (`doc/rtl-style/sv-style/tools/lint-style-examples.mjs`), one of those
checks, extracts every `systemverilog` example above and lints it with the Verilator version
pinned in the top-level `README.md`. Every SV example needs an HTML comment immediately before
its code fence. The comment doesn't show when the doc is rendered:

- `<!-- lint: do` marks an example that must pass `verilator --lint-only -Wall` with no
  warnings. Use it for every Do, "Also fine" and unlabeled example.
- `<!-- lint: dont CODE ...` marks an example that must trigger each listed warning. List the
  warnings the rule's text cites. Leave the list empty for a mistake Verilator doesn't flag,
  as in COMB-9, SEQ-4, SEQ-5 and SEQ-6. Another check catches it instead, such as
  `writeSystemVerilogFiles()`'s, or review.
- Each line after the first declares one port (`input logic [1:0] req`) or one module-scope
  declaration (`logic tmp;`). The script wraps the example in a module with those
  declarations, so every signal the example uses must be declared there.
- `file` after the kind (`<!-- lint: do file`, `<!-- lint: dont file MODDUP`) marks an example
  that is a whole file, such as a package beside a module, which no module can wrap. It takes no
  declarations, and is linted as it is, with `DECLFILENAME` off, since it holds several
  declarations in one file.
- Write each example as complete code, with no `...`, one example per code fence.

