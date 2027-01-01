import type { ReactNode } from "react";

/** The line drawings of the menu, one weight, as high as the text asks for. */
function Icon({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`gt-icon${className ? ` ${className}` : ""}`} aria-hidden="true">
      {children}
    </svg>
  );
}

export const SettingsIcon = () => <Icon><path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6" /></Icon>;

export const FullscreenIcon = ({ active }: { active: boolean }) => (
  <Icon>
    <path d={active ? "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" : "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"} />
  </Icon>
);

export const TickIcon = () => <Icon className="is-tick"><path d="M4.5 12.5l5 5L19.5 7" /></Icon>;
