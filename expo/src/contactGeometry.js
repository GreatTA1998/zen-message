const MAX_ACTIVE_ISLAND_FRACTION = 0.6;

/** Derive the active contact width from its unconstrained, rendered single-line name. */
export function activeContactGeometry({ textWidth, screenWidth, baseWidth, islandInsetX, namePadX }) {
  const baseIsland = baseWidth + 2 * islandInsetX;
  const maxIsland = Math.max(baseIsland, Math.floor(screenWidth * MAX_ACTIVE_ISLAND_FRACTION));
  const desiredIsland = Math.ceil(textWidth) + 2 * namePadX;
  const islandWidth = Math.max(baseIsland, Math.min(desiredIsland, maxIsland));
  return {
    width: islandWidth - 2 * islandInsetX,
    truncated: desiredIsland > maxIsland,
  };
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
