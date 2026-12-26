import { useState, type ReactNode } from 'react'

/** <img> that swaps to `fallback` when there is no src or the file fails to load. */
export function Photo({ src, alt, className = '', fallback }: { src?: string; alt: string; className?: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!src || failed === src) return <>{fallback}</>
  return <img src={src} alt={alt} loading="lazy" onError={() => setFailed(src)} className={`object-cover ${className}`} />
}
