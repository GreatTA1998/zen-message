/**
 * Outer geometry of the main bottom composer.
 * Resting on a rounded (Face ID) iPhone, the card keeps one margin m = 20pt from the left, right AND bottom screen edges
 * (measured on the WhatsApp exemplar: ~20pt each side, bottom edge ~20pt above the screen bottom, home indicator inside that gap),
 * and its corner radius is the screen corner radius minus m, so the card edge runs parallel (concentric) to the screen bezel.
 * The keyboard top is flat, so with the keyboard open the bottom gap stays the previous 10pt. The keyboard overlap reported by
 * useKeyboardInset is the full distance from the container bottom to the keyboard top, so the footer sits at 0 and the card's own
 * COMPOSER_INNER_BOTTOM is the whole gap; the safe-area inset only applies while the keyboard is hidden. The side margin never changes,
 * so the card width does not jump. Flat screens (web, home-button iPhones) use the same equal 20pt margins.
 */
export const COMPOSER_MARGIN = 20;
export const SCREEN_CORNER_RADIUS = 55;
export const COMPOSER_INNER_BOTTOM = 10; // composer card's own marginBottom, kept from the previous layout

/** Distance from the screen bottom to the footer box (the card adds COMPOSER_INNER_BOTTOM below itself). */
export function composerFootBottom({ os, bottomInset = 0, keyboardOpen = false }) {
  if (keyboardOpen) return 0; // container bottom is already lifted to the keyboard top: card sits COMPOSER_INNER_BOTTOM above it
  const resting = COMPOSER_MARGIN - COMPOSER_INNER_BOTTOM;
  // Android draws edge to edge over both 3-button and gesture navigation bars.
  // iOS keeps its designed margin over the home indicator; web has no system navigation bar.
  if (os === 'android') return Math.max(resting, Math.max(0, bottomInset));
  return resting;
}

/** Card style: equal side margins and a corner radius concentric with a rounded screen. */
export function composerCardGeometry({ os, bottomInset = 0 }) {
  const rounded = os === 'ios' && bottomInset > 0;
  return { marginHorizontal: COMPOSER_MARGIN, borderRadius: rounded ? SCREEN_CORNER_RADIUS - COMPOSER_MARGIN : 32, borderCurve: 'continuous' };
}

/** Screen-edge gaps of the rendered card, for reasoning and tests. */
export function composerGaps({ os, bottomInset = 0, keyboardOpen = false }) {
  const card = composerCardGeometry({ os, bottomInset });
  const bottom = composerFootBottom({ os, bottomInset, keyboardOpen }) + COMPOSER_INNER_BOTTOM;
  return { left: card.marginHorizontal, right: card.marginHorizontal, bottom, borderRadius: card.borderRadius, borderCurve: card.borderCurve };
}
