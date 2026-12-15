// Coin lock: a locked ID cannot give coins to anyone (gifts, transfers,
// co-host seat). It can still receive gifts and withdraw.
// A host is locked from the moment it is approved, until an admin unlocks it.
// The same rule is `coinsLocked` in firestore.rules and
// `ProfileService.isCoinLocked` in the app: keep the three in step.

type Flags = object | null | undefined;

function fields(u: Flags): Record<string, unknown> {
  return (u ?? {}) as Record<string, unknown>;
}

export function isHostUser(u: Flags): boolean {
  const d = fields(u);
  return d.isHost === true || d.ishost === true || d.role === "host";
}

export function isCoinLocked(u: Flags): boolean {
  const d = fields(u);
  if (d.islock === true || d.isLock === true || d.isLocked === true) return true;
  return isHostUser(d) && d.islock !== false;
}

// Fields an admin writes to lock or unlock an ID. All three are written so an
// old flag left over from the app cannot keep an unlocked ID locked.
export function coinLockFields(locked: boolean) {
  return { islock: locked, isLock: locked, isLocked: locked };
}
