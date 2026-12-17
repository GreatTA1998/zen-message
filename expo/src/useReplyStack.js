import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import { liftShift } from './replies';

/** Open reply levels. Each popover sits strictly below its source message: opening one lifts the thread (scrolls the inverted list, padding its foot when nothing is below the source) so the source is fully visible with room for the popover, and every level follows its source while the list or a parent popover scrolls. */
export function useReplyStack({ minY, limitY, keyboard }) {
  const [stack, setStack] = useState([]), [pad, setPad] = useState(0), listRef = useRef(null), offset = useRef(0), pending = useRef(null);
  const patch = (d, id, next) => setStack((s) => (s[d]?.id === id ? s.map((l, i) => (i === d ? { ...l, ...next } : l)) : s));
  const follow = (from = 0) => stack.forEach((l, d) => { if (d >= from) l.again((a) => { const o = l.anchor; if (['x', 'y', 'width', 'height'].some((k) => Math.abs(a[k] - o[k]) > 0.5)) patch(d, l.id, { anchor: { ...o, ...a } }); }); });
  const shift = (s) => { const o = offset.current, p = Math.max(0, s - o); if (!p) return listRef.current?.scrollToOffset({ offset: o - s, animated: true }); pending.current = { from: o + p, to: o + p - s }; setPad((v) => v + p); };
  const lift = (l, h) => { if (!l || !h) return; const s = liftShift({ y: l.anchor.y, height: l.anchor.height, h, minY, limitY }); if (Math.abs(s) >= 1) shift(s); };
  // Once the padded foot is laid out (content size changes, or a frame later), hold the view still, then glide up to the lift.
  const settle = () => { const p = pending.current; if (!p) return; pending.current = null; listRef.current?.scrollToOffset({ offset: p.from, animated: false }); requestAnimationFrame(() => listRef.current?.scrollToOffset({ offset: p.to, animated: true })); };
  useLayoutEffect(() => { if (pending.current) requestAnimationFrame(settle); }, [pad]);
  useEffect(() => { follow(1); }, [stack.map((l) => l.anchor.y + ':' + l.anchor.height).join()]);
  useEffect(() => { lift(stack.at(-1), stack.at(-1)?.h); }, [keyboard, limitY]);
  useEffect(() => { if (!stack.length && pad) setPad(0); }, [stack.length]);
  return {
    stack, setStack, pad, listRef, follow, settle,
    open: (depth, id, anchor, again, incoming) => setStack((s) => [...s.slice(0, depth), { id, anchor, again, incoming, h: 0, ready: false }]),
    close: (depth = 0) => { Keyboard.dismiss(); setStack((s) => s.slice(0, depth)); },
    measured: (d, h) => { const l = stack[d]; if (!l || l.ready) return; patch(d, l.id, { h, ready: true }); lift(l, h); },
    onListScroll: (y) => { offset.current = y; if (stack.length) follow(0); },
  };
}
