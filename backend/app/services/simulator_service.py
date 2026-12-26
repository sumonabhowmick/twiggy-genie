"""Order lifecycle simulator.

There's no background worker. The current stage is *derived* from
`placed_at` and the order's ETA every time an order is read, and missing
timeline events are written idempotently. This survives restarts, never
goes backwards, and needs no Redis or cron.

Stage reached when this fraction of the ETA has elapsed (simulated time):
    PLACED 0% -> ACCEPTED 10% -> PREPARING 20% -> OUT_FOR_DELIVERY 60% -> DELIVERED 100%
Simulated time = real time x ORDER_SIMULATION_SPEED (e.g. 20 => a 30-min ETA takes 90 s).
"""
from datetime import datetime, timedelta

from app.config import get_settings
from app.models import CANCELLED, ORDER_STAGES, Order, OrderEvent
from app.models.common import utcnow

STAGE_FRACTIONS = {"PLACED": 0.0, "ACCEPTED": 0.10, "PREPARING": 0.20, "OUT_FOR_DELIVERY": 0.60, "DELIVERED": 1.0}
CANCELLABLE = ("PLACED", "ACCEPTED", "PREPARING")  # business rule: no cancel after dispatch


def _real_seconds_for(order: Order, stage: str) -> float:
    speed = max(get_settings().order_simulation_speed, 0.001)
    return order.estimated_delivery_minutes * 60 * STAGE_FRACTIONS[stage] / speed


def start_time(order: Order) -> datetime:
    """When the kitchen starts. Scheduled orders wait in PLACED so they arrive at the chosen time."""
    scheduled = getattr(order, "scheduled_for", None)
    if not scheduled:
        return order.placed_at
    return max(order.placed_at, scheduled - timedelta(seconds=_real_seconds_for(order, "DELIVERED")))


def stage_time(order: Order, stage: str) -> datetime:
    if stage == "PLACED":
        return order.placed_at
    return start_time(order) + timedelta(seconds=_real_seconds_for(order, stage))


def refresh_status(order: Order, now: datetime | None = None) -> bool:
    """Advance the order to the stage it should be in by now. Returns True if it changed.
    The caller commits."""
    if order.status in (CANCELLED, "DELIVERED"):
        return False
    now = now or utcnow()
    current_index = ORDER_STAGES.index(order.status)
    target_index = current_index
    for index, stage in enumerate(ORDER_STAGES):
        if index > current_index and now >= stage_time(order, stage):
            target_index = index
    if target_index == current_index:
        return False
    recorded = {event.status for event in order.events}
    for stage in ORDER_STAGES[current_index + 1: target_index + 1]:
        if stage not in recorded:
            order.events.append(OrderEvent(status=stage, at=stage_time(order, stage)))
    order.status = ORDER_STAGES[target_index]
    if order.status == "DELIVERED":
        order.delivered_at = stage_time(order, "DELIVERED")
    return True


def remaining_minutes(order: Order, now: datetime | None = None) -> int:
    if order.status in (CANCELLED, "DELIVERED"):
        return 0
    now = now or utcnow()
    start = start_time(order)
    if now < start:  # scheduled and not started yet: real minutes until the chosen delivery time
        return max(0, round((order.scheduled_for - now).total_seconds() / 60))
    speed = max(get_settings().order_simulation_speed, 0.001)
    simulated_elapsed = (now - start).total_seconds() * speed / 60
    return max(0, round(order.estimated_delivery_minutes - simulated_elapsed))
