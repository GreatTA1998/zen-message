/**
 * Pure keyboard geometry shared by the composer, the message list and the snackbar (through useKeyboardInset).
 * No platform checks: the overlap is measured from where the keyboard top is, not from platform-specific heights.
 */
/** Sub-point slack for rounding between the keyboard event and the window size. */
const EPSILON = 1;

/**
 * Top edge of the keyboard in window coordinates, from one keyboard event.
 *
 * iOS reports endCoordinates.screenY as the keyboard's top edge.
 * Android reports screenY = visible frame bottom, which is the keyboard's top edge only when the window itself resized
 * (adjustResize); with edge-to-edge the window does not resize and screenY stays at the visible frame bottom, one navigation
 * bar above the window bottom. Android's reported height is the keyboard height minus the navigation bar.
 *
 * Both cases follow from one comparison, with no platform check: when screenY is the keyboard top, the container bottom lies
 * about one keyboard height below it (containerBottom - screenY >= height). When screenY is the visible frame bottom, the gap
 * is only the navigation bar, far smaller than the keyboard, and the keyboard top is screenY - height.
 */
export function keyboardTop({ containerBottom, screenY, height }) {
  const h = Math.max(0, height || 0), y = Number.isFinite(screenY) ? screenY : containerBottom;
  return containerBottom - y >= h - EPSILON ? y : y - h;
}

/**
 * How much of the container the keyboard covers: max(0, containerBottom - keyboardTop).
 * containerBottom is the container's current bottom edge; restingBottom is its bottom edge while the keyboard was hidden.
 * When the window already resized for the keyboard, the container bottom moved up to the keyboard top, so this is 0 and the
 * keyboard is never counted twice. Hidden keyboard: 0.
 */
export function keyboardOverlap({ containerBottom, restingBottom = containerBottom, screenY, height, visible = true }) {
  if (!visible || !(containerBottom > 0)) return 0;
  const resized = restingBottom - containerBottom > EPSILON;
  const top = resized ? (Number.isFinite(screenY) ? screenY : containerBottom) : keyboardTop({ containerBottom, screenY, height });
  return Math.max(0, containerBottom - top);
}

/** Web: the visual viewport shrinks by the keyboard; a layout viewport that already resized gives 0. */
export function webKeyboardOverlap(innerHeight, viewport) {
  if (!viewport) return 0;
  return Math.max(0, innerHeight - viewport.height - viewport.offsetTop);
}

