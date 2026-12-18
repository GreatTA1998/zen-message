import { Feather } from '@expo/vector-icons';

/**
 * The app's one outline icon family (Feather: uniform 2/24 stroke, round caps and joins).
 * Maps semantic names cleanly so every composer, menu, and strip icon shares the same weight.
 */
const ALIAS = { brush: 'edit-3' };

export function OutlineIcon({ name, size = 20, color }) {
  return <Feather name={ALIAS[name] || name} size={size} color={color} />;
}

/** Clean outline plus for "new contact" and composer attach trigger. */
export function PlusIcon({ size = 22, color }) {
  return <Feather name="plus" size={size} color={color} />;
}
