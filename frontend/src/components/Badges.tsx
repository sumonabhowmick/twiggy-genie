import { Flame, Leaf, Star } from 'lucide-react'

export function VegMark({ type }: { type: string }) {
  const color = type === 'veg' ? 'border-green-600 text-green-600' : type === 'egg' ? 'border-amber-500 text-amber-500' : 'border-red-600 text-red-600'
  return (
    <span title={type} className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border-2 ${color}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
    </span>
  )
}

export function Spice({ level }: { level: number }) {
  if (!level) return <span className="chip bg-sky-50 text-sky-700">mild</span>
  return (
    <span className="chip bg-red-50 text-red-600" title={`spice ${level}/5`}>
      {Array.from({ length: level }).map((_, i) => <Flame key={i} size={10} />)}
    </span>
  )
}

export function Rating({ value }: { value: number }) {
  return <span className="chip bg-green-50 text-green-700"><Star size={10} className="fill-current" />{value.toFixed(1)}</span>
}

export function JainChip() {
  return <span className="chip bg-emerald-50 text-emerald-700"><Leaf size={10} />Jain</span>
}
