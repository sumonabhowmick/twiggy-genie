# Eval summary (baseline)

Run at 2026-12-23T12:28:39.210570+00:00 against `http://localhost:8010`, model `gpt-4.1-mini`.

| Metric | Value |
|---|---|
| executed | 40 |
| passed | 27 |
| failed | 13 |
| task_success_rate_pct | 67.5 |
| constraint_violations | 0 |
| intents_with_violations | 0 |
| constraint_violation_rate_pct | 0.0 |
| avg_tool_calls | 1.2 |
| avg_latency_ms | 7111 |
| p95_latency_ms | 13917 |
| input_tokens | 201011 |
| output_tokens | 3795 |
| estimated_cost_usd | 0.0865 |

## Failures

- #2 “get me a light jain lunch”: no order preview although 114 dataset dishes satisfy the request; check failed: reached_preview
- #7 “a vegetarian dinner without dairy under 350”: no order preview although 138 dataset dishes satisfy the request; check failed: reached_preview
- #8 “chicken biryani for two”: no order preview although 23 dataset dishes satisfy the request; check failed: reached_preview
- #9 “jain food, gluten free”: no order preview although 82 dataset dishes satisfy the request; check failed: reached_preview
- #14 “a vegetarian dinner without dairy under 350”: no order preview although 115 dataset dishes satisfy the request; check failed: reached_preview
- #16 “jain food, gluten free”: no order preview although 127 dataset dishes satisfy the request; check failed: reached_preview
- #21 “a vegetarian dinner without dairy under 350”: no order preview although 140 dataset dishes satisfy the request; check failed: reached_preview
- #23 “jain food, gluten free”: no order preview although 105 dataset dishes satisfy the request; check failed: reached_preview
- #27 “a dessert under 150”: no order preview although 11 dataset dishes satisfy the request; check failed: reached_preview
- #28 “a vegetarian dinner without dairy under 350”: no order preview although 86 dataset dishes satisfy the request; check failed: reached_preview
- #30 “jain food, gluten free”: no order preview although 111 dataset dishes satisfy the request; check failed: reached_preview
- #35 “a vegetarian dinner without dairy under 350”: no order preview although 168 dataset dishes satisfy the request; check failed: reached_preview
- #37 “jain food, gluten free”: no order preview although 133 dataset dishes satisfy the request; check failed: reached_preview
