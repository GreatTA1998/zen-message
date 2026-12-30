/** The group members from the inbox's live listener, available to sending without another read. */
let current = null;

export function rememberInboxGroups(uid, groups) {
  const entry = { uid, groups };
  current = entry;
  return () => { if (current === entry) current = null; };
}

export function cachedGroupMembers(uid, groupId) {
  return current && current.uid === uid ? current.groups?.[groupId] : undefined;
}
