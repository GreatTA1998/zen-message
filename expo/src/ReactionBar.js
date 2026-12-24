import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PlusIcon } from './OutlineIcons';
import { useTheme, tap, web } from './chatTheme';
import { useMediaUri } from './useMediaUri';
import { DEFAULT_REACTIONS, reactionEntries } from './stickers';

/** Bare drawing thumbnail: the exported drawing already has its own solid paper background, so the image itself fills the slot with rounded corners and no outer box or padding. */
export function StickerThumb({ uri: stored, size = 24, style }) {
  const uri = useMediaUri(stored);
  const { faint } = useTheme();
  const radius = Math.max(6, Math.round(size * 0.24));
  const box = { width: size, height: size, borderRadius: radius, borderCurve: 'continuous' };
  // Drawings have any aspect ratio: fit the whole drawing (contain) on the drawing's own white paper, set on the image itself.
  if (uri) return <Image source={{ uri }} resizeMode="contain" style={[box, styles.thumbPaper, style]} />;
  return (
    <View style={[styles.thumbLoading, box, style]}>
      <ActivityIndicator size="small" color={faint} />
    </View>
  );
}

/** Compact reaction pills tucked neatly under a message bubble (emoji or mini drawing + count when > 1). */
export function ReactionPills({ reactions, myUid, incoming, flat, onToggle }) {
  const { paper, styles: s } = useTheme(makeStyles);
  const ring = { boxShadow: `0 0 0 2px ${paper}, ${s.pill.boxShadow}` };
  const entries = reactionEntries(reactions, myUid);
  if (!entries.length) return null;
  return (
    <View testID="reaction-pills" style={s.pillsRow}>
      {entries.map((entry) => (
        entry.isSticker ? (
          // A drawing reaction is drawn directly: no padded pill surface around it, only a small count badge when more than one person used it.
          <Pressable
            key={entry.value}
            testID="reaction-pill-sticker"
            accessibilityRole="button"
            accessibilityLabel={'Drawing reaction, ' + entry.count}
            accessibilityState={{ selected: entry.mine }}
            onPress={onToggle ? () => onToggle(entry.value) : undefined}
            hitSlop={4}
            style={tap(s.stickerPill)}
          >
            <StickerThumb uri={entry.value} size={28} style={ring} />
            {entry.count > 1 ? (
              <View style={[s.countBadge, ring]}>
                <Text style={[s.pillCount, entry.mine && s.pillCountMine]}>{entry.count}</Text>
              </View>
            ) : null}
          </Pressable>
        ) : (
        <Pressable
          key={entry.value}
          testID={'reaction-pill-' + entry.value}
          accessibilityRole="button"
          accessibilityLabel={entry.value + ' reaction, ' + entry.count}
          accessibilityState={{ selected: entry.mine }}
          onPress={onToggle ? () => onToggle(entry.value) : undefined}
          hitSlop={4}
          style={tap(s.pill, ring, entry.mine && s.pillMine)}
        >
          <Text style={s.pillEmoji}>{entry.value}</Text>
          {entry.count > 1 ? (
            <Text style={[s.pillCount, entry.mine && s.pillCountMine]}>{entry.count}</Text>
          ) : null}
        </Pressable>
        )
      ))}
    </View>
  );
}

/** Messenger-style horizontal quick-reaction bar: drawings first (left), then a divider and the default emojis, then the "+" sticker picker trigger. */
export function ReactionStrip({ myReaction, stickers = [], onReact, onMoreStickers }) {
  const { ink, styles: s } = useTheme(makeStyles);
  const quickStickers = (stickers || []).slice(0, 6);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={s.strip}
      contentContainerStyle={s.stripContent}
      testID="reaction-strip"
    >
      {quickStickers.map((item) => {
        const ref = typeof item === 'string' ? item : item?.ref;
        if (!ref) return null;
        const active = myReaction === ref;
        return (
          <Pressable
            key={ref}
            testID="react-sticker"
            accessibilityRole="button"
            accessibilityLabel="React with drawing"
            accessibilityState={{ selected: active }}
            onPress={() => onReact?.(ref)}
            hitSlop={4}
            style={tap(s.stripBtn, active && s.stripBtnOn)}
          >
            <StickerThumb uri={ref} size={36} />
          </Pressable>
        );
      })}
      {quickStickers.length > 0 ? <View testID="reaction-strip-divider" style={s.stripSep} /> : null}
      {DEFAULT_REACTIONS.map((emoji) => {
        const active = myReaction === emoji;
        return (
          <Pressable
            key={emoji}
            testID={'react-' + emoji}
            accessibilityRole="button"
            accessibilityLabel={`React with ${emoji}`}
            accessibilityState={{ selected: active }}
            onPress={() => onReact?.(emoji)}
            hitSlop={4}
            style={tap(s.stripBtn, active && s.stripBtnOn)}
          >
            <Text style={s.stripEmoji}>{emoji}</Text>
          </Pressable>
        );
      })}
      {onMoreStickers ? (
        <Pressable
          testID="reaction-more-stickers"
          accessibilityRole="button"
          accessibilityLabel="More stickers"
          onPress={onMoreStickers}
          hitSlop={4}
          style={tap(s.stripBtn, s.stripMore)}
        >
          <PlusIcon size={18} color={ink} />
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  thumbLoading: { alignItems: 'center', justifyContent: 'center' },
  thumbPaper: { backgroundColor: '#FFFFFF' },
});

const makeStyles = ({ ink, mode }) => StyleSheet.create({
  // Messenger-style: bottom-right corner of the bubble's own anchor, overlapping the bottom edge by about half the pill; marginBottom keeps the overhang clear of the next bubble.
  pillsRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 4, alignSelf: 'flex-end', marginTop: -12, marginBottom: 8, marginRight: 4, zIndex: 2 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 26,
    paddingHorizontal: 7,
    borderRadius: 13,
    backgroundColor: mode === 'dark' ? 'rgba(34,40,54,0.92)' : 'rgba(255,255,255,0.92)',
    boxShadow: mode === 'dark' ? '0 1px 4px rgba(0,0,0,0.45)' : '0 1px 4px rgba(0,0,0,0.10)',
    ...(web && { backdropFilter: 'blur(10px)' }),
  },
  pillMine: {
    backgroundColor: mode === 'dark' ? 'rgba(96,165,250,0.32)' : 'rgba(30,41,59,0.14)',
  },
  // Drawing reactions: the drawing itself, no pill surface or padding around it.
  stickerPill: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 28 },
  countBadge: { minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === 'dark' ? 'rgba(34,40,54,0.92)' : 'rgba(255,255,255,0.92)' },
  pillEmoji: { fontSize: 14, lineHeight: 18 },
  pillCount: { color: mode === 'dark' ? '#C9D0DC' : '#4A4A4F', fontSize: 12, lineHeight: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  pillCountMine: { color: mode === 'dark' ? '#FFFFFF' : '#1E293B' },
  // Native horizontal ScrollView defaults to flexGrow: 1, which stretched the pill vertically on iOS; pin it to one compact row.
  strip: { flexGrow: 0, flexShrink: 0, height: 50 },
  stripContent: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 6 },
  stripBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  stripBtnOn: { backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.20)' : 'rgba(30,41,59,0.12)' },
  stripEmoji: { fontSize: 22, lineHeight: 26 },
  stripSep: { width: 1, height: 22, marginHorizontal: 2, backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.18)' : 'rgba(60,60,67,0.18)' },
  stripMore: { backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(60,60,67,0.08)' },
});
