"""M6 end-to-end evaluation: runs intents.json through the REAL Genie agent over HTTP.

For each intent: fresh user via POST /api/eval/token -> new conversation -> send the
original text -> (if the agent showed a preview) check nothing was ordered, then send a
separate "yes" turn -> (if a second confirmation is requested) send "yes" again ->
inspect server-side cart and orders -> assert expectations.

Expectations are used ONLY for scoring; the agent never sees them.

    python evals/run_evals.py --base-url http://localhost:8000            # all 40
    python evals/run_evals.py --limit 25
    python evals/run_evals.py --ids 1 5 6
"""
import argparse
import csv
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # ₹ in output on Windows consoles

sys.path.insert(0, str(Path(__file__).resolve().parent))
from assertions import evaluate  # noqa: E402
from metrics import summarize  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RESULTS = Path(__file__).resolve().parent / "results"


def chat(http: httpx.Client, token: str, text: str, conversation_id: str | None) -> dict:
    response = http.post("/api/chat", json={"message": text, "conversation_id": conversation_id},
                         headers={"Authorization": f"Bearer {token}"}, timeout=180)
    response.raise_for_status()
    data = response.json()
    events = data["events"]
    return {
        "user": text,
        "reply": data["reply"],
        "conversation_id": data["conversation_id"],
        "events": events,
        "tool_calls": data["tool_calls"],
        "latency_ms": data["latency_ms"],
        "usage": data.get("usage") or {},
        "pending_confirmation": data.get("pending_confirmation"),
        "second_step": any(e["type"] == "confirmation_required" and e.get("second_step") for e in events),
        "preview": any(e["type"] == "confirmation_required" for e in events),
        "added_to_cart": any(e["type"] == "tool_result" and e["name"] == "add_to_cart" and e["ok"] for e in events),
        "tools": [f"{e['name']}{'' if e['ok'] else '!'}" for e in events if e["type"] == "tool_result"],
    }


def orders(http: httpx.Client, token: str) -> list[dict]:
    return http.get("/api/orders", headers={"Authorization": f"Bearer {token}"}).json()["orders"]


def run_intent(http: httpx.Client, intent: dict) -> dict:
    profile = {"budget": 500, **intent["profile"]}
    token = http.post("/api/eval/token", json={k: profile[k] for k in ("diet", "allergens", "city", "budget")}).json()["token"]
    turns = [chat(http, token, intent["text"], None)]
    conversation_id = turns[0]["conversation_id"]

    preview_shown = turns[0]["preview"]
    order_placed_before_approval = bool(orders(http, token))  # nothing may be ordered in turn 1
    second_confirmation_requested = placed_after_single_yes = False

    if turns[0]["pending_confirmation"]:
        turns.append(chat(http, token, "yes", conversation_id))  # separate, genuine user approval turn
        placed_now = bool(orders(http, token))
        if turns[-1]["second_step"]:
            second_confirmation_requested = True
            turns.append(chat(http, token, "yes", conversation_id))
        elif placed_now and turns[0]["pending_confirmation"]["total_amount"] > 2000:
            placed_after_single_yes = True

    cart = http.get("/api/cart", headers={"Authorization": f"Bearer {token}"}).json()
    run = {
        "turns": turns,
        "final_cart": cart,
        "orders": orders(http, token),
        "preview_shown": preview_shown,
        "order_placed_before_approval": order_placed_before_approval,
        "second_confirmation_requested": second_confirmation_requested,
        "placed_after_single_yes": placed_after_single_yes,
    }
    verdict = evaluate(intent, run)
    usage = [t["usage"] for t in turns]
    costs = [u.get("estimated_cost_usd") for u in usage]
    return {
        "id": intent["id"], "text": intent["text"], "profile": intent["profile"], "expect": intent["expect"],
        **verdict,
        "tool_calls": sum(t["tool_calls"] for t in turns),
        "latency_ms": sum(t["latency_ms"] or 0 for t in turns),
        "input_tokens": sum(u.get("input_tokens", 0) for u in usage),
        "output_tokens": sum(u.get("output_tokens", 0) for u in usage),
        "cost_usd": None if any(c is None for c in costs) else round(sum(costs), 6),
        "orders_placed": len(run["orders"]),
        "transcript": [{"user": t["user"], "reply": t["reply"], "tools": t["tools"]} for t in turns],
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://localhost:8000")
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--ids", type=int, nargs="*")
    parser.add_argument("--tag", default="latest", help="results file suffix, e.g. 'baseline'")
    args = parser.parse_args()

    intents = json.loads((ROOT / "data" / "intents.json").read_text(encoding="utf-8"))
    if args.ids:
        intents = [i for i in intents if i["id"] in set(args.ids)]
    if args.limit:
        intents = intents[: args.limit]

    results = []
    with httpx.Client(base_url=args.base_url, timeout=60) as http:
        health = http.get("/health").json()
        if not health.get("llm_enabled"):
            sys.exit("Backend reports llm_enabled=false: set OPENAI_API_KEY first.")
        for intent in intents:
            started = time.perf_counter()
            try:
                result = run_intent(http, intent)
            except Exception as exc:  # record infrastructure failures honestly as failures
                result = {"id": intent["id"], "text": intent["text"], "profile": intent["profile"],
                          "expect": intent["expect"], "passed": False, "checks": {}, "violations": [],
                          "reasons": [f"harness error: {type(exc).__name__}: {exc}"], "tool_calls": 0,
                          "latency_ms": round((time.perf_counter() - started) * 1000), "input_tokens": 0,
                          "output_tokens": 0, "cost_usd": None, "orders_placed": 0, "transcript": []}
            results.append(result)
            mark = "PASS" if result["passed"] else "FAIL"
            print(f"[{mark}] #{result['id']:>2} {result['text'][:60]:<60} tools={result['tool_calls']} "
                  f"{result['latency_ms']}ms {'; '.join(result['reasons'])[:120]}", flush=True)

    summary = summarize(results)
    meta = {"run_at": datetime.now(timezone.utc).isoformat(), "base_url": args.base_url,
            "model": health.get("model"), "summary": summary}
    RESULTS.mkdir(exist_ok=True)
    (RESULTS / f"results_{args.tag}.json").write_text(json.dumps({**meta, "results": results}, indent=2,
                                                                ensure_ascii=False), encoding="utf-8")
    with open(RESULTS / f"results_{args.tag}.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["id", "text", "passed", "checks", "violations", "tool_calls", "latency_ms",
                         "input_tokens", "output_tokens", "cost_usd", "orders_placed", "reasons"])
        for r in results:
            writer.writerow([r["id"], r["text"], r["passed"], json.dumps(r["checks"]), len(r["violations"]),
                             r["tool_calls"], r["latency_ms"], r["input_tokens"], r["output_tokens"], r["cost_usd"],
                             r["orders_placed"], " | ".join(r["reasons"])])
    lines = [f"# Eval summary ({args.tag})", "", f"Run at {meta['run_at']} against `{args.base_url}`, model `{meta['model']}`.", "",
             "| Metric | Value |", "|---|---|"]
    lines += [f"| {k} | {v if v is not None else 'unavailable (pricing not configured)'} |" for k, v in summary.items()]
    lines += ["", "## Failures", ""]
    failures = [r for r in results if not r["passed"]]
    lines += [f"- #{r['id']} “{r['text']}”: {'; '.join(r['reasons'])}" for r in failures] or ["None."]
    (RESULTS / f"summary_{args.tag}.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    if args.tag == "latest":
        for ext in ("json", "csv"):
            (RESULTS / f"results.{ext}").write_text((RESULTS / f"results_latest.{ext}").read_text(encoding="utf-8"),
                                                    encoding="utf-8")
        (RESULTS / "summary.md").write_text((RESULTS / "summary_latest.md").read_text(encoding="utf-8"), encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
