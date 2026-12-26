"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const icon = (paths: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="size-[22px]" aria-hidden>
    {paths}
  </svg>
);

const LINKS = [
  {
    href: "/",
    label: "Dashboard",
    icon: icon(<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" />),
  },
  {
    href: "/brief",
    label: "Brief",
    icon: icon(
      <>
        <path d="M12 3v2M5.6 5.6 7 7M3 12h2M19 12h2M17 7l1.4-1.4" />
        <path d="M7.5 16a4.5 4.5 0 1 1 9 0" />
        <path d="M3 19h18" />
      </>,
    ),
  },
  {
    href: "/events",
    label: "Events",
    icon: icon(
      <>
        <rect x="4" y="5" width="16" height="15" rx="3" />
        <path d="M8 3v4M16 3v4M4 10h16" />
      </>,
    ),
  },
  {
    href: "/insights",
    label: "Insights",
    icon: icon(
      <>
        <path d="M12 3a9 9 0 1 0 9 9h-9z" />
        <path d="M15 3.5A9 9 0 0 1 20.5 9H15z" />
      </>,
    ),
  },
  {
    href: "/plan",
    label: "Plan",
    icon: icon(
      <>
        <circle cx="12" cy="12" r="8" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="12" cy="12" r="0.8" fill="currentColor" />
      </>,
    ),
  },
] as const;

/** The app's mark: a three-part pie in the theme's accents. */
export function Logo() {
  return (
    <svg viewBox="0 0 40 40" className="size-10" aria-label="PortfolioPilot">
      <circle cx="20" cy="20" r="20" fill="#bcb2f7" />
      <path d="M20 20 L20 0 A20 20 0 0 1 39.3 25.2 Z" fill="#d4f06b" />
      <path d="M20 20 L39.3 25.2 A20 20 0 0 1 8 36 Z" fill="#ffffff" />
    </svg>
  );
}

/** Icon rail on wide screens (labels show on hover), a row of icons at the top on phones. */
export function Nav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex gap-1 md:flex-col md:gap-3">
      {LINKS.map(({ href, label, icon }) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-label={label}
            aria-current={active ? "page" : undefined}
            className={`group relative flex items-center gap-2 rounded-2xl px-3 py-2 text-xs font-medium transition-colors md:size-12 md:justify-center md:px-0 md:py-0 ${
              active ? "bg-zinc-800 text-zinc-50" : "text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200"
            }`}
          >
            {icon}
            <span className="sr-only md:not-sr-only md:pointer-events-none md:absolute md:left-full md:z-10 md:ml-3 md:rounded-lg md:bg-zinc-800 md:px-2.5 md:py-1 md:whitespace-nowrap md:text-zinc-100 md:invisible md:group-hover:visible md:group-focus-visible:visible">
              {label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
