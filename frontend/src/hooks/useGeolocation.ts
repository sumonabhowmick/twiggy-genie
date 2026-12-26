import { useState } from 'react'

/** Browser location with the user's permission. Nothing is sent anywhere except Twiggy's own server. */
export function useGeolocation() {
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  function locate(): Promise<{ latitude: number; longitude: number } | null> {
    setError(null)
    if (!('geolocation' in navigator)) { setError("Your browser can't share location."); return Promise.resolve(null) }
    setLocating(true)
    return new Promise(resolve => navigator.geolocation.getCurrentPosition(
      pos => { setLocating(false); resolve({ latitude: +pos.coords.latitude.toFixed(6), longitude: +pos.coords.longitude.toFixed(6) }) },
      err => {
        setLocating(false)
        setError(err.code === err.PERMISSION_DENIED ? 'Location permission was denied. You can allow it in your browser settings.' : "Couldn't get your location. Please try again.")
        resolve(null)
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    ))
  }
  return { locate, locating, error }
}
