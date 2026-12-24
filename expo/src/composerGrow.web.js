import { useLayoutEffect, useState } from 'react';
/** Web shim: a <textarea> never grows by itself (unlike the native multiline input), so size it to its content; the shared maxHeight cap still applies. */
export function useComposerGrow(ref, value) {
  const [height, setHeight] = useState();
  useLayoutEffect(() => {
    const node = ref.current, prev = node.style.height;
    node.style.height = 'auto';
    const next = node.scrollHeight + node.offsetHeight - node.clientHeight;
    node.style.height = prev;
    setHeight(next);
  }, [ref, value]);
  return height;
}
