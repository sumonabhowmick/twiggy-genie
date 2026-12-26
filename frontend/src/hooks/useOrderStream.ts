import { useEffect, useState } from 'react'
import { streamRequest } from '../services/api'
import type { Order } from '../types'

/** Live order status over SSE (GET /api/orders/{id}/stream). */
export function useOrderStream(orderId: string | undefined, initial?: Order) {
  const [order, setOrder] = useState<Order | undefined>(initial)
  useEffect(() => {
    if (!orderId) return
    const controller = new AbortController()
    ;(async () => {
      try {
        for await (const { event, data } of await streamRequest(`/api/orders/${orderId}/stream`, undefined, controller.signal)) {
          if (event === 'order_status') setOrder(data as Order)
          if (event === 'done') break
        }
      } catch { /* aborted or network error: keep last state */ }
    })()
    return () => controller.abort()
  }, [orderId])
  return order
}
