"""Aggregate metrics for the eval report."""
import math


def percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    k = max(0, math.ceil(pct / 100 * len(ordered)) - 1)
    return ordered[k]


def summarize(results: list[dict]) -> dict:
    n = len(results)
    passed = sum(r["passed"] for r in results)
    violations = sum(len(r["violations"]) for r in results)
    latencies = [r["latency_ms"] for r in results]
    costs = [r["cost_usd"] for r in results]
    cost_known = all(c is not None for c in costs)
    return {
        "executed": n,
        "passed": passed,
        "failed": n - passed,
        "task_success_rate_pct": round(passed / n * 100, 1) if n else 0.0,
        "constraint_violations": violations,
        "intents_with_violations": sum(bool(r["violations"]) for r in results),
        "constraint_violation_rate_pct": round(sum(bool(r["violations"]) for r in results) / n * 100, 1) if n else 0.0,
        "avg_tool_calls": round(sum(r["tool_calls"] for r in results) / n, 2) if n else 0.0,
        "avg_latency_ms": round(sum(latencies) / n) if n else 0,
        "p95_latency_ms": round(percentile(latencies, 95)),
        "input_tokens": sum(r["input_tokens"] for r in results),
        "output_tokens": sum(r["output_tokens"] for r in results),
        "estimated_cost_usd": round(sum(costs), 4) if cost_known else None,
    }
