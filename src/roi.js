// Core logic: parse CSV, score steps, rank them. No I/O here, so tests stay offline.

export const REQUIRED = [
  'workflow', 'step', 'minutes_per_run', 'runs_per_month',
  'error_rate_pct', 'rework_minutes', 'rule_based', 'data_structured', 'handoffs',
];

// Assumed build effort in hours per fit class. These are knobs, not facts.
export const BUILD_HOURS = { high: 16, medium: 40, low: 80 };

export function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'));
  if (lines.length < 2) throw new Error('CSV needs a header and at least one row');
  const header = splitLine(lines[0]).map((h) => h.trim());
  const missing = REQUIRED.filter((c) => !header.includes(c));
  if (missing.length) throw new Error(`Missing columns: ${missing.join(', ')}`);
  return lines.slice(1).map((line, i) => {
    const cells = splitLine(line);
    if (cells.length !== header.length) {
      throw new Error(`Row ${i + 2}: expected ${header.length} cells, got ${cells.length}`);
    }
    const row = Object.fromEntries(header.map((h, j) => [h, cells[j].trim()]));
    return normalize(row, i + 2);
  });
}

function splitLine(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === ',' && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

function num(v, name, rowNo, { min = 0, max = Infinity } = {}) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new Error(`Row ${rowNo}: "${name}" must be a number between ${min} and ${max}, got "${v}"`);
  }
  return n;
}

function yesNo(v, name, rowNo) {
  const s = v.toLowerCase();
  if (!['yes', 'no', 'partial'].includes(s)) {
    throw new Error(`Row ${rowNo}: "${name}" must be yes, no or partial, got "${v}"`);
  }
  return s;
}

function normalize(r, rowNo) {
  return {
    workflow: r.workflow,
    step: r.step,
    minutes_per_run: num(r.minutes_per_run, 'minutes_per_run', rowNo),
    runs_per_month: num(r.runs_per_month, 'runs_per_month', rowNo),
    error_rate_pct: num(r.error_rate_pct, 'error_rate_pct', rowNo, { max: 100 }),
    rework_minutes: num(r.rework_minutes, 'rework_minutes', rowNo),
    rule_based: yesNo(r.rule_based, 'rule_based', rowNo),
    data_structured: yesNo(r.data_structured, 'data_structured', rowNo),
    handoffs: num(r.handoffs, 'handoffs', rowNo),
  };
}

const POINTS = { yes: 2, partial: 1, no: 0 };

// Fit: how easy is this step to automate? 0..5 -> high / medium / low.
export function fitClass(step) {
  const score = POINTS[step.rule_based] + POINTS[step.data_structured] + (step.handoffs >= 2 ? 1 : 0);
  if (score >= 4) return { score, label: 'high', share: 0.8 };
  if (score >= 2) return { score, label: 'medium', share: 0.5 };
  return { score, label: 'low', share: 0.2 };
}

export function monthlyHours(step) {
  const run = (step.minutes_per_run * step.runs_per_month) / 60;
  const rework = (step.runs_per_month * (step.error_rate_pct / 100) * step.rework_minutes) / 60;
  return run + rework;
}

export function scoreStep(step, { hourlyRate = 30 } = {}) {
  const hours = monthlyHours(step);
  const fit = fitClass(step);
  const savedHours = hours * fit.share;
  const savedMoney = savedHours * hourlyRate;
  const buildCost = BUILD_HOURS[fit.label] * hourlyRate;
  const payback = savedMoney > 0 ? buildCost / savedMoney : Infinity;
  return {
    workflow: step.workflow,
    step: step.step,
    hours_per_month: round(hours),
    fit: fit.label,
    saved_hours_per_month: round(savedHours),
    saved_per_month: round(savedMoney),
    build_cost: round(buildCost),
    payback_months: Number.isFinite(payback) ? round(payback) : null,
  };
}

export function rank(steps, opts) {
  return steps
    .map((s) => scoreStep(s, opts))
    .sort((a, b) => (a.payback_months ?? Infinity) - (b.payback_months ?? Infinity));
}

const round = (n) => Math.round(n * 10) / 10;

export function toMarkdown(ranked, { hourlyRate = 30 } = {}) {
  const lines = [
    '# Automation candidates, fastest payback first',
    '',
    `Assumptions: ${hourlyRate}/hour, build effort ${Object.entries(BUILD_HOURS).map(([k, v]) => `${k}=${v}h`).join(', ')}. Change them in your own data; they are guesses.`,
    '',
    '| # | Workflow | Step | Hours/month | Fit | Saved/month | Build cost | Payback (months) |',
    '|---|---|---|---|---|---|---|---|',
  ];
  ranked.forEach((r, i) => {
    lines.push(`| ${i + 1} | ${r.workflow} | ${r.step} | ${r.hours_per_month} | ${r.fit} | ${r.saved_per_month} | ${r.build_cost} | ${r.payback_months ?? 'n/a'} |`);
  });
  const biggest = [...ranked].sort((a, b) => b.hours_per_month - a.hours_per_month)[0];
  const best = ranked[0];
  lines.push('');
  if (biggest && best && biggest !== best) {
    lines.push(`Note: the step that eats the most hours ("${biggest.step}", ${biggest.hours_per_month} h/month) is not the best first target. "${best.step}" pays back sooner (${best.payback_months} months vs ${biggest.payback_months ?? 'n/a'}).`);
  } else if (best) {
    lines.push(`Note: "${best.step}" is both the biggest time sink and the fastest payback.`);
  }
  // Steps that cost more hours than a step ranked above them: hours alone mislead.
  const skipped = ranked.filter((r, i) => ranked.slice(0, i).some((p) => p.hours_per_month < r.hours_per_month));
  if (skipped.length) {
    lines.push('');
    lines.push('Ranked lower despite more hours than a step above them (low fit makes them slow to pay back):');
    skipped.forEach((r) => lines.push(`- ${r.step}: ${r.hours_per_month} h/month, fit ${r.fit}, payback ${r.payback_months ?? 'n/a'} months`));
  }
  return lines.join('\n') + '\n';
}
