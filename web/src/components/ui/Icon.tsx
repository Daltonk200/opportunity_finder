// One line-icon set, 24 px grid, so every icon has the same weight.
const P = {
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  filter: "M4 7h16M7 12h10M10 17h4",
  sort: "M7 5v14M3.5 15.5 7 19l3.5-3.5M13 7h8M13 12h6M13 17h4",
  check: "M5 12.5l4.5 4.5L19 7.5",
  checkCircle: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM8.3 12.3l2.6 2.6 4.9-5.4",
  ask: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM9.8 9.7c0-3 4.6-3 4.6-.1 0 1.9-2.3 2-2.3 3.9M12.1 16.4v.1",
  noCircle: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM9.3 9.3l5.4 5.4M14.7 9.3l-5.4 5.4",
  x: "M6 6l12 12M18 6L6 18",
  bookmark: "M7 4h10a1 1 0 0 1 1 1v15l-6-4.2L6 20V5a1 1 0 0 1 1-1z",
  sent: "M20.5 3.5L10 14M20.5 3.5l-6.5 17-4-6.5-6.5-4z",
  eye: "M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  eyeOff: "M4 4l16 16M9.5 5.8A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3 3.7M6 7.5A15.5 15.5 0 0 0 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 4-.9M10 10.3a2.5 2.5 0 0 0 3.5 3.5",
  users: "M9 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM2.5 19.5c.4-3.3 3-5 6.5-5s6.1 1.7 6.5 5M15.5 5.3a3.5 3.5 0 0 1 0 6.4M18 15c2 .7 3.2 2.2 3.5 4.5",
  out: "M10 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M15 8l4 4-4 4M19 12H10",
  down: "M6 9.5l6 6 6-6",
  right: "M9.5 6l6 6-6 6",
  arrow: "M4 12h15M13 6l6 6-6 6",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  open: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  clock: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2",
  book: "M12 6.5C10 5 7 4.5 3.5 4.5v13c3.5 0 6.5.5 8.5 2 2-1.5 5-2 8.5-2v-13C17 4.5 14 5 12 6.5zM12 6.5v13",
  alert: "M12 4l9 15.5H3zM12 10v4.5M12 17v.1",
  pencil: "M4 20l1-4.5L16.5 4 20 7.5 8.5 19z",
  trash: "M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.5 11v5M13.5 11v5",
  globe: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM3.5 12h17M12 3.5c-5 4.8-5 12.2 0 17M12 3.5c5 4.8 5 12.2 0 17",
  chat: "M5 5h14a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1h-7L7.5 20v-3.5H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 9.3h8M8 12.5h5",
  bug: "M8.5 9.5a3.5 3.5 0 0 1 7 0M7.5 9.5h9v5a4.5 4.5 0 0 1-9 0zM12 12v7M3.5 13.5h4M16.5 13.5h4M4.5 7.5l3 2.5M19.5 7.5l-3 2.5M4.5 20l3.3-2.8M19.5 20l-3.3-2.8",
  bulb: "M9.2 16.5c0-2-3.2-3.3-3.2-7a6 6 0 0 1 12 0c0 3.7-3.2 5-3.2 7zM9.5 20h5",
  flag: "M6 21V4.5M6 5c4-2.5 7 2 12 0v9c-5 2-8-2.5-12 0",
  up: "M12 19V5.5M6 11.5l6-6 6 6",
  image: "M5 5h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8.8 8.3a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM4.5 17l4.5-4 3 2.5 3.5-3.5 4.5 4.5",
  key: "M8 11.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM11.2 12.8L20 4M16.5 7.5l3 3",
  lock: "M6.5 10.5h11a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1zM8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5M12 14.5v2",
  info: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 11v5M12 8v.1",
} as const;
export type IconName = keyof typeof P;

export function Icon({ name, size = 20, className = "", fill = false }: { name: IconName; size?: number; className?: string; fill?: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width={size} height={size} className={`shrink-0 ${className}`} fill={fill ? "currentColor" : "none"}
      stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round"><path d={P[name]} /></svg>
  );
}

/** A magnifying glass that found gold. Same drawing as app/icon.svg; its colours work on light and dark. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg aria-hidden viewBox="0 0 32 32" width={size} height={size} fill="none" className="shrink-0">
      <rect width="32" height="32" rx="7.5" fill="#1f6f5c" /><path d="M20.4 20.4 26 26" stroke="#fff" strokeWidth="3.8" strokeLinecap="round" /><circle cx="13.6" cy="13.6" r="8.6" fill="#17564a" stroke="#fff" strokeWidth="2.4" /><g transform="translate(13.6 13.8) scale(.9)"><path d="M-6.4 1.2-3.6-4.6 2.2-5.6 6.4-1 5 4.6-1.8 5.8Z" fill="#f2b632" /><path d="M-3.6-4.6 2.2-5.6.4-.8Z" fill="#ffe08a" /><path d="M.4-.8 6.4-1 5 4.6-1.8 5.8Z" fill="#d9930f" /></g><path transform="translate(25.4 7) scale(.72)" d="M0-5C.6-1.4 1.4-.6 5 0 1.4.6.6 1.4 0 5-.6 1.4-1.4.6-5 0-1.4-.6-.6-1.4 0-5Z" fill="#ffe08a" />
    </svg>
  );
}

/** Scene from public/art (scripts/build-art.mjs); follows light / dark by itself. */
export function Art({ name, className = "" }: { name: "search" | "hello" | "friends" | "reader" | "empty" | "stuck" | "lost" | "ideas"; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/art/${name}.svg`} alt="" width={600} height={520} className={`pointer-events-none select-none ${className}`} />;
}
