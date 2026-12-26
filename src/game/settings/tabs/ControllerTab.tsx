import type { Dispatch, SetStateAction } from "react";
import { MenuSection } from "../../SettingsPanels";
import type { GameSettings } from "../../types";
import { PadFeel } from "./PadFeel";

export type PadTabProps = {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
};

/** Sticks, buttons, dead zones and aim assist (`settings.pad`). So far only the place for them. */
export function ControllerTab(props: PadTabProps) {
  return (
    <div className="menu-sections">
      <MenuSection title="Your controller" blurb="Play with a controller in place of mouse and keyboard.">
        <p className="field-hint">Press any button on your controller.</p>
      </MenuSection>
      <PadFeel {...props} />
    </div>
  );
}
