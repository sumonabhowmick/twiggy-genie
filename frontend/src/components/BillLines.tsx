import { Crown, HandHeart, Tag } from 'lucide-react'

interface Bill {
  subtotal: number; delivery_fee: number; total_amount: number
  delivery_fee_original?: number; discount?: number; coupon_code?: string | null; total_savings?: number
  tip_amount?: number
}

/** Item total, delivery (struck through when waived), coupon discount and total: one look everywhere. */
export function BillLines({ bill, totalLabel = 'To pay', compact, past }: { bill: Bill; totalLabel?: string; compact?: boolean; past?: boolean }) {
  const original = bill.delivery_fee_original ?? bill.delivery_fee
  const waived = original > 0 && bill.delivery_fee === 0
  const discount = bill.discount ?? 0
  const savings = bill.total_savings ?? discount + (original - bill.delivery_fee)
  return (
    <div className={compact ? 'text-sm' : ''}>
      <div className="space-y-1.5 text-ink/70">
        <div className="flex justify-between"><span>Item total</span><span>₹{bill.subtotal}</span></div>
        <div className="flex justify-between">
          <span>Delivery fee</span>
          {waived ? <span><s className="mr-1.5 text-ink/40">₹{original}</s><b className="text-green-700">FREE</b></span> : <span>₹{bill.delivery_fee}</span>}
        </div>
        {(bill.tip_amount ?? 0) > 0 && (
          <div className="flex justify-between"><span className="flex items-center gap-1"><HandHeart size={13} />Delivery partner tip</span><span>₹{bill.tip_amount}</span></div>
        )}
        {discount > 0 && (
          <div className="flex justify-between text-green-700">
            <span className="flex items-center gap-1"><Tag size={13} />Coupon{bill.coupon_code ? ` (${bill.coupon_code})` : ''}</span><span>−₹{discount}</span>
          </div>
        )}
      </div>
      <div className={`mt-3 flex justify-between border-t border-black/5 pt-3 font-extrabold ${compact ? 'text-base' : 'text-lg'}`}><span>{totalLabel}</span><span>₹{bill.total_amount}</span></div>
      {savings > 0 && (
        <p className="mt-3 flex items-center justify-center gap-1.5 rounded-lg bg-green-50 px-3 py-2 text-sm font-semibold text-green-700">
          <Crown size={14} />{past ? 'You saved' : "You're saving"} ₹{savings} on this order
        </p>
      )}
    </div>
  )
}
