import { Heart } from 'lucide-react'
import { useFavourites } from '../context/FavouritesContext'

export function HeartButton({ restaurantId, dishId, label, className = '' }: { restaurantId?: string; dishId?: string; label: string; className?: string }) {
  const { restaurantIds, dishIds, toggle } = useFavourites()
  const on = restaurantId ? restaurantIds.has(restaurantId) : dishIds.has(dishId ?? '')
  return (
    <button type="button" aria-pressed={on} aria-label={on ? `Remove ${label} from favourites` : `Add ${label} to favourites`}
      onClick={e => { e.preventDefault(); e.stopPropagation(); toggle(restaurantId ? { restaurant_id: restaurantId } : { dish_id: dishId }, label) }}
      className={`flex items-center justify-center rounded-full transition active:scale-90 ${className}`}>
      <Heart size={18} className={on ? 'fill-red-500 text-red-500' : 'text-current'} />
    </button>
  )
}
