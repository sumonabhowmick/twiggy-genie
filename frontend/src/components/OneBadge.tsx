import { Crown } from 'lucide-react'

export function OneBadge({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-md bg-gradient-to-r from-amber-400 to-orange-500 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-white ${className}`}>
      <Crown size={10} strokeWidth={3} />One
    </span>
  )
}
