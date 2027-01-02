import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OutlineIcon } from './OutlineIcons';
import { StickerThumb } from './ReactionBar';
import { useTheme, tap } from './chatTheme';
import { isStickerRef, isStickerSaved } from './stickers';

import { COMPONENT_COLORS } from './themeTokens.js';
/**
 * Reusable drawing sticker sheet:
 * - mode="send" (from composer): tap a sticker to send immediately reusing its existing mediaRef.
 * - mode="react" (from hold menu "+"): tap a sticker to react to the target message.
 * Long-press any drawing tile (with a zen-media: ref) to save or remove it from Saved stickers.
 */
export function StickerTray({
  visible,
  mode = 'send',
  saved = [],
  own = [],
  chat = [],
  drawEnabled = false,
  onSelect,
  onToggleSave,
  onDraw,
  onClose,
}) {
  const insets = useSafeAreaInsets();
  const { ink, quiet, styles } = useTheme(makeStyles);
  if (!visible) return null;

  const isReact = mode === 'react';
  const savedSet = new Set((saved || []).map((item) => item?.ref).filter(Boolean));
  const empty = !saved.length && !own.length && !chat.length;

  const renderTile = (item, section) => {
    const ref = typeof item === 'string' ? item : item?.ref;
    if (!ref) return null;
    const isSaved = isStickerSaved(saved, ref) || savedSet.has(ref);
    const canSave = isStickerRef(ref) && typeof onToggleSave === 'function';
    return (
      <View key={`${section}-${ref}`} style={styles.tileWrap}>
        <Pressable
          testID={`sticker-tile-${section}`}
          accessibilityRole="button"
          accessibilityLabel={isReact ? 'React with drawing' : 'Send drawing sticker'}
          onPress={() => onSelect?.(ref)}
          onLongPress={canSave ? () => onToggleSave(ref, !isSaved) : undefined}
          delayLongPress={320}
          style={tap(styles.tile)}
        >
          <StickerThumb uri={ref} size={82} />
        </Pressable>
        {canSave ? (
          <Pressable
            testID={isSaved ? 'sticker-unsave-badge' : 'sticker-save-badge'}
            accessibilityRole="button"
            accessibilityLabel={isSaved ? 'Remove from saved stickers' : 'Save sticker'}
            hitSlop={6}
            onPress={() => onToggleSave(ref, !isSaved)}
            style={tap(styles.badge, isSaved && styles.badgeSaved)}
          >
            <Feather name={isSaved ? 'check' : 'bookmark'} size={11} color={isSaved ? COMPONENT_COLORS.white : ink} />
          </Pressable>
        ) : null}
      </View>
    );
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable testID="sticker-tray-backdrop" accessibilityLabel="Close stickers" onPress={onClose} style={styles.scrim} />
      <View testID="sticker-tray" style={[styles.sheet, { paddingBottom: Math.max(20, insets.bottom + 10) }]}>
        <View style={styles.grabber} />
        <View style={styles.header}>
          <Text style={styles.title}>{isReact ? 'React with a sticker' : 'Stickers'}</Text>
          <View style={styles.headerActions}>
            {!isReact && drawEnabled && onDraw ? (
              <Pressable
                testID="sticker-tray-draw"
                accessibilityRole="button"
                accessibilityLabel="Draw new sticker"
                onPress={onDraw}
                style={tap(styles.drawBtn)}
              >
                <OutlineIcon name="edit-3" size={15} color={ink} />
                <Text style={styles.drawBtnText}>Draw</Text>
              </Pressable>
            ) : null}
            <Pressable
              testID="sticker-tray-close"
              accessibilityRole="button"
              accessibilityLabel="Close stickers"
              onPress={onClose}
              hitSlop={8}
              style={tap(styles.closeBtn)}
            >
              <Feather name="x" size={18} color={ink} />
            </Pressable>
          </View>
        </View>

        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {empty ? (
            <View testID="sticker-tray-empty" style={styles.empty}>
              <Text style={styles.emptyTitle}>No drawings yet</Text>
              <Text style={styles.emptyBody}>Your drawings from every chat show up here automatically, plus drawings the other person sent in this chat. Hold any drawing to save it.</Text>
            </View>
          ) : null}

          {saved.length > 0 ? (
            <View testID="sticker-section-saved" style={styles.section}>
              <Text style={styles.sectionTitle}>Saved</Text>
              <View style={styles.grid}>{saved.map((item) => renderTile(item, 'saved'))}</View>
            </View>
          ) : !empty ? (
            <View testID="sticker-section-saved-empty" style={styles.section}>
              <Text style={styles.sectionTitle}>Saved</Text>
              <Text style={[styles.sectionHint, { color: quiet }]}>Hold any drawing or tap its bookmark to reuse it in every chat.</Text>
            </View>
          ) : null}

          {own.length > 0 ? (
            <View testID="sticker-section-own" style={styles.section}>
              <Text style={styles.sectionTitle}>Your drawings</Text>
              <View style={styles.grid}>{own.map((item) => renderTile(item, 'own'))}</View>
            </View>
          ) : null}

          {chat.length > 0 ? (
            <View testID="sticker-section-chat" style={styles.section}>
              <Text style={styles.sectionTitle}>From this chat</Text>
              <View style={styles.grid}>{chat.map((item) => renderTile(item, 'chat'))}</View>
            </View>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const makeStyles = ({ ink, paper, well, quiet, meta, mode }) => StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: mode === 'dark' ? 'rgba(0,0,0,0.52)' : 'rgba(0,0,0,0.30)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '64%',
    backgroundColor: paper,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderCurve: 'continuous',
    paddingTop: 8,
    boxShadow: mode === 'dark' ? '0 -8px 28px rgba(0,0,0,0.55)' : '0 -6px 24px rgba(0,0,0,0.12)',
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.22)' : 'rgba(60,60,67,0.22)',
    marginBottom: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  title: { color: ink, fontSize: 18, fontWeight: '700' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  drawBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: well,
  },
  drawBtnText: { color: ink, fontSize: 14, fontWeight: '600' },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: well,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { flexGrow: 0 },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 12, gap: 18 },
  section: { gap: 10 },
  sectionTitle: { color: meta, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4, paddingHorizontal: 2 },
  sectionHint: { fontSize: 13, lineHeight: 18, paddingHorizontal: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tileWrap: { position: 'relative', width: 82, height: 82 },
  tile: {
    width: 82,
    height: 82,
    borderRadius: 18,
    borderCurve: 'continuous',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: mode === 'dark' ? '0 2px 8px rgba(0,0,0,0.4)' : '0 1px 4px rgba(0,0,0,0.08)',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: well,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 1px 3px rgba(0,0,0,0.18)',
  },
  badgeSaved: {
    backgroundColor: mode === 'dark' ? COMPONENT_COLORS.stickerSavedDark : COMPONENT_COLORS.stickerSavedLight,
  },
  empty: { paddingVertical: 28, paddingHorizontal: 12, alignItems: 'center', gap: 6 },
  emptyTitle: { color: ink, fontSize: 16, fontWeight: '600' },
  emptyBody: { color: quiet, fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
