import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, BookOpen, ChevronDown, Clock, Flame, MapPin, Search, ShieldCheck, ShoppingBag, Sparkles, Star, Wallet, X } from 'lucide-react'
import { useCart } from '../context/CartContext'
import { api, ApiError, cachedApi } from '../services/api'
import type { Dish, RestaurantInfo } from '../types'
import { DishCard } from '../components/DishCard'
import { blockedForYou, coverPhoto, cuisineStyle, initials, priceForTwo } from '../lib/food'
import { Photo } from '../components/Photo'
import { OffersStrip } from '../components/OffersStrip'
import { HeartButton } from '../components/HeartButton'

interface Menu { restaurant: RestaurantInfo; dishes: Dish[]; accepting_orders: boolean; unavailable_reason?: string | null }

export default function RestaurantPage() {
  const { restaurantId } = useParams()
  const navigate = useNavigate()
  const [menu, setMenu] = useState<Menu | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [vegOnly, setVegOnly] = useState(false)
  const [mildOnly, setMildOnly] = useState(false)
  const [showBlocked, setShowBlocked] = useState(false)
  const { carts } = useCart()

  useEffect(() => {
    cachedApi<Menu>(`/api/restaurants/${restaurantId}/menu?include_ineligible=true`).then(setMenu)
      .catch(e => setError(e instanceof ApiError ? e.message : 'Could not load this restaurant'))
  }, [restaurantId])

  const [reviews, setReviews] = useState<{ count: number; average: number | null; recent: { name: string; food_rating: number; review: string }[] } | null>(null)
  useEffect(() => { api<NonNullable<typeof reviews>>(`/api/restaurants/${restaurantId}/reviews`).then(setReviews).catch(() => {}) }, [restaurantId])

  // Labels derived from the dataset's dish ratings (values themselves are never changed).
  const mustTryId = useMemo(() => [...(menu?.dishes ?? [])].filter(d => !blockedForYou(d)).sort((a, b) => b.rating - a.rating)[0]?.dish_id, [menu])
  const tagFor = (d: Dish) => d.dish_id === mustTryId ? 'Must try' as const : d.rating >= 4.6 ? 'Bestseller' as const : undefined

  const { recommended, rest, blocked } = useMemo(() => {
    const dishes = (menu?.dishes ?? []).filter(d =>
      (!q || d.name.toLowerCase().includes(q.toLowerCase())) && (!vegOnly || d.veg_type === 'veg') && (!mildOnly || d.spice_level <= 1))
    const ok = dishes.filter(d => !blockedForYou(d))
    const rec = [...ok].sort((a, b) => b.rating - a.rating).filter(d => d.rating >= 4.4).slice(0, 5)
    return { recommended: rec, rest: ok.filter(d => !rec.includes(d)), blocked: dishes.filter(d => blockedForYou(d)) }
  }, [menu, q, vegOnly, mildOnly])

  // Full menu grouped by dish ("Masala Dosa" holds Regular, Large, Combo…), like menu categories in food apps.
  const families = useMemo(() => {
    const groups = new Map<string, Dish[]>()
    for (const d of rest) { const fam = d.name.replace(/\s*\([^)]*\)\s*$/, ''); groups.set(fam, [...(groups.get(fam) ?? []), d]) }
    return [...groups.entries()]
  }, [rest])
  const [menuOpen, setMenuOpen] = useState(false)
  const jump = (id: string) => { setMenuOpen(false); if (id === 'sec-hidden') setShowBlocked(true); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  if (error) return <div className="p-10 text-center"><p className="text-red-600">{error}</p><Link to="/restaurants" className="mt-2 inline-block font-semibold text-brand-600">Back to restaurants</Link></div>
  if (!menu) return <div className="mx-auto max-w-3xl space-y-4 px-4 py-8"><div className="skeleton h-40" /><div className="skeleton h-24" /><div className="skeleton h-24" /></div>

  const r = menu.restaurant
  const style = cuisineStyle(r.cuisine)
  const minEta = Math.min(...menu.dishes.map(d => d.eta_minutes))
  const open = menu.accepting_orders && r.is_open
  const otherCity = r.is_open && !menu.accepting_orders   // open, but in a city the user isn't in

  const here = carts.find(c => c.restaurant?.restaurant_id === r.restaurant_id && c.items.length) ?? null
  const stats = [
    { icon: Star, value: r.rating.toFixed(1), label: 'Rating' },
    { icon: Clock, value: otherCity ? 'Not here' : `${minEta}+ min`, label: 'Delivery' },
    ...(otherCity ? [{ icon: MapPin, value: r.city, label: 'Delivers in' }] : r.distance_km !== undefined ? [{ icon: MapPin, value: `${r.distance_km} km`, label: 'Distance' }] : []),
    { icon: Wallet, value: `₹${priceForTwo(r.price_band)}`, label: 'For two' },
  ]

  return (
    <div className="pb-32">
      <div className={`relative h-64 overflow-hidden bg-gradient-to-br sm:h-80 ${style.tint}`}>
        <Photo src={coverPhoto(menu.dishes.filter(d => !blockedForYou(d)))} alt={r.name} className="absolute inset-0 h-full w-full scale-105"
          fallback={<span className="absolute inset-0 grid place-items-center text-7xl font-black text-white/90">{initials(r.name)}</span>} />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/10" />
        <div className="relative mx-auto flex h-full max-w-6xl flex-col justify-between px-4 pb-14 pt-4">
          <div className="flex items-center justify-between">
            <button onClick={() => navigate(-1)} className="inline-flex items-center gap-1 rounded-full bg-white/90 px-3 py-1.5 text-sm font-semibold text-ink shadow backdrop-blur hover:bg-white"><ArrowLeft size={16} />Back</button>
            <HeartButton restaurantId={r.restaurant_id} label={r.name} className="h-10 w-10 bg-white/90 text-ink/70 shadow hover:bg-white" />
          </div>
          <div className="text-white">
            <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-bold uppercase tracking-wide backdrop-blur">{r.cuisine}</span>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight drop-shadow sm:text-5xl">{r.name}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 text-sm text-white/85">
              <span className={`flex items-center gap-1.5 font-semibold ${open ? 'text-green-300' : 'text-red-300'}`}><span className={`h-2 w-2 rounded-full ${open ? 'bg-green-400' : 'bg-red-400'}`} />{open ? 'Open now' : otherCity ? `Delivers only in ${r.city}` : 'Closed now'}</span>
              <span>Hours {r.open_hours}</span>
            </p>
          </div>
        </div>
      </div>

      <div className="relative mx-auto -mt-9 max-w-6xl px-4">
        <div className="card grid grid-cols-2 divide-black/5 sm:grid-cols-4 sm:divide-x">
          {stats.map(({ icon: Icon, value, label }) => (
            <div key={label} className="flex items-center gap-3 px-5 py-4">
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${label === 'Rating' ? 'bg-green-600 text-white' : 'bg-brand-50 text-brand-600'}`}><Icon size={18} className={label === 'Rating' ? 'fill-white' : ''} /></span>
              <span><b className="block text-lg leading-tight">{value}</b><span className="text-xs text-ink/50">{label}</span></span>
            </div>
          ))}
        </div>
        {!open && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{menu.unavailable_reason ?? 'This restaurant is closed right now.'} You can still look at the menu.</p>}
        <div className="mt-4"><OffersStrip compact /></div>
      </div>

      <div className="mx-auto mt-2 grid max-w-6xl gap-6 px-4 lg:grid-cols-[1fr_320px]">
       <div className="min-w-0">
        <div className="sticky top-[113px] z-10 -mx-4 bg-cream/95 px-4 py-3 backdrop-blur sm:top-16">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/40" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder={`Search in ${r.name}`} aria-label="Search in menu" className="input pl-9" />
            </div>
            <div className="flex gap-2">
              <button className={vegOnly ? 'filter-chip-on' : 'filter-chip'} onClick={() => setVegOnly(v => !v)}><span className="h-2.5 w-2.5 rounded-full bg-green-600" />Veg only</button>
              <button className={mildOnly ? 'filter-chip-on' : 'filter-chip'} onClick={() => setMildOnly(v => !v)}>Mild</button>
            </div>
          </div>
        </div>

        <Link to={`/chat?q=${encodeURIComponent(`Suggest something good from ${r.name}`)}`} className="mt-2 flex items-center gap-2 rounded-xl bg-brand-50 px-4 py-3 text-sm font-medium text-brand-700 hover:bg-brand-100 lg:hidden">
          <Sparkles size={16} />Not sure what to get? Ask Genie to pick from {r.name}
        </Link>
        {recommended.length > 0 && (
          <section id="sec-recommended" className="card mt-3 scroll-mt-60 sm:scroll-mt-40 px-5 py-4">
            <h2 className="flex items-center gap-2 text-lg font-extrabold"><Flame size={18} className="text-brand-500" />Recommended <span className="text-sm font-medium text-ink/40">{recommended.length}</span></h2>
            {recommended.map(d => <DishCard key={d.dish_id} dish={d} restaurantOpen={open} tag={tagFor(d)} cuisine={r.cuisine} />)}
          </section>
        )}
        {families.map(([fam, list]) => (
          <section key={fam} id={`sec-${slug(fam)}`} className="card mt-4 scroll-mt-60 sm:scroll-mt-40 px-5 py-4">
            <h2 className="text-lg font-extrabold">{fam} <span className="text-sm font-medium text-ink/40">{list.length}</span></h2>
            {list.map(d => <DishCard key={d.dish_id} dish={d} restaurantOpen={open} tag={tagFor(d)} cuisine={r.cuisine} />)}
          </section>
        ))}
        {!recommended.length && !rest.length && <p className="mt-8 text-center text-sm text-ink/50">No dishes match. Try clearing the filters.</p>}

        {reviews && reviews.count > 0 && (
          <section className="mt-6">
            <h2 className="flex items-center gap-2 text-lg font-extrabold">Twiggy customer reviews
              <span className="flex items-center gap-1 rounded-md bg-green-600 px-1.5 py-0.5 text-sm text-white"><Star size={12} className="fill-white" />{reviews.average}</span>
              <span className="text-sm font-normal text-ink/50">({reviews.count})</span>
            </h2>
            <div className="no-scrollbar -mx-4 mt-3 flex gap-3 overflow-x-auto px-4 pb-1">
              {reviews.recent.map((v, i) => (
                <div key={i} className="card w-64 shrink-0 p-4 text-sm">
                  <p className="flex items-center justify-between font-semibold">{v.name}<span className="flex items-center gap-0.5 text-green-700">{v.food_rating}<Star size={12} className="fill-current" /></span></p>
                  <p className="mt-1 line-clamp-3 text-ink/70">{v.review}</p>
                </div>
              ))}
            </div>
          </section>
        )}
      <p className="mt-6 text-center text-xs text-ink/40">Dish descriptions are a general guide. Combo sides are allergen-free basics chosen by Twiggy at the listed price. Allergens, diet and spice level are as listed by the restaurant.</p>

      {blocked.length > 0 && (
        <section id="sec-hidden" className="mt-4 scroll-mt-60 sm:scroll-mt-40 border-t-8 border-black/[0.03] pt-4">
          <button className="flex w-full items-center justify-between text-left" onClick={() => setShowBlocked(s => !s)}>
            <span>
              <span className="flex items-center gap-1.5 font-extrabold"><ShieldCheck size={16} className="text-green-700" />Hidden for your diet or allergies ({blocked.length})</span>
              <span className="text-xs text-ink/50">These can't be added to your cart. Change your preferences in Profile.</span>
            </span>
            <ChevronDown size={18} className={`transition ${showBlocked ? 'rotate-180' : ''}`} />
          </button>
          {showBlocked && blocked.map(d => <DishCard key={d.dish_id} dish={d} restaurantOpen={open} cuisine={r.cuisine} />)}
        </section>
      )}
       </div>

       <aside className="hidden space-y-4 lg:block">
        <div className="sticky top-20 space-y-4">
          <div className="card overflow-hidden">
            <div className="flex items-center gap-2 border-b border-black/5 px-5 py-3.5 font-extrabold"><ShoppingBag size={17} className="text-brand-500" />Your order</div>
            {here ? (
              <div className="px-5 py-4">
                <ul className="space-y-2.5 text-sm">
                  {here.items.map(i => (
                    <li key={i.dish_id} className="flex justify-between gap-3">
                      <span className="flex min-w-0 items-start gap-2"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i.veg_type === 'veg' ? 'bg-green-600' : 'bg-red-600'}`} /><span className="min-w-0"><span className="line-clamp-1">{i.name}</span><span className="text-xs text-ink/45">Qty {i.quantity}</span></span></span>
                      <span className="shrink-0 font-semibold">₹{i.line_total}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 flex justify-between border-t border-dashed border-black/10 pt-3 font-extrabold"><span>Subtotal</span><span>₹{here.subtotal}</span></p>
                <Link to={`/cart/${r.restaurant_id}`} className="btn-primary mt-3 w-full py-3">View cart · {here.item_count} item{here.item_count === 1 ? '' : 's'}</Link>
              </div>
            ) : (
              <div className="px-5 py-8 text-center">
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand-50 text-brand-500"><ShoppingBag size={24} /></span>
                <p className="mt-3 font-semibold">Your cart is empty</p>
                <p className="mt-1 text-sm text-ink/50">Tap ADD on any dish to start your order.</p>
              </div>
            )}
          </div>
          <Link to={`/chat?q=${encodeURIComponent(`Suggest something good from ${r.name}`)}`} className="card group flex items-start gap-3 bg-gradient-to-br from-brand-500 to-brand-600 p-5 text-white transition hover:-translate-y-0.5 hover:shadow-xl">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/20"><Sparkles size={18} /></span>
            <span><b className="block">Not sure what to get?</b><span className="text-sm text-white/80">Ask Genie to pick from {r.name}</span></span>
          </Link>
        </div>
       </aside>
      </div>

      {(families.length + (recommended.length ? 1 : 0)) > 1 && (
        <>
          <button onClick={() => setMenuOpen(o => !o)} aria-expanded={menuOpen}
            className="fixed bottom-24 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-5 py-3 text-sm font-bold text-white shadow-xl transition hover:scale-105 lg:left-auto lg:right-[calc(50%-36rem)] lg:translate-x-0">
            {menuOpen ? <X size={16} /> : <BookOpen size={16} />}Menu
          </button>
          {menuOpen && (
            <div className="fixed inset-0 z-30 bg-black/30" onClick={() => setMenuOpen(false)}>
              <nav aria-label="Menu sections" onClick={e => e.stopPropagation()}
                className="fixed bottom-40 left-1/2 max-h-[60vh] w-72 -translate-x-1/2 animate-slide-up overflow-y-auto rounded-2xl bg-ink p-3 text-white shadow-2xl lg:left-auto lg:right-[calc(50%-36rem)] lg:translate-x-0">
                {recommended.length > 0 && <MenuLink label="Recommended" count={recommended.length} onClick={() => jump('sec-recommended')} />}
                {families.map(([fam, list]) => <MenuLink key={fam} label={fam} count={list.length} onClick={() => jump(`sec-${slug(fam)}`)} />)}
                {blocked.length > 0 && <MenuLink label="Hidden for your diet" count={blocked.length} muted onClick={() => jump('sec-hidden')} />}
              </nav>
            </div>
          )}
        </>
      )}
    </div>
  )
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-')

function MenuLink({ label, count, muted, onClick }: { label: string; count: number; muted?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm hover:bg-white/10 ${muted ? 'text-white/50' : 'font-semibold'}`}>
      <span className="truncate pr-3">{label}</span><span className="text-white/60">{count}</span>
    </button>
  )
}
