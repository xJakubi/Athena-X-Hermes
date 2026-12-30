import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/**
 * The rail's icons. Each acts out what it stands for while its row is hovered or focused: parts carry an
 * `a-*` class and studio.css moves them on a spring.
 */
const GLYPHS = {
  agents: (
    <>
      <circle cx="12" cy="12" r="3" />
      <g className="a-orbit">
        <circle cx="12" cy="4.500" r="1.700" />
        <circle cx="18.500" cy="15.750" r="1.700" />
        <circle cx="5.500" cy="15.750" r="1.700" />
      </g>
    </>
  ),
  bell: (
    <>
      <path
        className="a-swing"
        d="M6 16.500c1.200-1.300 1.700-2.600 1.700-5.200a4.300 4.300 0 0 1 8.600 0c0 2.600.5 3.900 1.700 5.200z"
      />
      <path className="a-clapper" d="M10.300 19.500h3.400" />
    </>
  ),
  chat: (
    <>
      <path d="M4 5.500h16v11H10l-4 3.500v-3.500H4z" />
      <path className="a-dot" d="M8.500 11h.01" />
      <path className="a-dot a-dot-2" d="M12 11h.01" />
      <path className="a-dot a-dot-3" d="M15.500 11h.01" />
    </>
  ),
  connections: (
    <>
      <path className="a-link-left" d="M9.500 8H8a4 4 0 0 0 0 8h1.500" />
      <path className="a-link-right" d="M14.500 8H16a4 4 0 0 1 0 8h-1.500" />
      <path className="a-link-bar" d="M9 12h6" />
    </>
  ),
  images: (
    <>
      <rect height="15" rx="2.500" width="17" x="3.500" y="4.500" />
      <circle className="a-sun" cx="9" cy="9.500" r="1.600" />
      <path className="a-hill" d="M4 17l5-4 3.500 2.500L16 11l4.500 4.500" />
    </>
  ),
  inbox: (
    <>
      <path d="M4 13.500h4.500l1.500 2.500h4l1.500-2.500H20v6H4z" />
      <path className="a-drop" d="M12 4v6M9.500 7.800L12 10.300l2.500-2.500" />
    </>
  ),
  library: (
    <>
      <path d="M5 4.500v15M10 4.500v15" />
      <path className="a-book" d="M14.500 5l4 14.500" />
    </>
  ),
  market: (
    <>
      <rect height="6" rx="1.200" width="6" x="4.500" y="4.500" />
      <rect height="6" rx="1.200" width="6" x="4.500" y="13.500" />
      <rect height="6" rx="1.200" width="6" x="13.500" y="13.500" />
      <rect className="a-tile" height="6" rx="1.200" width="6" x="13.500" y="4.500" />
    </>
  ),
  profile: (
    <>
      <circle className="a-head" cx="12" cy="8.500" r="3.700" />
      <path className="a-body" d="M5 20c.6-3.900 3.400-5.800 7-5.800s6.400 1.900 7 5.800" />
    </>
  ),
  routines: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path className="a-hand" d="M12 7.500V12l3 2" />
    </>
  ),
  settings: (
    <>
      <path className="a-track" d="M4 8.500h2.400M10.600 8.500H20M4 15.500h9.400M17.600 15.500H20" />
      <circle className="a-knob" cx="8.500" cy="8.500" r="2.100" />
      <circle className="a-knob a-knob-2" cx="15.500" cy="15.500" r="2.100" />
    </>
  ),
  update: (
    <g className="a-orbit">
      <path d="M19 9.500A7.500 7.500 0 0 0 5.300 8.700M5 14.500a7.500 7.500 0 0 0 13.700.8" />
      <path d="M19.500 5v4.500H15M4.500 19v-4.500H9" />
    </g>
  )
} satisfies Record<string, ReactNode>

export type StudioGlyph = keyof typeof GLYPHS

export function StudioIcon({ className, name }: { className?: string; name: StudioGlyph }) {
  return (
    <svg aria-hidden className={cn('studio-icon', className)} viewBox="0 0 24 24">
      {GLYPHS[name]}
    </svg>
  )
}
