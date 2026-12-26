import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Store, UtensilsCrossed } from 'lucide-react'
import { cachedApi } from '../services/api'
import type { SearchRestaurant } from '../types'
import { dishPhoto } from '../lib/food'
import { Photo } from './Photo'

type Suggestion = { kind: 'restaurant' | 'dish'; label: string; sub: string; to: string; photo?: string }

/** Navbar search with suggestions as you type: matching dishes (only ones safe for the user) and restaurants. */
export function SearchBox() {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [items, setItems] = useState<Suggestion[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) { setItems([]); return }
    const t = setTimeout(() => {
      cachedApi<{ restaurants: SearchRestaurant[] }>(`/api/restaurants?q=${encodeURIComponent(term)}&limit=8`).then(r => {
        const words = term.toLowerCase().split(/\s+/)
        const dishes = new Map<string, Suggestion>()
        for (const rest of r.restaurants) for (const d of rest.matching_dishes) {
          const name = d.name.replace(/\s*\([^)]*\)\s*$/, '')
          if (!words.every(w => name.toLowerCase().includes(w)) || dishes.has(name)) continue
          dishes.set(name, { kind: 'dish', label: name, sub: `from ₹${d.price} · ${rest.name}`, to: `/restaurants/${rest.restaurant_id}`, photo: dishPhoto(name) })
        }
        const rests = r.restaurants.filter(x => words.every(w => `${x.name} ${x.cuisine}`.toLowerCase().includes(w)))
          .map(x => ({ kind: 'restaurant' as const, label: x.name, sub: `${x.cuisine} · ★ ${x.rating.toFixed(1)}`, to: `/restaurants/${x.restaurant_id}` }))
        setItems([...[...dishes.values()].slice(0, 5), ...rests.slice(0, 3)]); setActive(-1)
      }).catch(() => setItems([]))
    }, 200)
    return () => clearTimeout(t)
  }, [q])

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close); return () => document.removeEventListener('mousedown', close)
  }, [])

  const go = (to: string) => { setOpen(false); setQ(''); navigate(to) }
  const searchAll = () => q.trim() && go(`/restaurants?q=${encodeURIComponent(q.trim())}`)

  return (
    <div ref={box} className="relative mx-2 hidden max-w-sm flex-1 lg:block">
      <form onSubmit={e => { e.preventDefault(); if (active >= 0 && items[active]) go(items[active].to); else searchAll() }}>
        <label className="relative block">
          <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink/40" />
          <input value={q} onChange={e => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} placeholder="Search for restaurants and dishes" aria-label="Search"
            role="combobox" aria-expanded={open && items.length > 0} aria-controls="search-suggestions" autoComplete="off"
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, items.length - 1)) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, -1)) }
              else if (e.key === 'Escape') setOpen(false)
            }}
            className="w-full rounded-xl border border-transparent bg-black/[0.04] py-2.5 pl-10 pr-3 text-sm outline-none transition focus:border-brand-300 focus:bg-white focus:ring-2 focus:ring-brand-100" />
        </label>
      </form>
      {open && q.trim().length >= 2 && (
        <ul id="search-suggestions" role="listbox" className="card absolute left-0 right-0 top-full z-50 mt-2 max-h-[70vh] animate-slide-up overflow-y-auto py-1.5">
          {items.map((s, i) => (
            <li key={s.kind + s.label} role="option" aria-selected={i === active}>
              <button type="button" onMouseEnter={() => setActive(i)} onClick={() => go(s.to)}
                className={`flex w-full items-center gap-3 px-3 py-2 text-left ${i === active ? 'bg-brand-50' : 'hover:bg-black/[0.03]'}`}>
                {s.kind === 'dish'
                  ? <Photo src={s.photo} alt="" className="h-9 w-9 shrink-0 rounded-lg" fallback={<span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-500"><UtensilsCrossed size={15} /></span>} />
                  : <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-black/5 text-ink/60"><Store size={16} /></span>}
                <span className="min-w-0"><span className="block truncate text-sm font-semibold">{s.label}</span><span className="block truncate text-xs text-ink/50">{s.kind === 'dish' ? 'Dish' : 'Restaurant'} · {s.sub}</span></span>
              </button>
            </li>
          ))}
          {!items.length && <li className="px-3 py-2 text-sm text-ink/50">No matches yet. Press Enter to search.</li>}
          <li><button type="button" onClick={searchAll} className="w-full border-t border-black/5 px-3 py-2 text-left text-sm font-semibold text-brand-600 hover:bg-brand-50">See all results for "{q.trim()}"</button></li>
        </ul>
      )}
    </div>
  )
}
