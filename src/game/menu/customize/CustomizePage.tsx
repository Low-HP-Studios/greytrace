import type { ReactNode } from "react";
import { Kinds } from "../kit/Kinds";
import { CUSTOMIZE_PARTS, type CustomizePart } from "../menu-tabs";

/** Customize: the guns, what he has in his empty hands, and he himself, one under each tab. */
export function CustomizePage({ part, onPartChange, children }: {
  part: CustomizePart;
  onPartChange: (part: CustomizePart) => void;
  children: ReactNode;
}) {
  return (
    <div className="gt-customize">
      <Kinds name="Customize" kinds={CUSTOMIZE_PARTS} current={part} onPick={onPartChange} controls="gt-customize-part" />
      <div id="gt-customize-part" className="gt-customize-part" role="tabpanel">{children}</div>
    </div>
  );
}
