import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronDown, Search, ShieldCheck, UtensilsCrossed, X } from 'lucide-react'
import { cachedApi } from '../services/api'
import { Photo } from '../components/Photo'

import type { RestaurantInfo, SearchRestaurant } from '../types'
import { RestaurantCard, RestaurantCardSkeleton } from '../components/RestaurantCard'
import { coverPhoto, cuisinesFor, DIET_LABEL, pretty } from '../lib/food'
import { useAuth } from '../context/AuthContext'

type DirEntry = RestaurantInfo & { safe_dish_count: number; dish_count: number; top_dishes: string[] }

type Sort = 'relevance' | 'rating' | 'eta' | 'distance'
const SORTS: { value: Sort; label: string }[] = [
  { value: 'relevance', label: 'Relevance' }, { value: 'rating', label: 'Rating' },
  { value: 'eta', label: 'Delivery time' }, { value: 'distance', label: 'Distance' },
]

export default function RestaurantsPage() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const cuisine = params.get('cuisine') ?? ''
  const sort = (params.get('sort') as Sort) || 'relevance'
  const [q, setQ] = useState(params.get('q') ?? '')
  const [debouncedQ, setDebouncedQ] = useState(q)
  const [rating4, setRating4] = useState(false)
  const [fast, setFast] = useState(false)
  const [cheap, setCheap] = useState(false)
  const [pureVeg, setPureVeg] = useState(false)
  const [results, setResults] = useState<SearchRestaurant[] | null>(null)
  const [applied, setApplied] = useState<{ diet: string; excluded_allergens: string[] } | null>(null)

  const setParam = (k: string, v: string) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }) }

  useEffect(() => { const t = setTimeout(() => setDebouncedQ(q), 300); return () => clearTimeout(t) }, [q])
  // A search started from the top bar while already on this page.
  const urlQ = params.get('q') ?? ''
  useEffect(() => { setQ(urlQ) }, [urlQ])

  const allergyKey = user?.allergens.join(',')
  useEffect(() => {
    const p = new URLSearchParams({ limit: '25' })
    if (debouncedQ.trim()) p.set('q', debouncedQ.trim())
    if (cuisine) p.set('cuisine', cuisine)
    if (rating4) p.set('min_rating', '4')
    if (fast) p.set('max_eta_minutes', '30')
    if (cheap) p.set('max_price', '250')
    if (pureVeg) p.set('diet', 'veg')
    p.set('include_closed', 'true')  // shown with a "Closed now" label, listed last
    let cancelled = false
    setResults(null)
    cachedApi<{ restaurants: SearchRestaurant[]; applied_constraints: { diet: string; excluded_allergens: string[] } }>(`/api/restaurants?${p}`)
      .then(r => { if (!cancelled) { setResults(r.restaurants); setApplied(r.applied_constraints) } })
      .catch(() => { if (!cancelled) setResults([]) })
    return () => { cancelled = true }
  }, [debouncedQ, cuisine, rating4, fast, cheap, pureVeg, user?.city, user?.diet, allergyKey])

  // Every restaurant in the city, so the page can say what it isn't showing and why.
  const [directory, setDirectory] = useState<{ total: number; restaurants: DirEntry[] } | null>(null)
  const [showHidden, setShowHidden] = useState(false)
  useEffect(() => { cachedApi<{ total: number; restaurants: DirEntry[] }>('/api/restaurants/directory').then(setDirectory).catch(() => {}) }, [user?.city, user?.diet, allergyKey])
  const shownIds = useMemo(() => new Set((results ?? []).map(r => r.restaurant_id)), [results])
  const hidden = useMemo(() => (directory?.restaurants ?? []).filter(r => !shownIds.has(r.restaurant_id)), [directory, shownIds])
  const reasonFor = (r: DirEntry) => !r.is_open ? 'Closed now' : r.safe_dish_count === 0 ? 'Nothing fits your diet or allergies' : 'Not in your current search or filters'
  const closedCount = hidden.filter(r => !r.is_open).length
  const unsafeCount = hidden.filter(r => r.is_open && r.safe_dish_count === 0).length
  const filteredCount = hidden.length - closedCount - unsafeCount

  const sorted = useMemo(() => {
    const list = [...(results ?? [])]
    if (sort === 'rating') list.sort((a, b) => b.rating - a.rating)
    if (sort === 'eta') list.sort((a, b) => a.min_eta_minutes - b.min_eta_minutes)
    if (sort === 'distance') list.sort((a, b) => (a.distance_km ?? 0) - (b.distance_km ?? 0))
    return [...list.filter(r => r.is_open), ...list.filter(r => !r.is_open)]
  }, [results, sort])

  const closedShown = sorted.filter(r => !r.is_open).length
  const anyFilter = cuisine || rating4 || fast || cheap || pureVeg || debouncedQ
  const showVegChip = user?.diet === 'nonveg' || user?.diet === 'eggetarian'

  return (
    <div className="mx-auto max-w-6xl px-4 pb-28 pt-6">
      <div className="relative">
        <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink/40" />
        <input value={q} onChange={e => { setQ(e.target.value); setParam('q', e.target.value) }} aria-label="Search"
          placeholder="Search for dishes or restaurants: dosa, paneer, biryani…" className="input rounded-2xl py-3.5 pl-11 pr-10 text-base shadow-sm" />
        {q && <button onClick={() => { setQ(''); setParam('q', '') }} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-ink/40 hover:bg-black/5" aria-label="Clear search"><X size={16} /></button>}
      </div>

      <div className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1">
        <select value={sort} onChange={e => setParam('sort', e.target.value === 'relevance' ? '' : e.target.value)} className="filter-chip cursor-pointer pr-2 outline-none" aria-label="Sort by">
          {SORTS.map(s => <option key={s.value} value={s.value}>Sort: {s.label}</option>)}
        </select>
        <button className={rating4 ? 'filter-chip-on' : 'filter-chip'} onClick={() => setRating4(v => !v)}>Rating 4.0+</button>
        <button className={fast ? 'filter-chip-on' : 'filter-chip'} onClick={() => setFast(v => !v)}>Under 30 min</button>
        <button className={cheap ? 'filter-chip-on' : 'filter-chip'} onClick={() => setCheap(v => !v)}>Dishes under ₹250</button>
        {showVegChip && <button className={pureVeg ? 'filter-chip-on' : 'filter-chip'} onClick={() => setPureVeg(v => !v)}>Veg only</button>}
        {anyFilter && <button className="filter-chip text-brand-600" onClick={() => { setRating4(false); setFast(false); setCheap(false); setPureVeg(false); setQ(''); setParams({}, { replace: true }) }}>Clear all</button>}
      </div>

      <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
        {cuisinesFor(user?.city).map(c => (
          <button key={c.name} onClick={() => setParam('cuisine', cuisine === c.name ? '' : c.name)} className={cuisine === c.name ? 'filter-chip-on' : 'filter-chip'}>
            {c.name}{cuisine === c.name && <X size={12} />}
          </button>
        ))}
      </div>

      <div className="mt-6 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-extrabold tracking-tight">
          {results === null ? 'Finding restaurants…' : directory ? `${sorted.length} of ${directory.total} restaurants${cuisine ? ` for ${cuisine}` : ''} in ${user?.city}${closedShown ? ` · ${closedShown} closed now` : ''}` : `${sorted.length} restaurant${sorted.length === 1 ? '' : 's'} in ${user?.city}`}
        </h1>
        {applied && (applied.diet !== 'nonveg' || applied.excluded_allergens.length > 0) && (
          <p className="flex items-center gap-1.5 text-xs text-green-700"><ShieldCheck size={13} />Only showing dishes safe for you: {DIET_LABEL[applied.diet] ?? applied.diet}{applied.excluded_allergens.length ? `, no ${applied.excluded_allergens.map(pretty).join(', ')}` : ''}</p>
        )}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-7 md:grid-cols-3 lg:grid-cols-4">
        {results === null ? Array.from({ length: 8 }).map((_, i) => <RestaurantCardSkeleton key={i} />) : sorted.map(r => <RestaurantCard key={r.restaurant_id} r={r} />)}
      </div>
      {results !== null && hidden.length > 0 && (
        <section className="mt-10 border-t border-black/5 pt-6">
          <button className="flex w-full items-center justify-between text-left" onClick={() => setShowHidden(s => !s)} aria-expanded={showHidden}>
            <span>
              <span className="block text-lg font-extrabold">Not shown ({hidden.length})</span>
              <span className="text-sm text-ink/50">{[
                closedCount && `${closedCount} closed now`,
                unsafeCount && `${unsafeCount} with nothing that fits your diet or allergies`,
                filteredCount && `${filteredCount} outside your current search or filters`,
              ].filter(Boolean).join(' · ')}</span>
            </span>
            <ChevronDown size={20} className={`shrink-0 transition ${showHidden ? 'rotate-180' : ''}`} />
          </button>
          {showHidden && (
            <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-3 lg:grid-cols-4">
              {hidden.map(r => (
                <Link key={r.restaurant_id} to={`/restaurants/${r.restaurant_id}`} className="group block opacity-70 transition hover:opacity-100">
                  <div className="relative aspect-[16/10] overflow-hidden rounded-2xl bg-black/5">
                    <Photo src={coverPhoto(r.top_dishes.map(name => ({ name })))} alt={r.name} className="h-full w-full grayscale-[60%]" fallback={null} />
                    <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 pb-2 pt-6 text-xs font-bold text-white">{reasonFor(r)}</span>
                  </div>
                  <p className="mt-2 truncate font-bold">{r.name}</p>
                  <p className="truncate text-sm text-ink/50">{r.cuisine} · {r.rating.toFixed(1)}★</p>
                </Link>
              ))}
            </div>
          )}
        </section>
      )}
      {results?.length === 0 && (
        <div className="mt-10 flex flex-col items-center gap-2 text-center">
          <UtensilsCrossed size={40} className="text-ink/20" />
          <p className="font-semibold">Nothing matches that yet.</p>
          <p className="text-sm text-ink/50">Try removing a filter, or ask Genie to find something close.</p>
        </div>
      )}
    </div>
  )
}
