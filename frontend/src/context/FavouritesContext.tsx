import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from '../services/api'
import { useAuth } from './AuthContext'
import { useToast } from './ToastContext'

interface FavState {
  restaurantIds: Set<string>; dishIds: Set<string>
  toggle: (target: { restaurant_id?: string; dish_id?: string }, label: string) => Promise<void>
  refresh: () => Promise<void>
}
const FavContext = createContext<FavState | null>(null)

export function FavouritesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const toast = useToast()
  const [restaurantIds, setR] = useState<Set<string>>(new Set())
  const [dishIds, setD] = useState<Set<string>>(new Set())
  const apply = (r: { restaurant_ids: string[]; dish_ids: string[] }) => { setR(new Set(r.restaurant_ids)); setD(new Set(r.dish_ids)) }
  const refresh = useCallback(async () => {
    if (!user) { setR(new Set()); setD(new Set()); return }
    try { apply(await api('/api/favourites')) } catch { /* ignore */ }
  }, [user])
  useEffect(() => { refresh() }, [refresh])

  async function toggle(target: { restaurant_id?: string; dish_id?: string }, label: string) {
    const on = target.restaurant_id ? !restaurantIds.has(target.restaurant_id) : !dishIds.has(target.dish_id!)
    try {
      apply(await api('/api/favourites', { method: 'POST', json: { ...target, on } }))
      toast(on ? `${label} added to favourites` : `${label} removed from favourites`)
    } catch { toast('Could not update favourites', 'error') }
  }
  return <FavContext.Provider value={{ restaurantIds, dishIds, toggle, refresh }}>{children}</FavContext.Provider>
}

export function useFavourites() {
  const ctx = useContext(FavContext)
  if (!ctx) throw new Error('useFavourites must be used inside FavouritesProvider')
  return ctx
}
