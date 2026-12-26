import { useEffect, useRef } from 'react'
import { api } from '../services/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { notify } from '../lib/notify'
import type { Order } from '../types'

const ACTIVE = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY']
const MESSAGES: Record<string, (o: Order) => [string, string]> = {
  OUT_FOR_DELIVERY: o => ['Your order is on the way', `${o.restaurant.name}: your rider has picked it up.`],
  DELIVERED: o => ['Order delivered. Enjoy your meal!', `${o.restaurant.name}: tap to rate your order.`],
}

/** Watches the user's active orders and announces "On the way" and "Delivered" (browser notification, else a toast). */
export function OrderNotifier() {
  const { user } = useAuth()
  const toast = useToast()
  const seen = useRef<Record<string, string>>({})

  useEffect(() => {
    if (!user) return
    let stopped = false
    const check = async () => {
      try {
        const { orders } = await api<{ orders: Order[] }>('/api/orders')
        for (const o of orders.slice(0, 5)) {
          const before = seen.current[o.order_id]
          seen.current[o.order_id] = o.status
          if (before && before !== o.status && MESSAGES[o.status]) {
            const [title, body] = MESSAGES[o.status](o)
            if (!notify(title, body, `/orders/${o.order_id}`)) toast(title)
          }
        }
        const anyActive = orders.some(o => ACTIVE.includes(o.status))
        if (!stopped) timer = setTimeout(check, anyActive ? 15000 : 60000)
      } catch { if (!stopped) timer = setTimeout(check, 60000) }
    }
    let timer = setTimeout(check, 500)
    return () => { stopped = true; clearTimeout(timer) }
  }, [user, toast])
  return null
}
