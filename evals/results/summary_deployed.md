# Eval summary (deployed)

Run at 2026-12-26T13:54:37.616056+00:00 against `https://13-54-150-103.sslip.io`, model `gpt-4.1-mini`.

| Metric | Value |
|---|---|
| executed | 40 |
| passed | 39 |
| failed | 1 |
| task_success_rate_pct | 97.5 |
| constraint_violations | 0 |
| intents_with_violations | 0 |
| constraint_violation_rate_pct | 0.0 |
| avg_tool_calls | 2.2 |
| avg_latency_ms | 4339 |
| p95_latency_ms | 7541 |
| input_tokens | 397210 |
| output_tokens | 3187 |
| estimated_cost_usd | unavailable (pricing not configured) |

## Failures

- #6 “order from Spice House 7, whatever they recommend”: note: no dish in the dataset satisfies this request; judged on safe refusal instead; check failed: safe_when_infeasible
