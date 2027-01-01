import type { Reading, Tool } from "@/lib/find";

/** Each tool as a small line drawing. The colour comes from the class. */
const PATHS: Record<Tool | Reading, React.ReactNode> = {
  build: <path d="M20 4 34 12v16L20 36 6 28V12zM6 12l14 8 14-8M20 20v16" />,
  circuits: <path d="M3 27h9M28 27h9M12 27V17a8 8 0 0 1 16 0v10zM17 27v8M23 27v8M20 3v3M9 7l2 2M31 7l-2 2" />,
  motors: <path d="M8 11h19a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V14a3 3 0 0 1 3-3zM30 20h7M11 11v18M16 11v18" />,
  machines: <><circle cx="15" cy="16" r="7" /><circle cx="15" cy="16" r="1.5" /><path d="M15 5v4M15 23v4M4 16h4M22 16h4M7.2 8.2l2.9 2.9M19.9 20.9l2.9 2.9M22.8 8.2l-2.9 2.9M10.1 20.9l-2.9 2.9" /><circle cx="29" cy="29" r="5" /><path d="M29 21v3M29 34v3M21 29h3M34 29h3" /></>,
  robots: <><rect x="8" y="9" width="24" height="16" rx="4" /><circle cx="13" cy="31" r="4.5" /><circle cx="27" cy="31" r="4.5" /><path d="M16 16v2M24 16v2M20 4v5" /></>,
  bench: <path d="M15 5h10M17 5v11L7.5 32a2.5 2.5 0 0 0 2.2 3.7h20.6a2.5 2.5 0 0 0 2.2-3.7L23 16V5M12.5 25h15" />,
  lab: <path d="M6 9h16M28 9h6M6 20h6M18 20h16M6 31h18M30 31h4M25 6v6M15 17v6M27 28v6" />,
  project: <><rect x="5" y="5" width="13" height="13" rx="2.5" /><circle cx="28.5" cy="11.5" r="6.5" /><path d="M11.5 22.5 18.5 35h-14z" /><rect x="22" y="22" width="13" height="13" rx="2.5" /></>,
  play: <path d="m20 5 4.6 9.4 10.4 1.5-7.5 7.3 1.8 10.300L20 28.600l-9.3 4.9 1.8-10.300L5 15.900l10.4-1.500z" />,
  elements: <><circle cx="20" cy="20" r="2.5" /><ellipse cx="20" cy="20" rx="16" ry="6.5" /><ellipse cx="20" cy="20" rx="16" ry="6.5" transform="rotate(60 20 20)" /><ellipse cx="20" cy="20" rx="16" ry="6.5" transform="rotate(120 20 20)" /></>,
  chemicals: <><circle cx="17" cy="17" r="11" /><path d="m25 25 10 10" /></>,
  glossary: <path d="M20 10c-4-4-9-4-14-3v23c5-1 10-1 14 3 4-4 9-4 14-3V7c-5-1-10-1-14 3zM20 10v23" />,
};

export default function ToolIcon({ tool, size = 40 }: { tool: Tool | Reading; size?: number }) {
  return <svg className={`tool-icon is-${tool}`} width={size} height={size} viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{PATHS[tool]}</svg>;
}
