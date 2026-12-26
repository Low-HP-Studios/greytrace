import { DEVICE_NAMES } from "../input/device-words";
import type { Device } from "../input/hands";
import { stepOnArrow } from "../menu/step-on-arrow";
import "./device-switch.css";

/** Mouse, Controller, Touch: whose numbers a page shows. Not there while there is only one. */
export function DeviceSwitch({ device, devices, onPick }: {
  device: Device;
  devices: readonly Device[];
  onPick: (device: Device) => void;
}) {
  if (devices.length < 2) return null;
  return (
    <div
      className="gt-devices"
      role="radiogroup"
      aria-label="Numbers of"
      onKeyDown={(event) => stepOnArrow(event, devices.map((id) => ({ id })), device, ({ id }) => onPick(id))}
    >
      {devices.map((id) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={id === device}
          tabIndex={id === device ? 0 : -1}
          data-option={id}
          onClick={() => onPick(id)}
        >
          {DEVICE_NAMES[id]}
        </button>
      ))}
    </div>
  );
}
