import { Link } from 'react-router-dom'
import { Clock, Star } from 'lucide-react'
import type { SearchRestaurant } from '../types'
import { coverPhoto, cuisineStyle, initials, priceForTwo } from '../lib/food'
import { Photo } from './Photo'
import { HeartButton } from './HeartButton'

export function RestaurantCard({ r }: { r: SearchRestaurant }) {
  const style = cuisineStyle(r.cuisine)
  const cheapest = r.matching_dishes?.length ? Math.min(...r.matching_dishes.map(d => d.price)) : null
  return (
    <Link to={`/restaurants/${r.restaurant_id}`} className="group block animate-fade-in rounded-2xl transition duration-300 hover:-translate-y-1">
      <div className={`relative flex aspect-[16/10] items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br shadow-sm transition duration-300 group-hover:shadow-xl ${style.tint}`}>
        <span className="absolute left-3 top-3 z-10 rounded-full bg-white/85 px-2.5 py-0.5 text-xs font-semibold text-ink/70">{r.cuisine}</span>
        <HeartButton restaurantId={r.restaurant_id} label={r.name} className="absolute right-2.5 top-2.5 z-20 h-8 w-8 bg-white/85 text-ink/70 shadow-sm hover:bg-white" />
        <Photo src={coverPhoto(r.matching_dishes)} alt={r.name} className="absolute inset-0 h-full w-full transition duration-500 group-hover:scale-105"
          fallback={<span className="text-5xl font-black tracking-tight text-white/90 drop-shadow transition duration-300 group-hover:scale-110">{initials(r.name)}</span>} />
        {cheapest !== null && (
          <span className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/60 to-transparent px-3 pb-2 pt-6 text-sm font-extrabold uppercase tracking-tight text-white">Items from ₹{cheapest}</span>
        )}
        {!r.is_open && <span className="absolute inset-0 z-20 flex items-center justify-center bg-white/70 text-sm font-bold text-ink/70">Closed now</span>}
      </div>
      <div className="mt-2 px-1">
        <p className="truncate font-bold group-hover:text-brand-600">{r.name}</p>
        <p className="flex items-center gap-1.5 text-sm font-semibold text-ink/80">
          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-green-600"><Star size={9} className="fill-white text-white" /></span>
          {r.rating.toFixed(1)}
          <span className="text-ink/30">•</span>
          <Clock size={13} className="text-ink/50" />{r.min_eta_minutes} min
        </p>
        <p className="truncate text-sm text-ink/50">{r.cuisine} · ₹{priceForTwo(r.price_band)} for two{r.distance_km !== undefined ? ` · ${r.distance_km} km` : ''}</p>
      </div>
    </Link>
  )
}

export function RestaurantCardSkeleton() {
  return (
    <div>
      <div className="skeleton aspect-[16/10] rounded-2xl" />
      <div className="skeleton mt-2 h-4 w-3/4" />
      <div className="skeleton mt-1.5 h-3 w-1/2" />
    </div>
  )
}
