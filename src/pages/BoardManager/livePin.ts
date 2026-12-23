import { ref, update } from "firebase/database";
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

export function sortLivesWithPinnedFirst<T extends PinSearchableLive>(
  items: T[],
): T[] {
  return [...items].sort((a, b) => {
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
