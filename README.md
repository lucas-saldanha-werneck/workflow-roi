# workflow-roi

Independent demo, not affiliated with FullStack (cliente não diz).

A small command-line tool for the first hour of a workflow-automation engagement. You list the steps of a client's process in a CSV (minutes per run, runs per month, error rate, how rule-based the step is). It ranks the steps by how fast an automation would pay for itself.

I wrote it because the hard part of a discovery workshop is rarely finding things to automate. It is picking the first one. The step that eats the most hours is often a poor first target, and a table makes that visible.

## Run it

Needs Node 20 or newer. No dependencies.

```
node src/cli.js examples/sample-steps.csv
node src/cli.js examples/sample-steps.csv --rate 45 --json out.json
```

`--rate` is the hourly cost of the person doing the work (default 30). `--json` also writes the ranking as JSON.

CSV columns: `workflow, step, minutes_per_run, runs_per_month, error_rate_pct, rework_minutes, rule_based, data_structured, handoffs`. `rule_based` and `data_structured` take `yes`, `partial` or `no`. Lines starting with `#` are ignored.

## How it scores

- Hours per month = run time + rework time (runs times error rate times rework minutes).
- Fit is 0 to 5 points: 2 for rule-based, 2 for structured data, 1 for two or more handoffs. 4 or more is high, 2 or 3 is medium, below that is low.
- Share of hours an automation removes: 80% for high fit, 50% for medium, 20% for low.
- Build effort: 16, 40 or 80 hours by fit.
- Payback = build cost divided by monthly savings.

These numbers are my guesses, written as constants in `src/roi.js`. Replace them with what you know about a real client.

## Example output

The sample file is invented data. Two steps with low fit, "Read contract for unusual clauses" (26.5 h/month) and "Decide payment plan for late client" (25.5 h/month), cost more hours than "Build weekly status deck" (24.6 h/month) but rank below it, with payback near 15 months against 3.3. Hours alone would have put them higher.

## What was tested

- 11 automated tests, offline, with `node --test`: CSV parsing (comments, quoted commas, missing columns, bad numbers, short rows), the hours and payback arithmetic with hand-computed values, fit classes, null payback for a step with no work, the ranking on the sample file, and the command-line entry point.
- The tests run in GitHub Actions on every push.

## What was not tested

- The scoring weights and build-effort numbers are not calibrated against any real project. The ranking is only as good as those guesses and your inputs.
- No real client data was used, only the invented sample.
- Large files, other CSV dialects (semicolons, BOM, Excel exports) and Windows line endings beyond a basic split.
- No comparison against an actual automation outcome.

## License

MIT
