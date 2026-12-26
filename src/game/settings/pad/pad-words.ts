/** What to call the player's controller, from the text the browser gives it. */
export function controllerName(id: string): string {
  if (/054c.*?(0ce6|0df2)|dualsense/i.test(id)) return "PS5 controller";
  if (/054c.*?(05c4|09cc)|dualshock 4/i.test(id)) return "PS4 controller";
  return /045e|xbox|xinput/i.test(id) ? "Xbox controller" : "Controller";
}
