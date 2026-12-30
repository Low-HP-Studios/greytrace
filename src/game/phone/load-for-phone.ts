import { toast } from "sonner";
import { phoneFile } from "./phone-files";
import { isPhone } from "./phone-profile";

const MESSAGE = "part-missing";

/** One message, however many files are missing. */
function sayMissing() {
  toast.error("Part of the game did not load.", {
    id: MESSAGE,
    description: "Check your connection. If something is missing, reload the page.",
    duration: 8000,
  });
}

/**
 * Loads a file that has to be there. On a phone its small copy, and if that cannot be had once the PC's own; if
 * neither can, he is told. On a PC it is one try and no word, as ever. `load` gives null or throws when it fails.
 */
export async function loadForPhone<T>(
  url: string, load: (url: string) => Promise<T | null>, phone: boolean = isPhone, say: () => void = sayMissing,
): Promise<T | null> {
  const small = phoneFile(url, phone);
  if (!phone) return load(url);
  for (const file of new Set([small, url])) {
    const loaded = await load(file).catch(() => null);
    if (loaded !== null) return loaded;
  }
  say();
  return null;
}
