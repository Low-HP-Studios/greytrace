import type { ButtonHTMLAttributes } from "react";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

/**
 * The one loud button of a page, with its cut corner. `go` is the large one of Play. The label stands in
 * `.gt-play-label`, which the pages of a phone make smaller where there is no room.
 */
export function BigButton({ size, label, children, className = "", ...rest }: ButtonProps & { size?: "go" | "wide"; label: string }) {
  return (
    <button type="button" className={`gt-play${size ? ` is-${size}` : ""} ${className}`.trimEnd()} {...rest}>
      <span className="gt-play-label">{label}</span>
      {children}
    </button>
  );
}

/** Everything else one can press. `on` is for one of several that holds. */
export function PlainButton({ on, className = "", ...rest }: ButtonProps & { on?: boolean }) {
  return <button type="button" className={`gt-plain${on ? " is-on" : ""} ${className}`.trimEnd()} {...rest} />;
}
