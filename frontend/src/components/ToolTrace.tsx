import { CheckCircle2, Info, Loader2 } from 'lucide-react'
import type { ToolEvent } from '../types'
import { friendlyMessage } from '../services/api'

/** What Genie is doing, in plain words. No internal names, timings or raw data. */
export function ToolTrace({ tools }: { tools: ToolEvent[] }) {
  if (!tools.length) return null
  return (
    <div className="mb-2 rounded-xl border border-black/5 bg-cream/70 px-3 py-2 text-xs">
      <ol className="space-y-1">
        {tools.map(t => (
          <li key={t.id} className="flex flex-col">
            <span className="flex items-center gap-1.5">
              {!t.done ? <Loader2 size={13} className="animate-spin text-brand-500" /> :
                t.ok ? <CheckCircle2 size={13} className="text-green-600" /> : <Info size={13} className="text-amber-500" />}
              <span className="font-semibold text-ink/80">{t.label.replace(/…$/, '')}</span>
            </span>
            {t.summary && <span className={`ml-5 ${t.ok ? 'text-ink/55' : 'text-amber-700'}`}>{t.ok ? t.summary : friendlyMessage(undefined, t.summary)}</span>}
          </li>
        ))}
      </ol>
    </div>
  )
}
