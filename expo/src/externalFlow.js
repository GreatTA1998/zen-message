let activeFlows = 0;
let handoffStartedAt = null;
// Android viewers and external browsers can resolve before the app actually leaves the foreground.
const HANDOFF_WINDOW_MS = 10000;

/** True while the app is in a system flow that it launched itself. */
export function isExternalFlowActive() {
  return activeFlows > 0 || (handoffStartedAt !== null && Date.now() - handoffStartedAt < HANDOFF_WINDOW_MS);
}

/**
 * Runs a system flow: pickers, camera, share/save sheets, file viewer, sign-in and permission prompts.
 * The flag is set before launching and cleared when the flow settles, including cancellation and errors.
 * Set `handoff` when the API resolves as soon as another app opens; the flag then lasts until the app leaves.
 */
export async function withExternalFlow(launch, { handoff = false } = {}) {
  activeFlows += 1;
  const startedAt = Date.now();
  if (handoff) handoffStartedAt = startedAt;
  try {
    return await launch();
  } catch (error) {
    if (handoff && handoffStartedAt === startedAt) handoffStartedAt = null;
    throw error;
  } finally {
    activeFlows -= 1;
  }
}

/** The background tracker has captured the flag for this departure. */
export function clearExternalHandoff() {
  handoffStartedAt = null;
}
