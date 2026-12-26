// Original Twiggy Genie mark: a sprig (twig + leaf) inside a speech bubble.
export function Logo({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect x="2" y="2" width="36" height="30" rx="10" fill="#f2622e" />
      <path d="M12 38 L16 30 L22 30 Z" fill="#f2622e" />
      <path d="M14 24 C18 18 22 14 28 10" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      <path d="M21 16 C17 12 13 13 12 16 C15 18 19 18 21 16 Z" fill="#fff" />
      <path d="M24 13 C25 8 29 7 31 8 C30 11 27 13 24 13 Z" fill="#ffd9c7" />
    </svg>
  )
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2 font-bold tracking-tight text-lg">
      <Logo /> <span>Twiggy <span className="text-brand-500">Genie</span></span>
    </span>
  )
}
