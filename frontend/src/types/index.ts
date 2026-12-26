export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg'

export interface Profile {
  id: string; name: string; email: string; city: string; address: string
  latitude: number; longitude: number; diet: Diet; allergens: string[]
  default_budget: number; is_eval_user: boolean; budget_set?: boolean
  is_member?: boolean; membership_expires_at?: string | null; phone?: string | null
  pincode?: string | null; location_precise?: boolean
}

export interface RestaurantInfo {
  restaurant_id: string; name: string; city: string; cuisine: string; rating: number
  is_open: boolean; open_hours: string; price_band: number; distance_km?: number
}

export interface Dish {
  dish_id: string; restaurant_id: string; name: string; veg_type: 'veg' | 'egg' | 'nonveg'
  jain_friendly: boolean; spice_level: number; allergens: string[]; price: number
  prep_minutes: number; rating: number; eta_minutes: number
  eligible?: boolean; ineligible_reasons?: string[]; safe_for_you?: boolean
}

export interface SearchRestaurant extends RestaurantInfo {
  matching_dish_count: number; min_eta_minutes: number; matching_dishes: Dish[]
}

export interface CartLine {
  dish_id: string; name: string; quantity: number; unit_price: number; line_total: number
  veg_type: string; spice_level: number; allergens: string[]
}

export interface Cart {
  cart_id: string; cart_version: number; restaurant: RestaurantInfo | null; items: CartLine[]
  item_count: number; subtotal: number; delivery_fee: number; total_amount: number
  eta_minutes: number | null
  delivery_fee_original: number; delivery_fee_waived_by: string | null; discount: number
  coupon: AppliedCoupon | null; coupon_code: string | null; total_savings: number
  is_member: boolean; free_delivery_gap: number | null
  tip_amount: number; scheduled_for: string | null; cooking_note?: string | null
  constraints: { diet: string; excluded_allergens: string[]; max_cart_total: number | null; default_budget: number }
  validation: { ok: boolean; problems: string[] }
  budget_warnings: string[]
}

export interface Preview {
  confirmation_id: string; expires_at: string; restaurant: RestaurantInfo | null; items: CartLine[]
  subtotal: number; delivery_fee: number; total_amount: number; eta_minutes: number | null
  delivery_fee_original?: number; discount?: number; coupon_code?: string | null; total_savings?: number
  tip_amount?: number; scheduled_for?: string | null; contact_phone?: string | null; delivery_pincode?: string | null
  cooking_note?: string | null
  delivery_address: string; requires_high_value_confirmation: boolean; exceeds_default_budget: boolean
  budget_warnings: string[]
}

export interface Order {
  order_id: string; status: string; restaurant: RestaurantInfo
  items: { dish_id: string; name: string; quantity: number; unit_price: number }[]
  subtotal: number; delivery_fee: number; total_amount: number; estimated_delivery_minutes: number
  discount_amount?: number; coupon_code?: string | null; delivery_fee_original?: number
  tip_amount?: number; scheduled_for?: string | null; contact_phone?: string | null; delivery_pincode?: string | null
  cooking_note?: string | null
  delivery_partner?: { name: string; rating: number; vehicle: string; deliveries: number; simulated: boolean } | null
  tracking?: {
    restaurant: { lat: number; lng: number; name: string }; home: { lat: number; lng: number }
    kitchen_start_at: string; picked_up_at: string; delivered_at: string; server_time: string; simulation_speed: number; simulated: boolean
  } | null
  rating?: { food_rating: number; partner_rating: number | null; partner_tags: string[]; review: string | null } | null
  remaining_minutes: number; delivery_address: string; placed_at: string; cancellable: boolean
  timeline: { status: string; at: string }[]; simulated: boolean
}

export interface ToolEvent {
  id: string; name: string; label: string; args?: Record<string, unknown>
  done: boolean; ok?: boolean; summary?: string; duration_ms?: number
}

export interface ChatMsg {
  id: string; role: 'user' | 'assistant'; content: string
  tools: ToolEvent[]; preview?: Preview; secondStep?: boolean; order?: Order; error?: string
  streaming?: boolean
}

export interface AppliedCoupon { code: string; title: string; applied: boolean; savings: number; message: string }

export interface Offer {
  code: string; title: string; description: string; kind: 'percent' | 'flat' | 'free_delivery'
  min_order: number; members_only: boolean; first_order_only: boolean
  eligible: boolean; reason: string | null; estimated_savings: number
}

export interface Membership {
  active: boolean; plan: string | null; expires_at: string | null
  plans: { plan: string; label: string; price: number; days: number; best_value?: boolean }[]
  benefits: string[]; free_delivery_threshold: number; total_savings?: number
}

export interface GroupPerson { user_id: string; name: string; is_host: boolean; subtotal: number; items: { dish_id: string; name: string; quantity: number; unit_price: number }[] }
export interface GroupView {
  token: string; status: 'open' | 'locked' | 'ordered' | 'closed'; is_host: boolean; viewer_id: string; host_name: string
  restaurant: RestaurantInfo | null; people: GroupPerson[]; item_count: number; subtotal: number; note: string
}
export interface SavedAddress {
  id: string; label: 'Home' | 'Work' | 'Friends & Family' | 'Other'; city: string; address: string; house?: string | null; area?: string | null
  landmark?: string | null; receiver_name?: string | null; phone?: string | null; pincode?: string | null
  latitude?: number | null; longitude?: number | null; location_source?: 'gps' | 'address' | 'pincode' | 'approximate' | null
}
