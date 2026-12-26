# Eval summary (deployed)

Run at 2026-12-26T15:14:50.609293+00:00 against `https://13-54-150-103.sslip.io`, model `gpt-4.1-mini`.

| Metric | Value |
|---|---|
| executed | 40 |
| passed | 39 |
| failed | 1 |
| task_success_rate_pct | 97.5 |
| constraint_violations | 0 |
| intents_with_violations | 0 |
| constraint_violation_rate_pct | 0.0 |
| avg_tool_calls | 2.02 |
| avg_latency_ms | 4422 |
| p95_latency_ms | 7519 |
| input_tokens | 407551 |
| output_tokens | 3256 |
| estimated_cost_usd | 0.1682 |

## Failures

- #30 “jain food, gluten free”: no order preview although 111 dataset dishes satisfy the request; check failed: reached_preview
