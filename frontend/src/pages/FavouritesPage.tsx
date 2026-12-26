import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Heart, Star } from 'lucide-react'
import { api } from '../services/api'
import { useFavourites } from '../context/FavouritesContext'
import { AddButton } from '../components/AddButton'
import { VegMark } from '../components/Badges'
import { HeartButton } from '../components/HeartButton'
import { Photo } from '../components/Photo'
import { coverPhoto, dishPhoto, priceForTwo } from '../lib/food'

interface FavRestaurant { restaurant_id: string; name: string; city: string; cuisine: string; rating: number; price_band: number; is_open: boolean; top_dishes: string[] }
interface FavDish { dish_id: string; name: string; price: number; veg_type: string; rating: number; restaurant_id: string; restaurant_name: string }

export default function FavouritesPage() {
  const { restaurantIds, dishIds } = useFavourites()
  const [data, setData] = useState<{ restaurants: FavRestaurant[]; dishes: FavDish[] } | null>(null)
  useEffect(() => { api<{ restaurants: FavRestaurant[]; dishes: FavDish[] }>('/api/favourites').then(setData).catch(() => setData({ restaurants: [], dishes: [] })) }, [restaurantIds.size, dishIds.size])

  if (!data) return <div className="mx-auto max-w-5xl space-y-4 px-4 py-8"><div className="skeleton h-8 w-48" /><div className="skeleton h-48" /></div>
  const empty = !data.restaurants.length && !data.dishes.length
  return (
    <div className="mx-auto max-w-5xl px-4 pb-28 pt-6">
      <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight"><Heart className="fill-red-500 text-red-500" />Your favourites</h1>
      {empty ? (
        <div className="flex flex-col items-center py-20 text-center">
          <Heart size={40} className="text-ink/15" />
          <p className="mt-3 font-semibold">Nothing saved yet</p>
          <p className="text-sm text-ink/50">Tap the heart on any restaurant or dish to save it here.</p>
          <Link to="/restaurants" className="btn-primary mt-5">Explore restaurants</Link>
        </div>
      ) : (
        <>
          {data.restaurants.length > 0 && (
            <section className="mt-6">
              <h2 className="mb-3 font-extrabold">Restaurants</h2>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
                {data.restaurants.map(r => (
                  <Link key={r.restaurant_id} to={`/restaurants/${r.restaurant_id}`} className="group block">
                    <div className="relative aspect-[16/10] overflow-hidden rounded-2xl bg-brand-50">
                      <Photo src={coverPhoto(r.top_dishes.map(name => ({ name })))} alt={r.name} className="h-full w-full transition group-hover:scale-105" fallback={null} />
                      <HeartButton restaurantId={r.restaurant_id} label={r.name} className="absolute right-2.5 top-2.5 h-8 w-8 bg-white/85 shadow-sm" />
                    </div>
                    <p className="mt-2 truncate font-bold">{r.name}</p>
                    <p className="flex items-center gap-1 text-sm text-ink/60"><Star size={12} className="fill-green-600 text-green-600" />{r.rating.toFixed(1)} · {r.cuisine} · {r.city}</p>
                    <p className="text-xs text-ink/40">₹{priceForTwo(r.price_band)} for two{!r.is_open && ' · closed now'}</p>
                  </Link>
                ))}
              </div>
            </section>
          )}
          {data.dishes.length > 0 && (
            <section className="mt-8">
              <h2 className="mb-3 font-extrabold">Dishes</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {data.dishes.map(d => (
                  <div key={d.dish_id} className="card flex items-center gap-3 p-3">
                    <Photo src={dishPhoto(d.name)} alt={d.name} className="h-16 w-16 shrink-0 rounded-xl" fallback={<span className="h-16 w-16 rounded-xl bg-black/5" />} />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 font-semibold"><VegMark type={d.veg_type} /><span className="truncate">{d.name}</span></p>
                      <Link to={`/restaurants/${d.restaurant_id}`} className="block truncate text-xs text-ink/50 hover:text-brand-600">{d.restaurant_name}</Link>
                      <p className="text-sm font-semibold">₹{d.price}</p>
                    </div>
                    <HeartButton dishId={d.dish_id} label={d.name} className="h-8 w-8" />
                    <AddButton dish={{ dish_id: d.dish_id, name: d.name }} size="md" />
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}
