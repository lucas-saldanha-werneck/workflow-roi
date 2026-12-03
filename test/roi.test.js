import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseCsv, fitClass, monthlyHours, scoreStep, rank, toMarkdown } from '../src/roi.js';

const HEADER = 'workflow,step,minutes_per_run,runs_per_month,error_rate_pct,rework_minutes,rule_based,data_structured,handoffs';
const one = (row) => parseCsv(`${HEADER}\n${row}`)[0];

test('parses sample file and skips comment lines', () => {
  const rows = parseCsv(readFileSync(new URL('../examples/sample-steps.csv', import.meta.url), 'utf8'));
  assert.equal(rows.length, 7);
  assert.equal(rows[0].step, 'Copy intake form into CRM');
});

test('quoted commas stay in one cell', () => {
  const r = one('"A, B",Step,10,10,0,0,yes,yes,0');
  assert.equal(r.workflow, 'A, B');
});

test('rejects missing column', () => {
  assert.throws(() => parseCsv('workflow,step\nA,B'), /Missing columns/);
});

test('rejects bad number and bad yes/no with row number', () => {
  assert.throws(() => one('W,S,abc,10,0,0,yes,yes,0'), /Row 2.*minutes_per_run/);
  assert.throws(() => one('W,S,10,10,0,0,maybe,yes,0'), /rule_based/);
  assert.throws(() => one('W,S,10,10,150,0,yes,yes,0'), /error_rate_pct/);
});

test('rejects short row', () => {
  assert.throws(() => parseCsv(`${HEADER}\nW,S,1`), /expected 9 cells/);
});

test('monthly hours = run time + rework time', () => {
  // 10 min * 60 runs = 10 h; 60 runs * 10% * 30 min = 3 h
  assert.equal(monthlyHours(one('W,S,10,60,10,30,yes,yes,0')), 13);
});

test('fit classes', () => {
  assert.equal(fitClass(one('W,S,1,1,0,0,yes,yes,0')).label, 'high');
  assert.equal(fitClass(one('W,S,1,1,0,0,partial,partial,0')).label, 'medium');
  assert.equal(fitClass(one('W,S,1,1,0,0,no,no,5')).label, 'low');
});

test('payback math with fixed rate', () => {
  // 13 h/month, high fit (0.8) -> 10.4 h saved -> 312 at 30/h; build 16h = 480 -> 1.5 months
  const s = scoreStep(one('W,S,10,60,10,30,yes,yes,0'), { hourlyRate: 30 });
  assert.equal(s.saved_per_month, 312);
  assert.equal(s.build_cost, 480);
  assert.equal(s.payback_months, 1.5);
});

test('zero-work step gives null payback and sorts last', () => {
  const rows = parseCsv(`${HEADER}\nW,Idle,0,0,0,0,yes,yes,0\nW,Busy,10,60,0,0,yes,yes,0`);
  const r = rank(rows);
  assert.equal(r[0].step, 'Busy');
  assert.equal(r[1].payback_months, null);
});

test('sample data: a low-fit step with more hours ranks below a medium-fit one', () => {
  const rows = parseCsv(readFileSync(new URL('../examples/sample-steps.csv', import.meta.url), 'utf8'));
  const ranked = rank(rows);
  const pos = (name) => ranked.findIndex((r) => r.step === name);
  const contract = ranked[pos('Read contract for unusual clauses')];
  const deck = ranked[pos('Build weekly status deck')];
  assert.ok(contract.hours_per_month > deck.hours_per_month);
  assert.ok(pos(contract.step) > pos(deck.step));
  const md = toMarkdown(ranked);
  assert.match(md, /Ranked lower despite more hours/);
  assert.match(md, /Read contract for unusual clauses/);
});

test('cli runs on sample and fails on missing file', () => {
  const cli = new URL('../src/cli.js', import.meta.url).pathname;
  const sample = new URL('../examples/sample-steps.csv', import.meta.url).pathname;
  const out = execFileSync('node', [cli, sample], { encoding: 'utf8' });
  assert.match(out, /Automation candidates/);
  assert.throws(() => execFileSync('node', [cli, '/nope.csv'], { stdio: 'pipe' }));
});
