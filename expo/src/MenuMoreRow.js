import { Pressable, StyleSheet, View } from 'react-native';
import { OutlineIcon } from './OutlineIcons';
import { tap, useTheme } from './chatTheme';

/** Menu action with an adjacent more button that reveals secondary actions below it. */
export function MenuMoreRow({ testID, moreID, expanded, onToggle, children }) {
  const { styles, quiet } = useTheme(makeStyles);
  return (
    <View testID={testID} style={styles.row}>
      {children}
      <Pressable testID={moreID} accessibilityRole="button" accessibilityLabel="More" accessibilityState={{ expanded }} onPress={onToggle} style={tap(styles.more)}><OutlineIcon name="more-horizontal" size={18} color={quiet} /></Pressable>
    </View>
  );
}

const makeStyles = () => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'stretch' },
  more: { width: 46, minHeight: 44, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
});
