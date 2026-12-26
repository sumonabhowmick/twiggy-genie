import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Cloud, CloudRain, Sun, Bike, ChevronRight, MapPin, Mic, Repeat, Salad, Sparkles, UtensilsCrossed } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { api, cachedApi } from '../services/api'
import type { Order, SearchRestaurant } from '../types'
import { RestaurantCard, RestaurantCardSkeleton } from '../components/RestaurantCard'
import { Photo } from '../components/Photo'
import { OffersStrip } from '../components/OffersStrip'
import { AddButton } from '../components/AddButton'
import { useFavourites } from '../context/FavouritesContext'
import { coverPhoto, cuisinePhoto, cuisinesFor, dishPhoto, DIET_LABEL, mealOfDay, onboarding, pretty } from '../lib/food'
import { useSpeech } from '../hooks/useSpeech'
import { useReorder } from './OrdersPage'

interface Suggestions {
  meal: string; mood: string; title: string; headline: string; prompts: string[]
  weather: { temp_c: number; condition: string; rainy: boolean } | null
  picks: { dish_id: string; name: string; price: number; restaurant_id: string; restaurant_name: string; eta_minutes: number }[]
}
interface Prefs { has_history: boolean; delivered_orders: number; favourite_cuisine?: string; usual_dishes?: { name: string; restaurant_name: string; price: number }[] }

const ACTIVE = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY']
const STATUS_TEXT: Record<string, string> = { PLACED: 'Order placed', ACCEPTED: 'Restaurant accepted your order', PREPARING: 'Your food is being prepared', OUT_FOR_DELIVERY: 'Your order is on the way' }

function Row({ title, subtitle, to, children }: { title: string; subtitle?: string; to?: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <div className="mb-4 flex items-end justify-between">
        <div><h2 className="text-[22px] font-extrabold tracking-tight">{title}</h2>{subtitle && <p className="text-sm text-ink/50">{subtitle}</p>}</div>
        {to && <Link to={to} className="flex items-center gap-0.5 text-sm font-semibold text-brand-600">See all<ChevronRight size={16} /></Link>}
      </div>
      {children}
    </section>
  )
}

export default function HomePage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [restaurants, setRestaurants] = useState<SearchRestaurant[] | null>(null)
  const [orders, setOrders] = useState<Order[]>([])
  const [prefs, setPrefs] = useState<Prefs | null>(null)
  const [prompt, setPrompt] = useState('')
  const speech = useSpeech(t => setPrompt(t))
  const meal = mealOfDay()
  const [sugg, setSugg] = useState<Suggestions | null>(null)

  const allergyKey = user?.allergens.join(',')
  useEffect(() => { api<Suggestions>('/api/suggestions').then(setSugg).catch(() => {}) }, [user?.city, user?.diet, allergyKey])
  useEffect(() => {
    setRestaurants(null)
    cachedApi<{ restaurants: SearchRestaurant[] }>('/api/restaurants?limit=25').then(r => setRestaurants(r.restaurants)).catch(() => setRestaurants([]))
  }, [user?.city, user?.diet, allergyKey])
  useEffect(() => {
    api<{ orders: Order[] }>('/api/orders').then(r => setOrders(r.orders)).catch(() => {})
    api<Prefs>('/api/profile/preferences').then(setPrefs).catch(() => {})
  }, [])

  const { restaurantIds } = useFavourites()
  const favRestaurants = useMemo(() => (restaurants ?? []).filter(r => restaurantIds.has(r.restaurant_id)), [restaurants, restaurantIds])
  const topRated = useMemo(() => [...(restaurants ?? [])].sort((a, b) => b.rating - a.rating).slice(0, 4), [restaurants])
  const fastest = useMemo(() => [...(restaurants ?? [])].sort((a, b) => a.min_eta_minutes - b.min_eta_minutes).slice(0, 4), [restaurants])
  const active = orders.find(o => ACTIVE.includes(o.status))
  const reorder = useReorder()
  const orderAgain = useMemo(() => {
    const seen = new Set<string>()
    return orders.filter(o => o.status === 'DELIVERED' && o.restaurant.city === user?.city && !seen.has(o.restaurant.restaurant_id) && seen.add(o.restaurant.restaurant_id)).slice(0, 3)
  }, [orders, user?.city])
  const needsAddress = !user!.address
  const needsPrefs = !onboarding.done(user!.id) && user!.diet === 'nonveg' && user!.allergens.length === 0

  function ask(e?: FormEvent, text = prompt) {
    e?.preventDefault()
    if (text.trim()) navigate(`/chat?q=${encodeURIComponent(text.trim())}`)
  }

  const quick = sugg?.prompts?.length ? [...sugg.prompts, ...(prefs?.has_history ? ['Order my usual'] : [])] : [
    `Something spicy for ${meal.meal} under ₹300`,
    'Quick bite in under 30 minutes',
    'Best-rated biryani near me',
    prefs?.has_history ? 'Order my usual' : 'Healthy meal under ₹400',
  ]

  return (
    <div className="mx-auto max-w-6xl px-4 pb-28 pt-6">
      {/* Genie hero */}
      <section className="relative grid overflow-hidden rounded-[28px] bg-gradient-to-br from-brand-500 via-brand-600 to-[#a8380f] text-white shadow-xl shadow-brand-500/20 lg:grid-cols-[1.25fr_1fr]">
        <span className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-white/10" />
        <div className="relative p-6 sm:p-10">
        <p className="relative flex flex-wrap items-center gap-2 text-sm font-semibold text-white/80">{meal.greeting}, {user!.name.split(' ')[0]}
          {sugg?.weather && <span className="flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-xs">{sugg.weather.rainy ? <CloudRain size={13} /> : sugg.weather.temp_c >= 30 ? <Sun size={13} /> : <Cloud size={13} />}{sugg.weather.temp_c}°C · {sugg.weather.condition} in {user!.city}</span>}
        </p>
        <h1 className="relative mt-1 max-w-xl text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">What are you craving for {meal.meal}?</h1>
        {sugg?.headline && <p className="relative mt-1 text-sm text-white/85">{sugg.headline}</p>}
        <form onSubmit={ask} className="relative mt-5 flex max-w-2xl items-center gap-2 rounded-2xl bg-white p-1.5 shadow-lg">
          <Sparkles size={18} className="ml-2 shrink-0 text-brand-500" />
          <input value={prompt} onChange={e => setPrompt(e.target.value)} aria-label="Ask Genie"
            placeholder={speech.listening ? 'Listening…' : 'Tell Genie… “paneer under ₹250, no peanuts”'}
            className="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink outline-none placeholder:text-ink/40" />
          {speech.supported && (
            <button type="button" onClick={() => speech.listening ? speech.stop() : speech.start()} aria-label="Speak"
              className={`rounded-xl p-2 ${speech.listening ? 'bg-brand-50 text-brand-600' : 'text-ink/40 hover:text-ink/70'}`}><Mic size={18} /></button>
          )}
          <button className="btn-primary px-3 sm:px-4" disabled={!prompt.trim()} aria-label="Ask Genie"><span className="hidden sm:inline">Ask</span><ArrowRight size={16} /></button>
        </form>
        <div className="relative mt-3 flex flex-wrap gap-2">
          {quick.map(q => <button key={q} onClick={() => ask(undefined, q)} className="shrink-0 rounded-full bg-white/15 px-3 py-1.5 text-xs font-medium backdrop-blur hover:bg-white/25">{q}</button>)}
        </div>
        </div>
        <div className="relative hidden lg:block">
          {(sugg?.picks.length ? sugg.picks.slice(0, 3).map(p => p.name) : ['Paneer Butter Masala', 'Masala Dosa', 'Hyderabadi Chicken Biryani']).map((d, i) => (
            <img key={d} src={dishPhoto(d)} alt="" className={`absolute rounded-3xl object-cover shadow-2xl ring-4 ring-white/20 ${[
              'right-8 top-8 h-44 w-44 rotate-3', 'right-48 top-24 h-40 w-40 -rotate-6', 'bottom-6 right-16 h-36 w-36 rotate-6'][i]}`} />
          ))}
        </div>
      </section>

      {/* Live order */}
      {active && (
        <Link to={`/orders/${active.order_id}`} className="card mt-5 flex animate-slide-up items-center gap-4 border-green-200 bg-green-50/50 p-4 hover:border-green-300">
          <span className="relative flex h-11 w-11 items-center justify-center rounded-full bg-green-600 text-white">
            <Bike size={20} /><span className="absolute inset-0 animate-ping rounded-full bg-green-500 opacity-30" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-bold">{STATUS_TEXT[active.status] ?? pretty(active.status)}</p>
            <p className="truncate text-sm text-ink/60">{active.restaurant.name} · arriving in ~{active.remaining_minutes} min</p>
          </div>
          <span className="text-sm font-semibold text-green-700">Track</span><ChevronRight size={16} className="text-green-700" />
        </Link>
      )}

      {/* Gentle nudges, never blocking */}
      {(needsAddress || needsPrefs) && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {needsAddress && (
            <Link to="/profile" className="card flex items-center gap-3 p-4 hover:border-brand-200">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 text-brand-600"><MapPin size={18} /></span>
              <span className="flex-1"><span className="block font-semibold">Add a delivery address</span><span className="text-sm text-ink/50">Needed before you can place an order</span></span>
              <ChevronRight size={16} className="text-ink/40" />
            </Link>
          )}
          {needsPrefs && (
            <Link to="/welcome" className="card flex items-center gap-3 p-4 hover:border-brand-200">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><Salad size={18} /></span>
              <span className="flex-1"><span className="block font-semibold">Set food preferences</span><span className="text-sm text-ink/50">Veg, Jain, allergies: takes 20 seconds</span></span>
              <ChevronRight size={16} className="text-ink/40" />
            </Link>
          )}
        </div>
      )}

      {/* Time-of-day & weather picks */}
      {sugg && sugg.picks.length > 0 && (
        <Row title={sugg.title} subtitle={sugg.weather ? `Picked for ${sugg.meal} and ${sugg.weather.temp_c}°C ${sugg.weather.condition}` : `Picked for ${sugg.meal}`}>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {sugg.picks.map(p => (
              <div key={p.dish_id} className="card overflow-hidden transition duration-300 hover:-translate-y-1 hover:shadow-xl">
                <Link to={`/restaurants/${p.restaurant_id}`}>
                  <Photo src={dishPhoto(p.name)} alt={p.name} className="aspect-[4/3] w-full" fallback={<div className="aspect-[4/3] w-full bg-brand-50" />} />
                </Link>
                <div className="p-3">
                  <p className="truncate font-bold">{p.name}</p>
                  <p className="truncate text-xs text-ink/50">{p.restaurant_name} · {p.eta_minutes} min</p>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="font-semibold">₹{p.price}</span>
                    <AddButton dish={{ dish_id: p.dish_id, name: p.name }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Row>
      )}

      {/* Cuisines */}
      <Row title={`${user!.name.split(' ')[0]}, what's on your mind?`}>
        <div className="no-scrollbar -mx-4 flex gap-6 overflow-x-auto px-4 pb-2 sm:gap-8">
          {cuisinesFor(user?.city).map(c => (
            <Link key={c.name} to={`/restaurants?cuisine=${encodeURIComponent(c.name)}`} className="group flex w-24 shrink-0 flex-col items-center gap-2 sm:w-28">
              <span className={`block h-24 w-24 overflow-hidden rounded-full bg-gradient-to-br shadow-md ring-4 ring-white transition duration-300 group-hover:-translate-y-1 group-hover:shadow-lg sm:h-28 sm:w-28 ${c.tint}`}>
                <Photo src={cuisinePhoto(c.name)} alt={c.name} className="h-full w-full transition duration-500 group-hover:scale-110" fallback={null} />
              </span>
              <span className="text-center text-sm font-bold text-ink/75 group-hover:text-brand-600">{c.name}</span>
            </Link>
          ))}
        </div>
      </Row>

      {favRestaurants.length > 0 && (
        <Row title="Your favourites" to="/favourites">
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-4">{favRestaurants.slice(0, 4).map(r => <RestaurantCard key={r.restaurant_id} r={r} />)}</div>
        </Row>
      )}

      <Row title="Offers for you" subtitle="Tap a coupon to copy it">
        <OffersStrip />
      </Row>

      {/* Order again: last 3 delivered orders (one per restaurant) in this city, reordered in one tap */}
      {orderAgain.length > 0 && (
        <Row title="Order again" subtitle="Your recent orders, one tap away" to="/orders">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {orderAgain.map(o => (
              <div key={o.order_id} className="card flex items-center gap-3 p-3">
                <Photo src={coverPhoto(o.items)} alt="" className="h-16 w-16 shrink-0 rounded-xl" fallback={<span className="h-16 w-16 shrink-0 rounded-xl bg-brand-50" />} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{o.restaurant.name}</p>
                  <p className="truncate text-xs text-ink/55">{o.items.map(i => `${i.quantity} × ${i.name}`).join(', ')}</p>
                  <p className="mt-0.5 text-sm font-semibold">₹{o.total_amount}</p>
                </div>
                <button className="btn-outline shrink-0 px-3 py-1.5 text-sm text-brand-600" onClick={() => reorder(o)}><Repeat size={14} />Reorder</button>
              </div>
            ))}
          </div>
        </Row>
      )}

      {/* Usual */}
      {prefs?.has_history && prefs.usual_dishes?.length ? (
        <Row title="Your usual" subtitle={`From ${prefs.delivered_orders} delivered order${prefs.delivered_orders > 1 ? 's' : ''}`}>
          <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4">
            {prefs.usual_dishes.slice(0, 6).map(d => (
              <button key={d.name + d.restaurant_name} onClick={() => ask(undefined, `Order ${d.name} from ${d.restaurant_name} again`)}
                className="card flex w-64 shrink-0 items-center gap-3 p-3 text-left hover:border-brand-200">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-500"><UtensilsCrossed size={20} /></span>
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{d.name}</span><span className="block truncate text-xs text-ink/50">{d.restaurant_name} · ₹{d.price}</span></span>
                <Repeat size={16} className="text-brand-500" />
              </button>
            ))}
          </div>
        </Row>
      ) : null}

      {restaurants && restaurants.length === 0 ? (
        <div className="card mt-10 flex flex-col items-center gap-2 p-10 text-center">
          <UtensilsCrossed className="text-ink/20" size={36} />
          <p className="font-semibold">No restaurants match your preferences in {user!.city} right now.</p>
          <Link to="/profile" className="text-sm font-semibold text-brand-600">Review preferences</Link>
        </div>
      ) : (
        <>
          <Row title={`Top rated in ${user!.city}`} subtitle={user!.diet !== 'nonveg' || user!.allergens.length ? `Filtered for you: ${DIET_LABEL[user!.diet]}${user!.allergens.length ? `, no ${user!.allergens.map(pretty).join(', ')}` : ''}` : undefined} to="/restaurants?sort=rating">
            <div className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-4">
              {restaurants ? topRated.map(r => <RestaurantCard key={r.restaurant_id} r={r} />) : Array.from({ length: 4 }).map((_, i) => <RestaurantCardSkeleton key={i} />)}
            </div>
          </Row>
          <Row title="Fastest delivery" subtitle="Hot food, at your door soonest" to="/restaurants?sort=eta">
            <div className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-4">
              {restaurants ? fastest.map(r => <RestaurantCard key={r.restaurant_id} r={r} />) : Array.from({ length: 4 }).map((_, i) => <RestaurantCardSkeleton key={i} />)}
            </div>
          </Row>
          <div className="mt-10 flex justify-center">
            <Link to="/restaurants" className="btn-outline px-6 py-3">Explore all {restaurants?.length ?? ''} restaurants<ChevronRight size={16} /></Link>
          </div>
        </>
      )}
    </div>
  )
}
