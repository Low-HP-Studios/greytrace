import { useFullscreen } from "./fullscreen";

/** The pause menu's way in and out of fullscreen. */
export function FullscreenButton() {
  const fullscreen = useFullscreen();
  if (!fullscreen.supported) {
    return null;
  }
  return (
    <button type="button" className="gt-btn" onClick={fullscreen.toggle}>
      {fullscreen.active ? "Exit fullscreen" : "Go fullscreen"}
    </button>
  );
}
