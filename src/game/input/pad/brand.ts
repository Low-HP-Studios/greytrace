/** Letters (A B X Y), shapes (cross, ring, square, triangle) or plain dots by place. */
export type PadPictures = "letters" | "shapes" | "dots";

/**
 * Which pictures belong on this controller, by the text the browser gives it.
 * Dots for all others: a Nintendo pad has the same letters the other way round.
 */
export function brandOf(id: string): PadPictures {
  if (/054c/i.test(id)) return "shapes";
  if (/045e|xbox|xinput/i.test(id)) return "letters";
  return "dots";
}
