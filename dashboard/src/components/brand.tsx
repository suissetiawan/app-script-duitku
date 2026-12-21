import { cn } from '@/lib/utils'

/**
 * Numi brand marks (docs/BRAND.md). Flat 2D geometric, no gradients or 3D.
 * Use the mascot sparingly: login, empty or error states, and the Coffee Corner card — never in every card.
 */

const SLATE = '#263746'
const BODY = '#8FA9B8'
const PANEL = '#B9CAD3'
const MONEY = '#A8CFA7'
const MONEY_LINE = '#7DB38A'
const PEACH = '#F2C6A6'
const PEACH_ACCENT = '#EDA47C'
const MUG = '#FFF8F0'
const COFFEE = '#6F4A35'
const STEAM = '#B8957A'

/** Lowercase wordmark "numi." with the peach dot. */
export function NumiLogo({ className }: { className?: string }) {
  return (
    <span className={cn('font-heading font-extrabold lowercase leading-none tracking-tight text-foreground', className)} aria-label="Numi">
      numi<span style={{ color: PEACH_ACCENT }} aria-hidden>.</span>
    </span>
  )
}

export type MascotMood = 'happy' | 'thinking' | 'sad' | 'coffee'

/** Wallet mascot. Decorative unless `title` is given. */
export function NumiMascot({ mood = 'happy', size = 96, title, animated = true, className }: {
  mood?: MascotMood; size?: number; title?: string; animated?: boolean; className?: string
}) {
  const label = title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true }
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} className={cn('overflow-visible', className)} {...label}>
      <ellipse cx="60" cy="112" rx="30" ry="4" fill={SLATE} opacity="0.12" className={cn(animated && 'animate-numi-shadow')} />
      <g className={cn(animated && 'animate-numi-float')}>
        {/* money note */}
        <g transform="rotate(-8 60 30)" className={cn(animated && 'animate-numi-money')}>
          <rect x="30" y="14" width="58" height="30" rx="4" fill={MONEY} stroke={SLATE} strokeWidth="4" />
          <rect x="37" y="20" width="44" height="18" rx="3" fill="none" stroke={MONEY_LINE} strokeWidth="2" />
          <circle cx="59" cy="29" r="4.5" fill={MONEY_LINE} />
        </g>
        {/* arms and feet */}
        <ellipse cx="14" cy="70" rx="9" ry="11" fill={SLATE} />
        <ellipse cx="106" cy="70" rx="9" ry="11" fill={SLATE} />
        <rect x="40" y="94" width="13" height="15" rx="6" fill={SLATE} />
        <rect x="67" y="94" width="13" height="15" rx="6" fill={SLATE} />
        {/* wallet */}
        <rect x="14" y="32" width="92" height="68" rx="18" fill={BODY} stroke={SLATE} strokeWidth="5" />
        <rect x="22" y="40" width="76" height="52" rx="12" fill={PANEL} />
        {/* cheeks */}
        <ellipse cx="38" cy="74" rx="6.5" ry="3.5" fill={PEACH} />
        <ellipse cx="82" cy="74" rx="6.5" ry="3.5" fill={PEACH} />
        {/* eyes */}
        {mood === 'coffee' ? (
          <>
            <path d="M42 66 Q48 58 54 66" stroke={SLATE} strokeWidth="3.5" fill="none" strokeLinecap="round" />
            <path d="M66 66 Q72 58 78 66" stroke={SLATE} strokeWidth="3.5" fill="none" strokeLinecap="round" />
          </>
        ) : mood === 'sad' ? (
          <>
            <path d="M42 64 Q48 60 54 64" stroke={SLATE} strokeWidth="3.5" fill="none" strokeLinecap="round" />
            <path d="M66 64 Q72 60 78 64" stroke={SLATE} strokeWidth="3.5" fill="none" strokeLinecap="round" />
          </>
        ) : (
          <g className={cn(animated && 'animate-numi-blink')}>
            <ellipse cx="48" cy="63" rx="4.5" ry="5.5" fill={SLATE} />
            {mood === 'thinking'
              ? <path d="M67 63 L77 60" stroke={SLATE} strokeWidth="3.5" strokeLinecap="round" />
              : <ellipse cx="72" cy="63" rx="4.5" ry="5.5" fill={SLATE} />}
          </g>
        )}
        {/* mouth */}
        {mood === 'happy' && (
          <>
            <path d="M52 73 Q60 85 68 73 Q60 76 52 73 Z" fill={SLATE} />
            <ellipse cx="60" cy="78.5" rx="3" ry="1.8" fill="#E9967A" />
          </>
        )}
        {mood === 'coffee' && <path d="M53 75 Q60 82 67 75" stroke={SLATE} strokeWidth="3.5" fill="none" strokeLinecap="round" />}
        {mood === 'thinking' && <path d="M55 77 Q60 75 65 77" stroke={SLATE} strokeWidth="3" fill="none" strokeLinecap="round" />}
        {mood === 'sad' && <path d="M53 80 Q60 73 67 80" stroke={SLATE} strokeWidth="3" fill="none" strokeLinecap="round" />}
        {/* accents */}
        {mood === 'happy' && (
          <g stroke={PEACH_ACCENT} strokeWidth="4" strokeLinecap="round" className={cn(animated && 'animate-numi-sparkle')}>
            <path d="M100 18 L106 10" />
            <path d="M106 26 L115 23" />
          </g>
        )}
        {mood === 'coffee' && (
          <g className={cn(animated && 'animate-numi-sip')}>
            {/* mug in the right hand, with steam; it lifts toward the mouth now and then */}
            <path d="M115 66 q7 0 7 7 q0 7 -7 7" stroke={SLATE} strokeWidth="3.5" fill="none" strokeLinecap="round" />
            <rect x="92" y="60" width="24" height="26" rx="6" fill={MUG} stroke={SLATE} strokeWidth="4" />
            <rect x="96" y="64" width="16" height="5" rx="2.5" fill={COFFEE} />
            <circle cx="104" cy="77" r="3" fill={STEAM} />
            <g stroke={STEAM} strokeWidth="3" fill="none" strokeLinecap="round" className={cn(animated && 'animate-numi-steam')}>
              <path d="M98 53 q-3 -4 0 -8 q3 -4 0 -8" />
              <path d="M108 53 q-3 -4 0 -8 q3 -4 0 -8" />
            </g>
          </g>
        )}
        {mood === 'thinking' && (
          <text x="100" y="24" fontSize="22" fontWeight="800" fill={SLATE} fontFamily="'Plus Jakarta Sans', sans-serif">?</text>
        )}
      </g>
    </svg>
  )
}
