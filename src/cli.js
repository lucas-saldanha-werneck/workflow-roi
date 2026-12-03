#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { parseCsv, rank, toMarkdown } from './roi.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const flag = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};

if (!file) {
  console.error('Usage: workflow-roi <steps.csv> [--rate 30] [--json out.json]');
  process.exit(2);
}
try {
  const rate = Number(flag('--rate', 30));
  if (!Number.isFinite(rate) || rate <= 0) throw new Error('--rate must be a positive number');
  const ranked = rank(parseCsv(readFileSync(file, 'utf8')), { hourlyRate: rate });
  process.stdout.write(toMarkdown(ranked, { hourlyRate: rate }));
  const json = flag('--json');
  if (json) writeFileSync(json, JSON.stringify(ranked, null, 2));
} catch (e) {
  console.error(`Error: ${e.message}`);
  process.exit(1);
}
