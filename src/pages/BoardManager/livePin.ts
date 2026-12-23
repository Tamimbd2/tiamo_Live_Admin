import { get, ref, update } from "firebase/database";
import { rtdb } from "../../lib/firebase";
import toast from "react-hot-toast";

export interface PinSearchableLive {
  id: string;
  roomName?: string;
  title?: string;
  hostName?: string;
  hostDisplayId?: string;
  hostId?: string;
  participantCount?: number;
  isPinned?: boolean;
  pinnedAt?: number;
  isOfficialLive?: boolean;
  officialLiveAt?: number;
}

export async function toggleLivePin(
  mode: "audio" | "video",
  roomId: string,
  currentlyPinned: boolean,
): Promise<boolean> {
  const streamPath =
    mode === "audio" ? `rooms/${roomId}` : `live_streams/${roomId}`;
  const nextPinned = !currentlyPinned;
  await update(ref(rtdb, streamPath), {
    isPinned: nextPinned,
    pinnedAt: nextPinned ? Date.now() : null,
  });
  toast.success(
    nextPinned ? "Live pinned to the top!" : "Live unpinned from top",
  );
  return nextPinned;
}

export async function toggleOfficialLive(
  mode: "audio" | "video",
  roomId: string,
  currentlyOfficial: boolean,
): Promise<boolean> {
  const streamPath =
    mode === "audio" ? `rooms/${roomId}` : `live_streams/${roomId}`;
  const nextOfficial = !currentlyOfficial;
  await update(ref(rtdb, streamPath), {
    isOfficialLive: nextOfficial,
    officialLiveAt: nextOfficial ? Date.now() : null,
  });
  toast.success(
    nextOfficial
      ? "Marked as Official Live — new lives locked until it ends!"
      : "Official Live turned off — everyone can start lives now",
  );
  return nextOfficial;
}

export async function closeLiveWithNote(
  mode: "audio" | "video",
  roomId: string,
  note: string,
): Promise<void> {
  const streamPath =
    mode === "audio" ? `rooms/${roomId}` : `live_streams/${roomId}`;
  const finalNote = note.trim() || "This live has been closed by Admin.";
  await update(ref(rtdb, streamPath), {
    isActive: false,
    isOfficialLive: false,
    officialLiveAt: null,
    isPinned: false,
    pinnedAt: null,
    endedBy: "admin",
    endReason: "admin_closed",
    adminCloseNote: finalNote,
    endedAt: Date.now(),
  });
  toast.success("Live closed and note sent to room");
}

export async function closeAllNonOfficialLives(note: string): Promise<number> {
  const finalNote =
    note.trim() || "Closed by Admin while an Official Live is running.";
  const now = Date.now();
  const [roomsSnap, streamsSnap] = await Promise.all([
    get(ref(rtdb, "rooms")),
    get(ref(rtdb, "live_streams")),
  ]);

  const updates: Record<string, unknown> = {};
  let count = 0;

  const collect = (
    snapVal: Record<string, Record<string, unknown>> | null,
    prefix: "rooms" | "live_streams",
  ) => {
    if (!snapVal) return;
    for (const [id, data] of Object.entries(snapVal)) {
      if (!data || data.isActive !== true) continue;
      if (data.isOfficialLive === true) continue;
      count += 1;
      updates[`${prefix}/${id}/isActive`] = false;
      updates[`${prefix}/${id}/isOfficialLive`] = false;
      updates[`${prefix}/${id}/officialLiveAt`] = null;
      updates[`${prefix}/${id}/isPinned`] = false;
      updates[`${prefix}/${id}/pinnedAt`] = null;
      updates[`${prefix}/${id}/endedBy`] = "admin";
      updates[`${prefix}/${id}/endReason`] = "admin_closed";
      updates[`${prefix}/${id}/adminCloseNote`] = finalNote;
      updates[`${prefix}/${id}/endedAt`] = now;
    }
  };

  collect(
    roomsSnap.val() as Record<string, Record<string, unknown>> | null,
    "rooms",
  );
  collect(
    streamsSnap.val() as Record<string, Record<string, unknown>> | null,
    "live_streams",
  );

  if (count === 0) {
    toast("No other active non-official lives to close");
    return 0;
  }

  await update(ref(rtdb), updates);
  toast.success(`Closed ${count} non-official live${count > 1 ? "s" : ""}`);
  return count;
}

export function sortLivesWithPinnedFirst<T extends PinSearchableLive>(
  items: T[],
): T[] {
  return [...items].sort((a, b) => {
    const aOfficial = a.isOfficialLive === true;
    const bOfficial = b.isOfficialLive === true;
    if (aOfficial !== bOfficial) return aOfficial ? -1 : 1;

    const aPinned = a.isPinned === true;
    const bPinned = b.isPinned === true;
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    if (aPinned && bPinned) {
      const diff = (Number(b.pinnedAt) || 0) - (Number(a.pinnedAt) || 0);
      if (diff !== 0) return diff;
    }
    return (Number(b.participantCount) || 0) - (Number(a.participantCount) || 0);
  });
}

export function matchesLiveSearch(
  item: PinSearchableLive,
  searchTerm: string,
): boolean {
  const q = searchTerm.trim().toLowerCase();
  if (!q) return true;
  return [
    item.roomName,
    item.title,
    item.hostName,
    item.hostDisplayId,
    item.hostId,
    item.id,
  ].some((val) => (val || "").toLowerCase().includes(q));
}
