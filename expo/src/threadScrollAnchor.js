/**
 * Keeps a tapped message at the same screen Y when its inline replies expand or collapse.
 *
 * The chat is an inverted FlatList, so a root cell's BOTTOM stays put when the cell changes height and its TOP
 * (the root message) moves up by the height delta. Any nested message inside the cell sits a fixed distance
 * below the cell's top (its own replies render below it), so it moves by the same delta. Scrolling by that
 * delta moves the content back, leaving the tapped message where it was.
 */
export function nextAnchoredOffset(currentOffset, prevHeight, nextHeight) {
  if (prevHeight == null || nextHeight == null || nextHeight === prevHeight) return null;
  const next = Math.max(0, (currentOffset || 0) + (nextHeight - prevHeight));
  return next === (currentOffset || 0) ? null : next;
}

/**
 * Small state machine (plain object, held in a ref) that pairs a collapse toggle with the root cell's next layout.
 * pending: { rootId, contentAtToggle } while waiting for the toggled cell to re-lay out.
 * ready:   { rootId, prevHeight, nextHeight } once the cell's new height is known, waiting for the content size to update.
 */
export function createAnchorState() {
  return { pending: null, ready: null, contentHeight: null };
}

export function beginAnchor(state, rootId) {
  state.pending = { rootId, contentAtToggle: state.contentHeight };
  state.ready = null;
}

export function cancelAnchor(state) {
  state.pending = null;
  state.ready = null;
}

/** Root cell laid out at `height`. Returns the cell's previous height when this layout belongs to a pending toggle. */
export function noteCellLayout(state, rootId, height, heights) {
  const prevHeight = heights.get(rootId);
  heights.set(rootId, height);
  const pending = state.pending;
  if (!pending || pending.rootId !== rootId || prevHeight == null || prevHeight === height) return;
  state.pending = null;
  state.ready = { rootId, prevHeight, nextHeight: height, contentAtToggle: pending.contentAtToggle };
}

/**
 * Decide the scroll offset to apply, if any. Called after a cell layout, after a content-size change, and from a
 * short fallback timer. `force` applies even if the content size has not reported a change yet (short chats whose
 * content container is stretched by flexGrow may not change size; scrolling there is harmless).
 */
export function resolveAnchor(state, currentOffset, force = false) {
  const ready = state.ready;
  if (!ready) return null;
  const contentChanged = ready.contentAtToggle == null || state.contentHeight !== ready.contentAtToggle;
  if (!contentChanged && !force) return null;
  state.ready = null;
  return nextAnchoredOffset(currentOffset, ready.prevHeight, ready.nextHeight);
}

export function noteContentSize(state, height) {
  state.contentHeight = height;
}
