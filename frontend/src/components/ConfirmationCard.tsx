import { formatAddress } from '../lib/food'
import { AlertTriangle, Clock, MapPin, Pencil, X } from 'lucide-react'
import type { Preview } from '../types'
import { BillLines } from './BillLines'

interface Props {
  preview: Preview; secondStep?: boolean; active: boolean
  onConfirm: () => void; onReject: () => void; onEdit: () => void
}

export function ConfirmationCard({ preview, secondStep, active, onConfirm, onReject, onEdit }: Props) {
  const flagged = preview.requires_high_value_confirmation || preview.exceeds_default_budget
  return (
    <div className="card mt-2 overflow-hidden border-brand-200">
      <div className="bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-700">
        {secondStep ? 'Second confirmation needed' : 'Order preview'} · {preview.restaurant?.name}
      </div>
      <div className="space-y-2 p-4 text-sm">
        <ul className="space-y-1">
          {preview.items.map(i => (
            <li key={i.dish_id} className="flex justify-between"><span>{i.quantity} × {i.name}</span><span>₹{i.line_total}</span></li>
          ))}
        </ul>
        <div className="border-t border-dashed border-black/10 pt-2"><BillLines bill={preview} totalLabel="Total" compact /></div>
        <p className="flex items-center gap-1.5 text-xs text-ink/60"><MapPin size={12} />{formatAddress(preview.delivery_address, preview.restaurant?.city, preview.delivery_pincode)}</p>
        {preview.cooking_note && <p className="text-xs text-ink/60">Note for the restaurant: {preview.cooking_note}</p>}
        <p className="flex items-center gap-1.5 text-xs text-ink/60"><Clock size={12} />~{preview.eta_minutes} min</p>
        {flagged && preview.budget_warnings.map(w => (
          <p key={w} className="flex items-start gap-1.5 rounded-lg bg-amber-50 p-2 text-xs text-amber-800"><AlertTriangle size={14} className="shrink-0" />{w}</p>
        ))}
      </div>
      {active ? (
        <div className="flex flex-wrap gap-2 border-t border-black/5 p-3">
          <button className="btn-primary flex-1" onClick={onConfirm}>{secondStep ? `Yes, place ₹${preview.total_amount} order` : 'Confirm order'}</button>
          <button className="btn-outline" onClick={onEdit}><Pencil size={14} />Edit</button>
          <button className="btn-ghost" onClick={onReject}><X size={14} />Not now</button>
        </div>
      ) : (
        <p className="border-t border-black/5 px-4 py-2 text-xs text-ink/40">This preview is no longer active.</p>
      )}
    </div>
  )
}
