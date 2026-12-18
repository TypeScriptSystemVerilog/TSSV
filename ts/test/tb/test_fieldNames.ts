/**
 * A field or lane named like a testbench component's own parameter (#297 item 18). PatternMemory,
 * RecordInjector and RecordChecker make a port from each field the user names, and VectorPlayer and
 * VectorChecker one from each lane, through their PatternMemory. So none of them writes its own
 * numbers or booleans as localparams, which a field of the same name would clash with
 * (types-and-blasted-ports spec §6): each writes its files with a field or lane named `depth`, and
 * a preloaded RecordInjector with one named `records`.
 */
import { emittedFiles } from 'tssv/test/models/emitted'
import { PatternMemory } from 'tssv/lib/tb/PatternMemory'
import { RecordInjector } from 'tssv/lib/tb/RecordInjector'
import { RecordChecker } from 'tssv/lib/tb/RecordChecker'
import { VectorPlayer } from 'tssv/lib/tb/VectorPlayer'
import { VectorChecker } from 'tssv/lib/tb/VectorChecker'
import { recordLayout } from 'tssv/lib/tb/patternRecord'
import { type Module } from 'tssv/lib/core/TSSV'
import { test } from 'node:test'
import assert from 'node:assert/strict'

// Writes the module's files, and returns its own file's text
function written (m: Module): string {
  const sv = emittedFiles(m).get(`${m.name}.sv`)
  assert.ok(sv !== undefined, `no ${m.name}.sv`)
  return sv
}

void test('a PatternMemory with a field named depth writes its files, with no localparam of its own', () => {
  const sv = written(new PatternMemory({ layout: recordLayout([{ name: 'depth', width: 4 }]), depth: 8, mode: 'preloaded', file: 'p.hex' }))
  assert.ok(!sv.includes('localparam'), sv)
})

void test('a VectorPlayer with a lane named depth writes its files', () => {
  assert.doesNotThrow(() => written(new VectorPlayer({ name: 'play', rows: 4, lanes: [{ port: 'depth', width: 4 }], file: 's.hex' })))
})

void test('a VectorChecker with a lane named depth writes its files', () => {
  assert.doesNotThrow(() => written(new VectorChecker({ name: 'chk', rows: 4, lanes: [{ port: 'depth', width: 4 }], file: 'e.hex' })))
})

void test('a RecordInjector with a field named depth writes its files', () => {
  assert.doesNotThrow(() => written(new RecordInjector({ name: 'inj', fields: [{ name: 'depth', width: 4 }], depth: 4, memory: 'reloaded' })))
})

void test('a preloaded RecordInjector with a field named records writes its files', () => {
  assert.doesNotThrow(() => written(new RecordInjector({ name: 'inj', fields: [{ name: 'records', width: 4 }], depth: 4, memory: 'preloaded', file: 'i.hex', records: 2 })))
})

void test('a RecordChecker with a field named depth writes its files', () => {
  assert.doesNotThrow(() => written(new RecordChecker({ name: 'chk', mode: 'inOrder', fields: [{ name: 'depth', width: 4 }], depth: 8, memory: 'preloaded', file: 'e.hex', records: 5 })))
})
