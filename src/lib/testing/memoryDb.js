/** Minimal admin-shaped Firestore (no emulator required). */
export function memoryDb(seed = {}) {
  const docs = new Map(Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]));
  const snap = (path) => ({ exists: docs.has(path), id: path.split('/').pop(), data: () => (docs.has(path) ? structuredClone(docs.get(path)) : undefined) });
  const match = (path, field, op, value) => {
    const d = docs.get(path); if (!d) return false;
    const v = d[field];
    if (op === 'array-contains') return Array.isArray(v) && v.includes(value);
    if (op === '>') return typeof v === 'number' && v > value;
    return op === '==' ? v === value || (value === null && v == null) : op === '<=' && typeof v === 'number' && v <= value;
  };
  const kids = (path) => {
    const p = `${path}/`;
    return [...docs.keys()].filter((k) => k.startsWith(p) && !k.slice(p.length).includes('/'));
  };
  return {
    docs,
    doc(path) {
      return {
        path,
        get: async () => snap(path),
        set: async (data, opts) => { docs.set(path, opts?.merge ? { ...(docs.get(path) || {}), ...structuredClone(data) } : structuredClone(data)); },
        update: async (data) => { if (!docs.has(path)) throw Object.assign(new Error('not-found'), { code: 'not-found' }); docs.set(path, { ...docs.get(path), ...structuredClone(data) }); },
        delete: async () => { docs.delete(path); },
      };
    },
    collection(path) {
      return {
        where(field, op, value) {
          const hits = (fs) => kids(path).filter((k) => fs.every(([f, o, v]) => match(k, f, o, v)));
          const q = (fs) => ({ where: (f, o, v) => q([...fs, [f, o, v]]), orderBy: () => q(fs), get: async () => ({ docs: hits(fs).map(snap) }), count: () => ({ get: async () => ({ data: () => ({ count: hits(fs).length }) }) }) });
          return q([[field, op, value]]);
        },
        get: async () => ({ docs: kids(path).map(snap) }),
      };
    },
    runTransaction: async (fn) => fn({ get: (r) => r.get(), set: (r, d, o) => r.set(d, o), update: (r, d) => r.update(d), delete: (r) => r.delete() }),
  };
}

