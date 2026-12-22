import type { ReactNode, SVGProps } from 'react'

type IconName = 'spark' | 'check' | 'warning' | 'close' | 'clock' | 'rotate' | 'up' | 'minus' | 'question' | 'diamond' | 'arrow' | 'arrowLeft' | 'arrowRight' | 'pin' | 'star'
  | 'compass' | 'calendar' | 'user' | 'search' | 'map' | 'list' | 'activity' | 'settings'

export function Icon({ name, ...props }: SVGProps<SVGSVGElement> & { name: IconName }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  const paths: Record<IconName, ReactNode> = {
    compass: <g {...common}><circle cx="12" cy="12" r="9.5" /><path d="m16 8-2.5 5.5L8 16l2.5-5.5Z" /></g>,
    calendar: <g {...common}><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4m10-4v4M3 10h18M8 15h3" /></g>,
    user: <g {...common}><circle cx="12" cy="7.5" r="4" /><path d="M4 21a8 7 0 0 1 16 0" /></g>,
    search: <g {...common}><circle cx="10.5" cy="10.5" r="7.5" /><path d="m16 16 5 5" /></g>,
    map: <path d="m2 6 7-3 6 3 7-3v15l-7 3-6-3-7 3ZM9 3v15m6-12v15" {...common} />,
    list: <path d="M4 5h.1M4 12h.1M4 19h.1M9 5h12M9 12h12M9 19h12" {...common} />,
    activity: <path d="M2 12h5l3-9 4 18 3-9h5" {...common} />,
    settings: <g {...common}><path d="M3 7h3m5 0h10M3 17h10m5 0h3" /><circle cx="8.5" cy="7" r="2.5" /><circle cx="15.5" cy="17" r="2.5" /></g>,
    spark: <><path d="M12 2v20M2 12h20M5 5l14 14M19 5 5 19" {...common} /></>,
    check: <path d="m4 12 5 5L20 6" {...common} />,
    warning: <><circle cx="12" cy="12" r="10" {...common} /><path d="M12 6v7M12 17h.01" {...common} /></>,
    close: <path d="M5 5 19 19M19 5 5 19" {...common} />,
    clock: <><circle cx="12" cy="12" r="9" {...common} /><path d="M12 7v5l3 2" {...common} /></>,
    rotate: <><path d="M20 7v5h-5M4 17v-5h5" {...common} /><path d="M5 9a8 8 0 0 1 14-2M19 15A8 8 0 0 1 5 17" {...common} /></>,
    up: <path d="m12 19 0-14m-6 6 6-6 6 6" {...common} />,
    minus: <path d="M4 12h16" {...common} />,
    question: <><path d="M9 9a3 3 0 1 1 4 3c-1 .5-1 1.2-1 2" {...common} /><circle cx="12" cy="18" r="1" fill="currentColor" /></>,
    diamond: <path d="m12 2 9 10-9 10L3 12 12 2Z" {...common} />,
    arrow: <path d="M5 19 19 5M9 5h10v10" {...common} />,
    arrowLeft: <path d="m14 5-7 7 7 7M7 12h13" {...common} />,
    arrowRight: <path d="m10 5 7 7-7 7M17 12H4" {...common} />,
    pin: <><path d="M12 22s7-6.3 7-13a7 7 0 0 0-14 0c0 6.7 7 13 7 13Z" {...common} /><circle cx="12" cy="9" r="2" {...common} /></>,
    star: <path d="m12 2 2.8 6.6 7.2.6-5.5 4.8 1.7 7-6.2-3.7L5.8 21l1.7-7L2 9.2l7.2-.6L12 2Z" {...common} />,
  }
  return <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" {...props}>{paths[name]}</svg>
}
