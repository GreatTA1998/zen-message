const MAX_ACTIVE_ISLAND_FRACTION = 0.6;
export const ACTIVE_ISLAND_NAME_PAD_X = 10; // minimum distance from a long active name to either side of the island

/** Shared fit for a contact: keep the base column unless the measured name needs more room. */
function fittedContactGeometry({ textWidth, screenWidth, baseWidth, outerInsetX, namePadX }) {
  const baseOuter = baseWidth + 2 * outerInsetX;
  const maxOuter = Math.max(baseOuter, Math.floor(screenWidth * MAX_ACTIVE_ISLAND_FRACTION));
  const desiredOuter = Math.ceil(textWidth) + 2 * namePadX;
  const outerWidth = Math.max(baseOuter, Math.min(desiredOuter, maxOuter));
  return {
    width: outerWidth - 2 * outerInsetX,
    labelWidth: outerWidth - 2 * namePadX,
    truncated: desiredOuter > maxOuter,
  };
}

/** Derive the active contact width from its unconstrained, rendered single-line name. */
export function activeContactGeometry({ textWidth, screenWidth, baseWidth, islandInsetX }) {
  const { width, labelWidth, truncated } = fittedContactGeometry({
    textWidth, screenWidth, baseWidth, outerInsetX: islandInsetX, namePadX: ACTIVE_ISLAND_NAME_PAD_X,
  });
  return { width, labelWidth, truncated };
}

/** Inactive names may use the whole column pitch, leaving a small margin between neighboring names. */
export function inactiveContactGeometry({ textWidth, screenWidth, baseWidth, gap, namePadX }) {
  return fittedContactGeometry({ textWidth, screenWidth, baseWidth, outerInsetX: gap / 2, namePadX });
}

/** Minimum scroll movement that reveals the entire island while preserving the strip's edge inset. */
export function contactScrollX({ x, width, scrollX, viewportWidth, contentWidth, islandInsetX, edgeInsetX }) {
  const left = x - islandInsetX - edgeInsetX;
  const right = x + width + islandInsetX + edgeInsetX;
  let next = scrollX;
  if (left < scrollX) next = left;
  else if (right > scrollX + viewportWidth) next = right - viewportWidth;
  return Math.max(0, Math.min(Math.max(0, contentWidth - viewportWidth), next));
}
