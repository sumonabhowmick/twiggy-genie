import { Bike, Check, ChefHat, CircleX, Home, ReceiptText, ThumbsUp } from 'lucide-react'
import type { Order } from '../types'

const STAGES = [
  { key: 'PLACED', label: 'Placed', icon: ReceiptText },
  { key: 'ACCEPTED', label: 'Accepted', icon: ThumbsUp },
  { key: 'PREPARING', label: 'Preparing', icon: ChefHat },
  { key: 'OUT_FOR_DELIVERY', label: 'On the way', icon: Bike },
  { key: 'DELIVERED', label: 'Delivered', icon: Home },
]

export function OrderTimeline({ order, compact }: { order: Order; compact?: boolean }) {
  if (order.status === 'CANCELLED') {
    return <p className="flex items-center gap-2 text-sm font-semibold text-red-600"><CircleX size={16} />Cancelled</p>
  }
  const current = STAGES.findIndex(s => s.key === order.status)
  return (
    <ol className={`flex items-center ${compact ? 'gap-1' : 'gap-2'}`}>
      {STAGES.map((stage, i) => {
        const Icon = i < current ? Check : stage.icon
        const reached = i <= current
        return (
          <li key={stage.key} className="flex flex-1 flex-col items-center gap-1">
            <div className="flex w-full items-center">
              <span className={`h-0.5 flex-1 ${i === 0 ? 'opacity-0' : reached ? 'bg-brand-500' : 'bg-black/10'}`} />
              <span className={`flex h-8 w-8 items-center justify-center rounded-full ${reached ? 'bg-brand-500 text-white' : 'bg-black/5 text-ink/40'} ${i === current ? 'ring-4 ring-brand-100' : ''}`}>
                <Icon size={15} />
              </span>
              <span className={`h-0.5 flex-1 ${i === STAGES.length - 1 ? 'opacity-0' : i < current ? 'bg-brand-500' : 'bg-black/10'}`} />
            </div>
            {!compact && <span className={`text-[11px] ${reached ? 'font-semibold' : 'text-ink/40'}`}>{stage.label}</span>}
          </li>
        )
      })}
    </ol>
  )
}
