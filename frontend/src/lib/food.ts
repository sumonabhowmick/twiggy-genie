import PHOTOS from './dishPhotos.json'

// Presentation helpers. Dish photos are hand-picked (see backend/scripts/fetch_dish_photos.py); where none exists we
// show a gradient tile with the restaurant's initials rather than a photo of some other dish.

/** Blocked by the user's diet or allergies (not just because the restaurant is closed or in another city). */
export const blockedForYou = (d: { eligible?: boolean; safe_for_you?: boolean }) => d.safe_for_you === false || (d.safe_for_you === undefined && d.eligible === false)

/** Short delivery time label; restaurants only deliver inside their own city. */
export function etaText(r: { city?: string } | null | undefined, eta: number | null | undefined, userCity?: string) {
  if (r?.city && userCity && r.city !== userCity) return `Delivers only in ${r.city}`
  return eta ? `${eta} min` : ''
}

export const CUISINES: { name: string; tint: string }[] = [
  { name: 'Biryani', tint: 'from-amber-200 to-orange-300' },
  { name: 'North Indian', tint: 'from-orange-200 to-red-300' },
  { name: 'South Indian', tint: 'from-yellow-100 to-amber-300' },
  { name: 'Chinese', tint: 'from-red-200 to-rose-300' },
  { name: 'Street Food', tint: 'from-lime-100 to-yellow-300' },
  { name: 'Healthy', tint: 'from-emerald-100 to-lime-300' },
  { name: 'Seafood', tint: 'from-sky-100 to-cyan-300' },
  { name: 'Desserts', tint: 'from-pink-100 to-fuchsia-300' },
]

// Cuisines that exist per city in the seeded dataset (so we never offer a chip that returns nothing).
const CITY_CUISINES: Record<string, string[]> = {
  Bengaluru: ['North Indian', 'South Indian', 'Chinese', 'Street Food', 'Desserts'],
  Mumbai: ['Biryani', 'South Indian', 'Chinese', 'Street Food', 'Healthy', 'Seafood'],
  Delhi: ['North Indian', 'Chinese', 'Street Food', 'Healthy', 'Seafood', 'Desserts'],
  Hyderabad: ['Biryani', 'South Indian', 'Healthy', 'Seafood'],
  Chennai: ['Biryani', 'North Indian', 'South Indian', 'Chinese', 'Healthy', 'Seafood'],
  Pune: ['North Indian', 'South Indian', 'Chinese', 'Street Food', 'Desserts'],
}
export const cuisinesFor = (city?: string) => CUISINES.filter(c => !city || !CITY_CUISINES[city] || CITY_CUISINES[city].includes(c.name))

export function cuisineStyle(cuisine?: string) {
  return CUISINES.find(c => c.name.toLowerCase() === (cuisine ?? '').toLowerCase()) ?? { name: cuisine ?? '', tint: 'from-orange-100 to-amber-200' }
}

export function priceForTwo(band: number) {
  return ({ 1: 200, 2: 400, 3: 700, 4: 1000 } as Record<number, number>)[band] ?? 400
}

export function mealOfDay(date = new Date()) {
  const h = date.getHours()
  if (h < 5) return { greeting: 'Late night cravings', meal: 'late-night snack' }
  if (h < 11) return { greeting: 'Good morning', meal: 'breakfast' }
  if (h < 16) return { greeting: 'Good afternoon', meal: 'lunch' }
  if (h < 19) return { greeting: 'Good evening', meal: 'evening snack' }
  return { greeting: 'Good evening', meal: 'dinner' }
}

export const DIET_LABEL: Record<string, string> = { veg: 'Vegetarian', jain: 'Jain', eggetarian: 'Eggetarian', nonveg: 'Eats everything' }

export const pretty = (s: string) => s.replace(/_/g, ' ')

const ONBOARD_KEY = (id: string) => `twiggy_onboarded:${id}`
export const onboarding = {
  done: (id: string) => localStorage.getItem(ONBOARD_KEY(id)) === '1',
  mark: (id: string) => localStorage.setItem(ONBOARD_KEY(id), '1'),
}

/** "Tadka Cafe 73" -> "TC": a neutral stand-in for a photo that never mislabels the food. */
export function initials(name: string) {
  return name.split(/\s+/).filter(w => /^[A-Za-z]/.test(w)).slice(0, 2).map(w => w[0].toUpperCase()).join('')
}


/** Photo for a dish name ("Pav Bhaji (Special)" uses the "Pav Bhaji" photo), or undefined. */
export function dishPhoto(name?: string): string | undefined {
  if (!name) return undefined
  return (PHOTOS as Record<string, string>)[name.replace(/\s*\(.*?\)\s*/g, '').trim()]
}

/** Best cover photo for a restaurant: its highest-rated dish that has a photo. */
export function coverPhoto(dishes?: { name: string; rating?: number }[]): string | undefined {
  return [...(dishes ?? [])].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).map(d => dishPhoto(d.name)).find(Boolean)
}

// One veg-friendly, representative dish per cuisine for the home-page tiles.
const CUISINE_PHOTO: Record<string, string> = {
  'North Indian': 'Chole Bhature', 'South Indian': 'Masala Dosa', Chinese: 'Veg Hakka Noodles', 'Street Food': 'Pani Puri',
  Biryani: 'Veg Dum Biryani', Healthy: 'Quinoa Salad', Seafood: 'Prawn Curry', Desserts: 'Gulab Jamun',
}
export const cuisinePhoto = (cuisine: string) => dishPhoto(CUISINE_PHOTO[cuisine])


export type ChatRestrictions = { diet?: string; allergens?: string[]; budget?: number; max_eta_minutes?: number }

/** Human labels for order-level restrictions that go beyond the profile (from chat state and the cart). */
export function orderRestrictions(chat: ChatRestrictions, cart: { constraints?: { diet: string; excluded_allergens: string[]; max_cart_total: number | null } } | null,
  profile: { diet: string; allergens: string[] } | null): string[] {
  if (!profile) return []
  const out: string[] = []
  const diet = chat.diet || (cart?.constraints?.diet !== profile.diet ? cart?.constraints?.diet : undefined)
  if (diet && diet !== profile.diet) out.push(DIET_LABEL[diet] ?? diet)
  const allergens = new Set([...(chat.allergens ?? []), ...(cart?.constraints?.excluded_allergens ?? [])])
  profile.allergens.forEach(a => allergens.delete(a))
  if (allergens.size) out.push('no ' + [...allergens].map(pretty).join(', '))
  const budget = chat.budget ?? cart?.constraints?.max_cart_total ?? undefined
  if (budget) out.push(`under ₹${budget}`)
  if (chat.max_eta_minutes) out.push(`within ${chat.max_eta_minutes} min`)
  return out
}

/** "+919820012345" -> "+91 98200 12345" */
export const formatPhone = (p?: string | null) => p ? p.replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2') : ''

/** "12 MG Road" + "Bengaluru" + "560001" -> "12 MG Road, Bengaluru 560001" */
/** State for each city Twiggy serves (shown in addresses: "Indiranagar, Bengaluru, Karnataka 560038"). */
export const CITY_STATE: Record<string, string> = {
  Bengaluru: 'Karnataka', Mumbai: 'Maharashtra', Pune: 'Maharashtra', Delhi: 'Delhi', Hyderabad: 'Telangana', Chennai: 'Tamil Nadu',
}

export const formatAddress = (address: string, city?: string, pincode?: string | null) => {
  const state = city ? CITY_STATE[city] : undefined
  const place = state && state !== city ? `${city}, ${state}` : city
  return [address, [place, pincode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
}
