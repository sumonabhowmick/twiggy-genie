import { useCallback, useEffect, useRef, useState } from 'react'

// Browser Web Speech API (Chrome/Edge). Gracefully unavailable elsewhere.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Recognition: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition

export type VoiceLang = 'en-IN' | 'hi-IN'

/** Speech-to-text. `onTranscript` gets live text; `onFinal` gets the finished phrase (used by hands-free mode). */
export function useSpeech(onTranscript: (text: string) => void, onFinal?: (text: string) => void, lang: VoiceLang = 'en-IN') {
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recRef = useRef<any>(null)
  const textRef = useRef('')
  const supported = Boolean(Recognition)

  useEffect(() => () => recRef.current?.abort?.(), [])

  const start = useCallback(() => {
    if (!supported) { setError('Voice input is not supported in this browser. Try Chrome or Edge.'); return }
    recRef.current?.abort?.()
    const rec = new Recognition()
    rec.lang = lang // en-IN handles Indian English and most Hinglish; hi-IN for Hindi
    rec.interimResults = true
    rec.continuous = false
    textRef.current = ''
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (e: any) => { textRef.current = Array.from(e.results).map((r: any) => r[0].transcript).join(' '); onTranscript(textRef.current) }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onerror = (e: any) => { if (e.error !== 'no-speech' && e.error !== 'aborted') setError(e.error === 'not-allowed' ? 'Microphone permission denied.' : 'Could not hear that. Please try again.') }
    rec.onend = () => { setListening(false); if (textRef.current.trim()) onFinal?.(textRef.current.trim()) }
    recRef.current = rec
    setError(null); setListening(true); rec.start()
  }, [supported, onTranscript, onFinal, lang])

  const stop = useCallback(() => { recRef.current?.stop(); setListening(false) }, [])
  return { supported, listening, error, start, stop }
}

/** Text-to-speech. Picks a Hindi voice for Devanagari or Hinglish-looking replies when one is installed. */
export function speak(text: string, onEnd?: () => void) {
  if (!('speechSynthesis' in window)) { onEnd?.(); return }
  const clean = text.replace(/[*`_#]/g, '').replace(/₹/g, 'rupees ').replace(/\s+/g, ' ').slice(0, 500)
  const hindi = /[ऀ-ॿ]/.test(clean) || /\b(hai|aap|kya|nahi|haan|chahiye|karein|mein|ke andar)\b/i.test(clean)
  const utterance = new SpeechSynthesisUtterance(clean)
  utterance.lang = hindi ? 'hi-IN' : 'en-IN'
  const voice = window.speechSynthesis.getVoices().find(v => v.lang === utterance.lang)
  if (voice) utterance.voice = voice
  utterance.onend = () => onEnd?.()
  utterance.onerror = () => onEnd?.()
  window.speechSynthesis.cancel()
  window.speechSynthesis.speak(utterance)
}

export const stopSpeaking = () => { if ('speechSynthesis' in window) window.speechSynthesis.cancel() }
