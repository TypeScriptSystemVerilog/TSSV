[**tssv**](README.md)

***

[tssv](README.md) / Types

# Types

User types: enums, packed structs and packed unions (types-and-blasted-ports spec §4.4 and
§5.2), and SystemVerilog's reserved words.

A type belongs to the interface or module whose `addType()` added it. An interface's type is
written in the interface's package, and named in full, `<package>::<type>`, everywhere else. A
module's type is written as a `typedef` in the module, named bare, and only the module's own
signals, constants and text use it.

## Classes

### `abstract` SVType

A user type: an enum, a packed struct or a packed union. Every type is packed, and each has a
name that is unique among its owner's types. Types are compared by their full names, so two
objects that describe one type, from two objects of one interface class with the same
parameters, are the same type.

#### Extended by

- [`Enum`](#enum)
- [`PackedStruct`](#packedstruct)
- [`PackedUnion`](#packedunion)

#### Constructors

##### Constructor

```ts
new SVType(name): SVType;
```

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `name` | `string` |

###### Returns

[`SVType`](#abstract-svtype)

#### Properties

| Property | Modifier | Type | Description |
| ------ | ------ | ------ | ------ |
| <a id="name-1"></a> `name` | `readonly` | `string` | the type's name in its package, such as `word_t` |
| <a id="owner"></a> `owner?` | `public` | [`TypeOwner`](#typeowner) | The interface or module that declares it, set when its `addType()` adds the type. A type belongs to one owner. |

#### Accessors

##### width

###### Get Signature

```ts
get abstract width(): number;
```

the width in bits

###### Returns

`number`

#### Methods

##### fieldTypes()

```ts
abstract fieldTypes(): SVType[];
```

the types it uses directly, in its fields or members

###### Returns

[`SVType`](#abstract-svtype)[]

##### definition()

```ts
abstract definition(): string;
```

the `typedef` that declares it in its package or module, unformatted

###### Returns

`string`

##### pack()

```ts
abstract pack(value): bigint;
```

The value's bits, for a test that drives a signal of this type.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `value` | [`PackValue`](#packvalue) | the value ([PackValue](#packvalue)) |

###### Returns

`bigint`

the bits, as a bigint of [SVType.width](#width-1) bits

###### Throws

`<type>: ...` for a field or member it doesn't have, a member name the enum doesn't
have, or a value that doesn't fit

##### unpack()

```ts
abstract unpack(bits): UnpackedValue;
```

The value of the bits, for a test that reads a signal of this type.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `bits` | `bigint` | the bits, as a bigint of [SVType.width](#width-1) bits |

###### Returns

[`UnpackedValue`](#unpackedvalue)

the value ([UnpackedValue](#unpackedvalue))

###### Throws

`<type>: ...` for bits that don't fit its width

##### fieldAt()

```ts
protected fieldAt(name): FieldPosition | undefined;
```

The field `name`, and its lowest bit in this type, or undefined if there is no such field.
An enum has no fields.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `name` | `string` |

###### Returns

[`FieldPosition`](#fieldposition) \| `undefined`

##### range()

```ts
range(path): BitRange;
```

The bit range of a field, or of a field of a field, within this type: `'head.dest'` names
`dest` in the field `head`. The first field of a struct holds its top bits, and every member
of a union holds them all.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `path` | `string` | the field's name, or the names down to it, joined with `.` |

###### Returns

[`BitRange`](#bitrange)

its range, `[msb:lsb]`, counted from bit 0 of this type

###### Throws

`<type>: it has no field <name>`, or `<type>: field <name> is plain, ...`, for a name
that isn't a field

##### member()

```ts
member(path): SelectedField;
```

The field that a member select names, such as `'head.kind'`, and its bit range within this
type. A builder takes the width of a member select through a typed signal, such as
`word.head.kind`, from it.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `path` | `string` | the field's name, or the names down to it, joined with `.` |

###### Returns

[`SelectedField`](#selectedfield)

the field, with its type or its width, and its range, `[msb:lsb]`, counted from bit 0
of this type

###### Throws

as [SVType.range](#range-1) does

##### packageName()

```ts
packageName(): string | undefined;
```

The package that declares it: the expanded name of the interface whose `addType()` added it.
Undefined for a module's own type, which the module declares in its text.

###### Returns

`string` \| `undefined`

###### Throws

`type <name> belongs to no interface or module: ...` if no `addType()` added it

##### qualify()

```ts
qualify(name): string;
```

A name that its owner declares, such as its own or an enum member's, as written outside the
owner's package: `<package>::<name>` for an interface's type, and `<name>` for a module's

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | `string` | the name |

###### Returns

`string`

the name as written

###### Throws

as [SVType.packageName](#packagename) does

##### qualifiedName()

```ts
qualifiedName(): string;
```

Its full name, as every use outside its package writes it: `<package>::<type>` for an
interface's type, and the bare name for a module's own type

###### Returns

`string`

###### Throws

as [SVType.packageName](#packagename) does

##### nameFor()

```ts
protected nameFor(t): string;
```

how this type's owner names `t`: its own types by name, another package's in full

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `t` | [`SVType`](#abstract-svtype) |

###### Returns

`string`

##### fieldDeclaration()

```ts
protected fieldDeclaration(f, comment?): string;
```

a field's declaration in this type's definition, with a comment if it has one

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `f` | [`TypeField`](#typefield) |
| `comment?` | `string` |

###### Returns

`string`

##### checkBits()

```ts
protected checkBits(bits): bigint;
```

`bits` checked against the width

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `bits` | `bigint` |

###### Returns

`bigint`

##### packField()

```ts
protected packField(f, value): bigint;
```

a field's bits from its value

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `f` | [`TypeField`](#typefield) |
| `value` | [`PackValue`](#packvalue) |

###### Returns

`bigint`

##### unpackField()

```ts
protected unpackField(f, bits): UnpackedValue;
```

a field's value from its bits

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `f` | [`TypeField`](#typefield) |
| `bits` | `bigint` |

###### Returns

[`UnpackedValue`](#unpackedvalue)

***

### Enum

An enum, written as `typedef enum logic [W-1:0] { A = W'd0, ... } <name>;`. Its members are
declared beside it, in its package or module, so each member's name is unique there.

#### Extends

- [`SVType`](#abstract-svtype)

#### Constructors

##### Constructor

```ts
new Enum(
   name, 
   width, 
   members
): Enum;
```

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | `string` | the type's name, ending in `_e` |
| `width` | `number` | its width in bits |
| `members` | `Record`\<`string`, `number` \| `bigint`\> | each member's name and value; the values are unique |

###### Returns

[`Enum`](#enum)

###### Throws

`enum <name>: ...` for a name that doesn't end in `_e`, a width that isn't a positive
whole number, no members, a member name that isn't a legal identifier or is an SV keyword, or
a value that doesn't fit or that two members share

###### Overrides

[`SVType`](#abstract-svtype).[`constructor`](#constructor)

#### Properties

| Property | Modifier | Type | Description | Inherited from |
| ------ | ------ | ------ | ------ | ------ |
| <a id="name-2"></a> `name` | `readonly` | `string` | the type's name in its package, such as `word_t` | [`SVType`](#abstract-svtype).[`name`](#name-1) |
| <a id="owner-1"></a> `owner?` | `public` | [`TypeOwner`](#typeowner) | The interface or module that declares it, set when its `addType()` adds the type. A type belongs to one owner. | [`SVType`](#abstract-svtype).[`owner`](#owner) |
| <a id="members"></a> `members` | `readonly` | `Readonly`\<`Record`\<`string`, `bigint`\>\> | each member's name and value | - |

#### Accessors

##### width

###### Get Signature

```ts
get width(): number;
```

the width in bits

###### Returns

`number`

###### Overrides

[`SVType`](#abstract-svtype).[`width`](#width-1)

#### Methods

##### fieldAt()

```ts
protected fieldAt(name): FieldPosition | undefined;
```

The field `name`, and its lowest bit in this type, or undefined if there is no such field.
An enum has no fields.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `name` | `string` |

###### Returns

[`FieldPosition`](#fieldposition) \| `undefined`

###### Inherited from

[`SVType`](#abstract-svtype).[`fieldAt`](#fieldat)

##### range()

```ts
range(path): BitRange;
```

The bit range of a field, or of a field of a field, within this type: `'head.dest'` names
`dest` in the field `head`. The first field of a struct holds its top bits, and every member
of a union holds them all.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `path` | `string` | the field's name, or the names down to it, joined with `.` |

###### Returns

[`BitRange`](#bitrange)

its range, `[msb:lsb]`, counted from bit 0 of this type

###### Throws

`<type>: it has no field <name>`, or `<type>: field <name> is plain, ...`, for a name
that isn't a field

###### Inherited from

[`SVType`](#abstract-svtype).[`range`](#range-1)

##### member()

```ts
member(path): SelectedField;
```

The field that a member select names, such as `'head.kind'`, and its bit range within this
type. A builder takes the width of a member select through a typed signal, such as
`word.head.kind`, from it.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `path` | `string` | the field's name, or the names down to it, joined with `.` |

###### Returns

[`SelectedField`](#selectedfield)

the field, with its type or its width, and its range, `[msb:lsb]`, counted from bit 0
of this type

###### Throws

as [SVType.range](#range-1) does

###### Inherited from

[`SVType`](#abstract-svtype).[`member`](#member)

##### packageName()

```ts
packageName(): string | undefined;
```

The package that declares it: the expanded name of the interface whose `addType()` added it.
Undefined for a module's own type, which the module declares in its text.

###### Returns

`string` \| `undefined`

###### Throws

`type <name> belongs to no interface or module: ...` if no `addType()` added it

###### Inherited from

[`SVType`](#abstract-svtype).[`packageName`](#packagename)

##### qualify()

```ts
qualify(name): string;
```

A name that its owner declares, such as its own or an enum member's, as written outside the
owner's package: `<package>::<name>` for an interface's type, and `<name>` for a module's

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | `string` | the name |

###### Returns

`string`

the name as written

###### Throws

as [SVType.packageName](#packagename) does

###### Inherited from

[`SVType`](#abstract-svtype).[`qualify`](#qualify)

##### qualifiedName()

```ts
qualifiedName(): string;
```

Its full name, as every use outside its package writes it: `<package>::<type>` for an
interface's type, and the bare name for a module's own type

###### Returns

`string`

###### Throws

as [SVType.packageName](#packagename) does

###### Inherited from

[`SVType`](#abstract-svtype).[`qualifiedName`](#qualifiedname)

##### nameFor()

```ts
protected nameFor(t): string;
```

how this type's owner names `t`: its own types by name, another package's in full

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `t` | [`SVType`](#abstract-svtype) |

###### Returns

`string`

###### Inherited from

[`SVType`](#abstract-svtype).[`nameFor`](#namefor)

##### fieldDeclaration()

```ts
protected fieldDeclaration(f, comment?): string;
```

a field's declaration in this type's definition, with a comment if it has one

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `f` | [`TypeField`](#typefield) |
| `comment?` | `string` |

###### Returns

`string`

###### Inherited from

[`SVType`](#abstract-svtype).[`fieldDeclaration`](#fielddeclaration)

##### checkBits()

```ts
protected checkBits(bits): bigint;
```

`bits` checked against the width

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `bits` | `bigint` |

###### Returns

`bigint`

###### Inherited from

[`SVType`](#abstract-svtype).[`checkBits`](#checkbits)

##### packField()

```ts
protected packField(f, value): bigint;
```

a field's bits from its value

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `f` | [`TypeField`](#typefield) |
| `value` | [`PackValue`](#packvalue) |

###### Returns

`bigint`

###### Inherited from

[`SVType`](#abstract-svtype).[`packField`](#packfield)

##### unpackField()

```ts
protected unpackField(f, bits): UnpackedValue;
```

a field's value from its bits

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `f` | [`TypeField`](#typefield) |
| `bits` | `bigint` |

###### Returns

[`UnpackedValue`](#unpackedvalue)

###### Inherited from

[`SVType`](#abstract-svtype).[`unpackField`](#unpackfield)

##### fieldTypes()

```ts
fieldTypes(): SVType[];
```

the types it uses directly, in its fields or members

###### Returns

[`SVType`](#abstract-svtype)[]

###### Overrides

[`SVType`](#abstract-svtype).[`fieldTypes`](#fieldtypes)

##### definition()

```ts
definition(): string;
```

the `typedef` that declares it in its package or module, unformatted

###### Returns

`string`

###### Overrides

[`SVType`](#abstract-svtype).[`definition`](#definition)

##### pack()

```ts
pack(value): bigint;
```

The value's bits, for a test that drives a signal of this type.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `value` | [`PackValue`](#packvalue) | the value ([PackValue](#packvalue)) |

###### Returns

`bigint`

the bits, as a bigint of [SVType.width](#width-1) bits

###### Throws

`<type>: ...` for a field or member it doesn't have, a member name the enum doesn't
have, or a value that doesn't fit

###### Overrides

[`SVType`](#abstract-svtype).[`pack`](#pack)

##### unpack()

```ts
unpack(bits): UnpackedValue;
```

The value of the bits, for a test that reads a signal of this type.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `bits` | `bigint` | the bits, as a bigint of [SVType.width](#width-1) bits |

###### Returns

[`UnpackedValue`](#unpackedvalue)

the value ([UnpackedValue](#unpackedvalue))

###### Throws

`<type>: ...` for bits that don't fit its width

###### Overrides

[`SVType`](#abstract-svtype).[`unpack`](#unpack)

***

### PackedStruct

A packed struct. The first field is the most significant: it holds the struct's top bits.

#### Extends

- [`SVType`](#abstract-svtype)

#### Constructors

##### Constructor

```ts
new PackedStruct(name, fields): PackedStruct;
```

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | `string` | the type's name, ending in `_t` |
| `fields` | [`TypeField`](#typefield)[] | its fields, most significant first |

###### Returns

[`PackedStruct`](#packedstruct)

###### Throws

`struct <name>: ...` for a name that doesn't end in `_t`, no fields, a field name
that isn't a legal identifier or is an SV keyword or is declared twice, or a field with both
a type and a width, or a width that isn't a positive whole number

###### Overrides

[`SVType`](#abstract-svtype).[`constructor`](#constructor)

#### Properties

| Property | Modifier | Type | Default value | Description | Inherited from |
| ------ | ------ | ------ | ------ | ------ | ------ |
| <a id="name-3"></a> `name` | `readonly` | `string` | `undefined` | the type's name in its package, such as `word_t` | [`SVType`](#abstract-svtype).[`name`](#name-1) |
| <a id="owner-2"></a> `owner?` | `public` | [`TypeOwner`](#typeowner) | `undefined` | The interface or module that declares it, set when its `addType()` adds the type. A type belongs to one owner. | [`SVType`](#abstract-svtype).[`owner`](#owner) |
| <a id="fields"></a> `fields` | `readonly` | [`TypeField`](#typefield)[] | `undefined` | its fields, most significant first, with any pad field a union added at the top | - |
| <a id="padbits"></a> `padBits` | `public` | `number` | `0` | the bits of the pad field a union added, or 0 | - |

#### Accessors

##### width

###### Get Signature

```ts
get width(): number;
```

the width in bits

###### Returns

`number`

###### Overrides

[`SVType`](#abstract-svtype).[`width`](#width-1)

#### Methods

##### range()

```ts
range(path): BitRange;
```

The bit range of a field, or of a field of a field, within this type: `'head.dest'` names
`dest` in the field `head`. The first field of a struct holds its top bits, and every member
of a union holds them all.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `path` | `string` | the field's name, or the names down to it, joined with `.` |

###### Returns

[`BitRange`](#bitrange)

its range, `[msb:lsb]`, counted from bit 0 of this type

###### Throws

`<type>: it has no field <name>`, or `<type>: field <name> is plain, ...`, for a name
that isn't a field

###### Inherited from

[`SVType`](#abstract-svtype).[`range`](#range-1)

##### member()

```ts
member(path): SelectedField;
```

The field that a member select names, such as `'head.kind'`, and its bit range within this
type. A builder takes the width of a member select through a typed signal, such as
`word.head.kind`, from it.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `path` | `string` | the field's name, or the names down to it, joined with `.` |

###### Returns

[`SelectedField`](#selectedfield)

the field, with its type or its width, and its range, `[msb:lsb]`, counted from bit 0
of this type

###### Throws

as [SVType.range](#range-1) does

###### Inherited from

[`SVType`](#abstract-svtype).[`member`](#member)

##### packageName()

```ts
packageName(): string | undefined;
```

The package that declares it: the expanded name of the interface whose `addType()` added it.
Undefined for a module's own type, which the module declares in its text.

###### Returns

`string` \| `undefined`

###### Throws

`type <name> belongs to no interface or module: ...` if no `addType()` added it

###### Inherited from

[`SVType`](#abstract-svtype).[`packageName`](#packagename)

##### qualify()

```ts
qualify(name): string;
```

A name that its owner declares, such as its own or an enum member's, as written outside the
owner's package: `<package>::<name>` for an interface's type, and `<name>` for a module's

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | `string` | the name |

###### Returns

`string`

the name as written

###### Throws

as [SVType.packageName](#packagename) does

###### Inherited from

[`SVType`](#abstract-svtype).[`qualify`](#qualify)

##### qualifiedName()

```ts
qualifiedName(): string;
```

Its full name, as every use outside its package writes it: `<package>::<type>` for an
interface's type, and the bare name for a module's own type

###### Returns

`string`

###### Throws

as [SVType.packageName](#packagename) does

###### Inherited from

[`SVType`](#abstract-svtype).[`qualifiedName`](#qualifiedname)

##### nameFor()

```ts
protected nameFor(t): string;
```

how this type's owner names `t`: its own types by name, another package's in full

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `t` | [`SVType`](#abstract-svtype) |

###### Returns

`string`

###### Inherited from

[`SVType`](#abstract-svtype).[`nameFor`](#namefor)

##### fieldDeclaration()

```ts
protected fieldDeclaration(f, comment?): string;
```

a field's declaration in this type's definition, with a comment if it has one

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `f` | [`TypeField`](#typefield) |
| `comment?` | `string` |

###### Returns

`string`

###### Inherited from

[`SVType`](#abstract-svtype).[`fieldDeclaration`](#fielddeclaration)

##### checkBits()

```ts
protected checkBits(bits): bigint;
```

`bits` checked against the width

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `bits` | `bigint` |

###### Returns

`bigint`

###### Inherited from

[`SVType`](#abstract-svtype).[`checkBits`](#checkbits)

##### packField()

```ts
protected packField(f, value): bigint;
```

a field's bits from its value

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `f` | [`TypeField`](#typefield) |
| `value` | [`PackValue`](#packvalue) |

###### Returns

`bigint`

###### Inherited from

[`SVType`](#abstract-svtype).[`packField`](#packfield)

##### unpackField()

```ts
protected unpackField(f, bits): UnpackedValue;
```

a field's value from its bits

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `f` | [`TypeField`](#typefield) |
| `bits` | `bigint` |

###### Returns

[`UnpackedValue`](#unpackedvalue)

###### Inherited from

[`SVType`](#abstract-svtype).[`unpackField`](#unpackfield)

##### fieldTypes()

```ts
fieldTypes(): SVType[];
```

the types it uses directly, in its fields or members

###### Returns

[`SVType`](#abstract-svtype)[]

###### Overrides

[`SVType`](#abstract-svtype).[`fieldTypes`](#fieldtypes)

##### padTo()

```ts
padTo(to, by): number;
```

Adds a pad field at the top, so that the struct is `to` bits wide. A union calls it for a
narrower struct member. The field is `pad`, or `pad1`, `pad2`, ... if the struct has a `pad`.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `to` | `number` | the width |
| `by` | `string` | the union, for the field's comment |

###### Returns

`number`

the pad field's width

###### Throws

`struct <name>: ...` if it already belongs to an interface or a module, whose
declaration of it would change, or a union already padded it

##### fieldAt()

```ts
protected fieldAt(name): FieldPosition | undefined;
```

The field `name`, and its lowest bit in this type, or undefined if there is no such field.
An enum has no fields.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `name` | `string` |

###### Returns

[`FieldPosition`](#fieldposition) \| `undefined`

###### Overrides

[`SVType`](#abstract-svtype).[`fieldAt`](#fieldat)

##### definition()

```ts
definition(): string;
```

the `typedef` that declares it in its package or module, unformatted

###### Returns

`string`

###### Overrides

[`SVType`](#abstract-svtype).[`definition`](#definition)

##### pack()

```ts
pack(value): bigint;
```

The value's bits, for a test that drives a signal of this type.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `value` | [`PackValue`](#packvalue) | the value ([PackValue](#packvalue)) |

###### Returns

`bigint`

the bits, as a bigint of [SVType.width](#width-1) bits

###### Throws

`<type>: ...` for a field or member it doesn't have, a member name the enum doesn't
have, or a value that doesn't fit

###### Overrides

[`SVType`](#abstract-svtype).[`pack`](#pack)

##### unpack()

```ts
unpack(bits): UnpackedValue;
```

The value of the bits, for a test that reads a signal of this type.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `bits` | `bigint` | the bits, as a bigint of [SVType.width](#width-1) bits |

###### Returns

[`UnpackedValue`](#unpackedvalue)

the value ([UnpackedValue](#unpackedvalue))

###### Throws

`<type>: ...` for bits that don't fit its width

###### Overrides

[`SVType`](#abstract-svtype).[`unpack`](#unpack)

***

### PackedUnion

A packed union. Every member has the width of the widest: a narrower struct member gets a pad
field at its top ([PackedStruct.padTo](#padto)), and a narrower plain member is widened.
[PackedUnion.padding](#padding) reports each.

#### Extends

- [`SVType`](#abstract-svtype)

#### Constructors

##### Constructor

```ts
new PackedUnion(name, members): PackedUnion;
```

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | `string` | the type's name, ending in `_t` |
| `members` | [`TypeField`](#typefield)[] | its members |

###### Returns

[`PackedUnion`](#packedunion)

###### Throws

`union <name>: ...` for a name that doesn't end in `_t`, no members, a member name
that isn't a legal identifier or is an SV keyword or is declared twice, a narrower member that
is an enum or a union, which can't be padded, or a narrower struct that can't be
([PackedStruct.padTo](#padto))

###### Overrides

[`SVType`](#abstract-svtype).[`constructor`](#constructor)

#### Properties

| Property | Modifier | Type | Default value | Description | Inherited from |
| ------ | ------ | ------ | ------ | ------ | ------ |
| <a id="name-4"></a> `name` | `readonly` | `string` | `undefined` | the type's name in its package, such as `word_t` | [`SVType`](#abstract-svtype).[`name`](#name-1) |
| <a id="owner-3"></a> `owner?` | `public` | [`TypeOwner`](#typeowner) | `undefined` | The interface or module that declares it, set when its `addType()` adds the type. A type belongs to one owner. | [`SVType`](#abstract-svtype).[`owner`](#owner) |
| <a id="members-1"></a> `members` | `readonly` | [`TypeField`](#typefield)[] | `undefined` | its members | - |
| <a id="padding"></a> `padding` | `readonly` | `string`[] | `[]` | what padding did, one line per member it changed | - |

#### Accessors

##### width

###### Get Signature

```ts
get width(): number;
```

the width in bits

###### Returns

`number`

###### Overrides

[`SVType`](#abstract-svtype).[`width`](#width-1)

#### Methods

##### range()

```ts
range(path): BitRange;
```

The bit range of a field, or of a field of a field, within this type: `'head.dest'` names
`dest` in the field `head`. The first field of a struct holds its top bits, and every member
of a union holds them all.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `path` | `string` | the field's name, or the names down to it, joined with `.` |

###### Returns

[`BitRange`](#bitrange)

its range, `[msb:lsb]`, counted from bit 0 of this type

###### Throws

`<type>: it has no field <name>`, or `<type>: field <name> is plain, ...`, for a name
that isn't a field

###### Inherited from

[`SVType`](#abstract-svtype).[`range`](#range-1)

##### member()

```ts
member(path): SelectedField;
```

The field that a member select names, such as `'head.kind'`, and its bit range within this
type. A builder takes the width of a member select through a typed signal, such as
`word.head.kind`, from it.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `path` | `string` | the field's name, or the names down to it, joined with `.` |

###### Returns

[`SelectedField`](#selectedfield)

the field, with its type or its width, and its range, `[msb:lsb]`, counted from bit 0
of this type

###### Throws

as [SVType.range](#range-1) does

###### Inherited from

[`SVType`](#abstract-svtype).[`member`](#member)

##### packageName()

```ts
packageName(): string | undefined;
```

The package that declares it: the expanded name of the interface whose `addType()` added it.
Undefined for a module's own type, which the module declares in its text.

###### Returns

`string` \| `undefined`

###### Throws

`type <name> belongs to no interface or module: ...` if no `addType()` added it

###### Inherited from

[`SVType`](#abstract-svtype).[`packageName`](#packagename)

##### qualify()

```ts
qualify(name): string;
```

A name that its owner declares, such as its own or an enum member's, as written outside the
owner's package: `<package>::<name>` for an interface's type, and `<name>` for a module's

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | `string` | the name |

###### Returns

`string`

the name as written

###### Throws

as [SVType.packageName](#packagename) does

###### Inherited from

[`SVType`](#abstract-svtype).[`qualify`](#qualify)

##### qualifiedName()

```ts
qualifiedName(): string;
```

Its full name, as every use outside its package writes it: `<package>::<type>` for an
interface's type, and the bare name for a module's own type

###### Returns

`string`

###### Throws

as [SVType.packageName](#packagename) does

###### Inherited from

[`SVType`](#abstract-svtype).[`qualifiedName`](#qualifiedname)

##### nameFor()

```ts
protected nameFor(t): string;
```

how this type's owner names `t`: its own types by name, another package's in full

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `t` | [`SVType`](#abstract-svtype) |

###### Returns

`string`

###### Inherited from

[`SVType`](#abstract-svtype).[`nameFor`](#namefor)

##### fieldDeclaration()

```ts
protected fieldDeclaration(f, comment?): string;
```

a field's declaration in this type's definition, with a comment if it has one

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `f` | [`TypeField`](#typefield) |
| `comment?` | `string` |

###### Returns

`string`

###### Inherited from

[`SVType`](#abstract-svtype).[`fieldDeclaration`](#fielddeclaration)

##### checkBits()

```ts
protected checkBits(bits): bigint;
```

`bits` checked against the width

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `bits` | `bigint` |

###### Returns

`bigint`

###### Inherited from

[`SVType`](#abstract-svtype).[`checkBits`](#checkbits)

##### packField()

```ts
protected packField(f, value): bigint;
```

a field's bits from its value

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `f` | [`TypeField`](#typefield) |
| `value` | [`PackValue`](#packvalue) |

###### Returns

`bigint`

###### Inherited from

[`SVType`](#abstract-svtype).[`packField`](#packfield)

##### unpackField()

```ts
protected unpackField(f, bits): UnpackedValue;
```

a field's value from its bits

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `f` | [`TypeField`](#typefield) |
| `bits` | `bigint` |

###### Returns

[`UnpackedValue`](#unpackedvalue)

###### Inherited from

[`SVType`](#abstract-svtype).[`unpackField`](#unpackfield)

##### fieldTypes()

```ts
fieldTypes(): SVType[];
```

the types it uses directly, in its fields or members

###### Returns

[`SVType`](#abstract-svtype)[]

###### Overrides

[`SVType`](#abstract-svtype).[`fieldTypes`](#fieldtypes)

##### fieldAt()

```ts
protected fieldAt(name): FieldPosition | undefined;
```

The field `name`, and its lowest bit in this type, or undefined if there is no such field.
An enum has no fields.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `name` | `string` |

###### Returns

[`FieldPosition`](#fieldposition) \| `undefined`

###### Overrides

[`SVType`](#abstract-svtype).[`fieldAt`](#fieldat)

##### definition()

```ts
definition(): string;
```

###### Returns

`string`

###### Throws

`union <name>: ...` if its members' widths differ: a struct member padded since, for
another union

###### Overrides

[`SVType`](#abstract-svtype).[`definition`](#definition)

##### pack()

```ts
pack(value): bigint;
```

The value's bits, for a test that drives a signal of this type.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `value` | [`PackValue`](#packvalue) | the value ([PackValue](#packvalue)) |

###### Returns

`bigint`

the bits, as a bigint of [SVType.width](#width-1) bits

###### Throws

`<type>: ...` for a field or member it doesn't have, a member name the enum doesn't
have, or a value that doesn't fit

###### Overrides

[`SVType`](#abstract-svtype).[`pack`](#pack)

##### unpack()

```ts
unpack(bits): UnpackedValue;
```

The value of the bits, for a test that reads a signal of this type.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `bits` | `bigint` | the bits, as a bigint of [SVType.width](#width-1) bits |

###### Returns

[`UnpackedValue`](#unpackedvalue)

the value ([UnpackedValue](#unpackedvalue))

###### Throws

`<type>: ...` for bits that don't fit its width

###### Overrides

[`SVType`](#abstract-svtype).[`unpack`](#unpack)

## Interfaces

### TypeOwner

What a type needs of the interface or module it belongs to: where that declares its types

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="typescope-1"></a> `typeScope` | () => [`TypeScope`](#typescope) | where the owner declares its types |

***

### TypeField

A field of a struct, or a member of a union: a plain `logic` field of a width, or a field of
another type, from the same interface or another one. It has one of `width` and `type`.

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="name"></a> `name` | `string` | the field's name |
| <a id="width"></a> `width?` | `number` | its width in bits, for a plain `logic` field; default 1 |
| <a id="type"></a> `type?` | [`SVType`](#abstract-svtype) | its type: an enum, a struct or a union |
| <a id="issigned"></a> `isSigned?` | `boolean` | declares a plain field `signed` |

***

### FieldPosition

A field of a struct or union, and where it sits

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="field"></a> `field` | [`TypeField`](#typefield) | the field |
| <a id="lsb"></a> `lsb` | `number` | its lowest bit in the struct or union |

***

### SelectedField

What [SVType.member](#member) returns: the field a member select names, and where it is

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="field-1"></a> `field` | [`TypeField`](#typefield) | the field, with its type or its width |
| <a id="range"></a> `range` | [`BitRange`](#bitrange) | its bit range, counted from bit 0 of the type the select starts from |

***

### BitRange

A field's bits within its type, `[msb:lsb]`

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="msb"></a> `msb` | `number` | the most significant bit |
| <a id="lsb-1"></a> `lsb` | `number` | the least significant bit |

## Type Aliases

### TypeScope

```ts
type TypeScope = 
  | {
  package: string;
}
  | {
  module: string;
};
```

Where a type is declared: in an interface's package, `{ package: <interface's expanded name> }`,
or in a module's own text, `{ module: <module name> }`

#### Union Members

##### Type Literal

```ts
{
  package: string;
}
```

| Name | Type | Description |
| ------ | ------ | ------ |
| `package` | `string` | the package's name: the interface's expanded name |

***

##### Type Literal

```ts
{
  module: string;
}
```

| Name | Type | Description |
| ------ | ------ | ------ |
| `module` | `string` | the module's name |

***

### PackValue

```ts
type PackValue = 
  | number
  | bigint
  | string
  | {
[field: string]: PackValue;
};
```

A value for [SVType.pack](#pack): for a plain field, a number or bigint; for an enum, a member's
name or its value; for a struct, an object with a value for some of its fields, the others 0;
for a union, an object with a value for one of its members. A number or bigint is also taken
as a struct's or union's bits as they are.

***

### UnpackedValue

```ts
type UnpackedValue = 
  | bigint
  | string
  | {
[field: string]: UnpackedValue;
};
```

A value from [SVType.unpack](#unpack): for a plain field, a bigint; for an enum, the name of the
member with that value, or the value if no member has it; for a struct, an object with each
field's value; for a union, an object with each member's view of the same bits.

## Variables

### SV\_KEYWORDS

```ts
const SV_KEYWORDS: ReadonlySet<string>;
```

SystemVerilog's reserved words (IEEE 1800-2017 Annex B). A name TSSV writes as a declaration,
such as a module's localparam, must not be one of them.

## Functions

### typeClosure()

```ts
function typeClosure(types): SVType[];
```

Every type that `types` uses, its own and other owners', each after the types it uses: the
order a package or a module declares its own in

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `types` | readonly [`SVType`](#abstract-svtype)[] |

#### Returns

[`SVType`](#abstract-svtype)[]
