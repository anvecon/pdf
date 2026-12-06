/** Small inline SVG icon set (stroke icons, 18px). */
import type { ReactNode } from 'react'

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

export const Icon = {
  open: () => (
    <Svg>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </Svg>
  ),
  save: () => (
    <Svg>
      <path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
      <path d="M7 3v5h8V3M7 21v-7h10v7" />
    </Svg>
  ),
  saveAs: () => (
    <Svg>
      <path d="M12 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v4" />
      <path d="M7 3v5h8V3M18 15v6M15 18h6" />
    </Svg>
  ),
  sidebar: () => (
    <Svg>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
    </Svg>
  ),
  prev: () => (
    <Svg>
      <path d="m18 15-6-6-6 6" />
    </Svg>
  ),
  next: () => (
    <Svg>
      <path d="m6 9 6 6 6-6" />
    </Svg>
  ),
  zoomIn: () => (
    <Svg>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5M8 11h6M11 8v6" />
    </Svg>
  ),
  zoomOut: () => (
    <Svg>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5M8 11h6" />
    </Svg>
  ),
  fitWidth: () => (
    <Svg>
      <path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4" />
    </Svg>
  ),
  hand: () => (
    <Svg>
      <path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V4a1.5 1.5 0 0 1 3 0v6.5M14 10.5V5.5a1.5 1.5 0 0 1 3 0V12" />
      <path d="M17 9.5a1.5 1.5 0 0 1 3 0V15a7 7 0 0 1-7 7h-1.4a6 6 0 0 1-4.6-2.2l-3.4-4a1.6 1.6 0 0 1 2.4-2.1L8 15.6V13" />
    </Svg>
  ),
  rotate: () => (
    <Svg>
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 4v7h-7" />
    </Svg>
  ),
  rotateLeft: () => (
    <Svg>
      <path d="M4 11a8 8 0 1 1 2.3 5.7" />
      <path d="M4 4v7h7" />
    </Svg>
  ),
  rotateRight: () => (
    <Svg>
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 4v7h-7" />
    </Svg>
  ),
  undo: () => (
    <Svg>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </Svg>
  ),
  redo: () => (
    <Svg>
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
    </Svg>
  ),
  layoutSingle: () => (
    <Svg>
      <rect x="7" y="3" width="10" height="18" rx="1.5" />
    </Svg>
  ),
  layoutTwo: () => (
    <Svg>
      <rect x="2.5" y="4" width="8.5" height="16" rx="1.5" />
      <rect x="13" y="4" width="8.5" height="16" rx="1.5" />
    </Svg>
  ),
  layoutFour: () => (
    <Svg>
      <rect x="3" y="3" width="8" height="8" rx="1.5" />
      <rect x="13" y="3" width="8" height="8" rx="1.5" />
      <rect x="3" y="13" width="8" height="8" rx="1.5" />
      <rect x="13" y="13" width="8" height="8" rx="1.5" />
    </Svg>
  ),
  cover: () => (
    <Svg>
      <rect x="2.5" y="4" width="8.5" height="16" rx="1.5" />
      <path d="M13 4h7a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 20 20h-7" strokeDasharray="2 2.5" />
    </Svg>
  ),
  chevronDown: () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  ),
  check: () => (
    <Svg>
      <path d="m5 12 5 5 9-10" />
    </Svg>
  ),
  print: () => (
    <Svg>
      <path d="M7 9V3h10v6" />
      <path d="M7 18H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <path d="M7 14h10v7H7z" />
    </Svg>
  ),
  scan: () => (
    <Svg>
      <path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3" />
      <path d="M3 12h18" />
    </Svg>
  ),
  search: () => (
    <Svg>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </Svg>
  ),
  settings: () => (
    <Svg>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </Svg>
  ),
  crop: () => (
    <Svg>
      <path d="M6 2v14a2 2 0 0 0 2 2h14" />
      <path d="M18 22V8a2 2 0 0 0-2-2H2" />
    </Svg>
  ),
  image: () => (
    <Svg>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="10" r="2" />
      <path d="m21 16-5-5-9 9" />
    </Svg>
  ),
  pages: () => (
    <Svg>
      <path d="M8 3h8l4 4v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
      <path d="M4 7v12a2 2 0 0 0 2 2h9" />
    </Svg>
  ),
  insert: () => (
    <Svg>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M12 8v8M8 12h8" />
    </Svg>
  ),
  trash: () => (
    <Svg>
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
    </Svg>
  ),
  duplicate: () => (
    <Svg>
      <rect x="8" y="8" width="13" height="13" rx="2" />
      <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
    </Svg>
  ),
  extract: () => (
    <Svg>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4" />
      <path d="M14 3v5h5v3M15 17h7M19 14l3 3-3 3" />
    </Svg>
  ),
  pageBefore: () => (
    <Svg>
      <rect x="7" y="9" width="12" height="12" rx="1.5" />
      <path d="M13 2v5M10.5 4.5h5" />
    </Svg>
  ),
  pageAfter: () => (
    <Svg>
      <rect x="7" y="3" width="12" height="12" rx="1.5" />
      <path d="M13 17v5M10.5 19.5h5" />
    </Svg>
  ),
  fileInsert: () => (
    <Svg>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M12 11v6M9 14h6" />
    </Svg>
  ),
  moveUp: () => (
    <Svg>
      <path d="M12 19V5M6 11l6-6 6 6" />
    </Svg>
  ),
  moveDown: () => (
    <Svg>
      <path d="M12 5v14M6 13l6 6 6-6" />
    </Svg>
  ),
  stamp: () => (
    <Svg>
      <path d="M9 3h6l-1 7h3a2 2 0 0 1 2 2v3H5v-3a2 2 0 0 1 2-2h3z" />
      <path d="M5 19h14" />
    </Svg>
  ),
  clipboard: () => (
    <Svg>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V3h6v1M9 11h6M9 15h4" />
    </Svg>
  ),
  pencil: () => (
    <Svg>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="m13.5 6.5 4 4" />
    </Svg>
  ),
  close: () => (
    <Svg>
      <path d="M6 6l12 12M18 6 6 18" />
    </Svg>
  ),
  plus: () => (
    <Svg>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  ),
  chevronLeft: () => (
    <Svg>
      <path d="m15 6-6 6 6 6" />
    </Svg>
  ),
  chevronRight: () => (
    <Svg>
      <path d="m9 6 6 6-6 6" />
    </Svg>
  ),
  folder: () => (
    <Svg>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M3 10h18" />
    </Svg>
  ),
  // Markup tools
  markup: () => (
    <Svg>
      <path d="M4 20h4L18 10l-4-4L4 16z" />
      <path d="M13 21h7" />
    </Svg>
  ),
  highlight: () => (
    <Svg>
      <path d="m9 15-3 3h5l1-1" />
      <path d="m9 15 8.5-8.5a2.1 2.1 0 0 1 3 3L12 18z" />
      <path d="M3 21h18" />
    </Svg>
  ),
  square: () => (
    <Svg>
      <rect x="4" y="6" width="16" height="12" rx="1" />
    </Svg>
  ),
  ellipse: () => (
    <Svg>
      <ellipse cx="12" cy="12" rx="9" ry="6.5" />
    </Svg>
  ),
  arrow: () => (
    <Svg>
      <path d="M5 19 19 5M10 5h9v9" />
    </Svg>
  ),
  line: () => (
    <Svg>
      <path d="M5 19 19 5" />
    </Svg>
  ),
  pen: () => (
    <Svg>
      <path d="M3 17c3-6 5-9 7-9 3 0-1 9 2 9s4-6 6-6c1.2 0 2 .8 3 2" />
    </Svg>
  ),
  /** Text recognition: a frame of corners around text lines. */
  ocr: () => (
    <Svg>
      <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
      <path d="M8 9h8M8 12h8M8 15h5" />
    </Svg>
  ),
  file: () => (
    <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </svg>
  )
}
