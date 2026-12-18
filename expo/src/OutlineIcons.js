import Svg, { Path } from 'react-native-svg';
import { Feather } from '@expo/vector-icons';

/**
 * The app's one outline icon family (Feather: 2/24 stroke, round caps and joins), plus a brush drawn in the same style,
 * since Feather has no brush glyph. Stroke scales with size so every glyph keeps the same visual weight.
 */
const STROKE = 2; // same weight as Feather, in 24-grid units

export function OutlineIcon({ name, size = 22, color }) {
  if (name !== 'brush') return <Feather name={name} size={size} color={color} />;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M20.5 3.5c-3.2.6-6.4 3.2-8.6 6.3l2.3 2.3c3.1-2.2 5.7-5.4 6.3-8.6z" stroke={color} strokeWidth={STROKE} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M11.9 9.8c-1.6-.3-3.4.4-4.3 1.8-.6 1-.6 2.3-1.6 3-1 .7-2.4.5-3.2 1.4 1.6 1.3 4.3 1.6 6 .4 1.3-1 1.4-2.6 2-3.6.4-.7 1-1.2 1.6-1.5" stroke={color} strokeWidth={STROKE} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Clean outline plus for "new contact". */
export function PlusIcon({ size = 24, color }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 5v14M5 12h14" stroke={color} strokeWidth={1.9} strokeLinecap="round" />
    </Svg>
  );
}

