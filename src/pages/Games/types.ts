import { Timestamp } from "firebase/firestore";
import { firebaseConfig } from "../../lib/firebase";

export type RoomMode = "half" | "hd" | "full";

/** Firestore `games/{docId}` — read by the app, written by admins. */
export interface Game {
  id: string;
  gameId: string; // provider game ID (LeaderCC gameId)
  name: string; // display name
  title?: string; // second name from the provider list (e.g. Chinese title)
  iconUrl: string;
  fullUrl: string; // full-screen URL (home page)
  halfUrl: string; // half-screen URL (room bottom sheet)
  hdUrl: string; // HD half-screen URL (750:1044)
  ver?: number;
  enabled: boolean; // off = hidden everywhere
  isHot: boolean;
  isNew: boolean;
  showOnHome: boolean;
  showInRoom: boolean;
  roomMode: RoomMode;
  sortOrder: number;
  provider?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

/** Firestore `appSettings/game_settings` — readable by every signed-in app user. */
export interface GameSettings {
  homeEntryEnabled: boolean; // Games button on the home page top bar
  roomEntryEnabled: boolean; // Games button in audio / video live rooms
  defaultLang: string;
  winBannerEnabled: boolean; // app-wide banner for big game wins
  winBannerMin: number; // smallest win (coins) that gets a banner
}

/** Firestore `game_private/leadercc` — admin only, read by Cloud Functions. */
export interface ProviderConfig {
  secretKey: string;
  allowedIps: string[];
  tokenTtlHours: number;
  enabled: boolean;
  baseUrl?: string;
  gameListUrl?: string;
  testUid?: string;
  testToken?: string;
}

export const emptyGame: Omit<Game, "id"> = {
  gameId: "",
  name: "",
  title: "",
  iconUrl: "",
  fullUrl: "",
  halfUrl: "",
  hdUrl: "",
  ver: 1,
  enabled: true,
  isHot: false,
  isNew: false,
  showOnHome: true,
  showInRoom: true,
  roomMode: "half",
  sortOrder: 0,
  provider: "leadercc",
};

export const defaultCallbackBase = `https://us-central1-${firebaseConfig.projectId}.cloudfunctions.net/leadercc`;

export function normalizeGame(id: string, d: Record<string, unknown>): Game {
  const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
  const roomMode = s(d.roomMode);
  return {
    id,
    gameId: s(d.gameId),
    name: s(d.name),
    title: s(d.title),
    iconUrl: s(d.iconUrl),
    fullUrl: s(d.fullUrl),
    halfUrl: s(d.halfUrl),
    hdUrl: s(d.hdUrl),
    ver: Number(d.ver) || 0,
    enabled: d.enabled !== false,
    isHot: d.isHot === true,
    isNew: d.isNew === true,
    showOnHome: d.showOnHome !== false,
    showInRoom: d.showInRoom !== false,
    roomMode: roomMode === "hd" || roomMode === "full" ? roomMode : "half",
    sortOrder: Number(d.sortOrder) || 0,
    provider: s(d.provider) || "leadercc",
    createdAt: d.createdAt as Timestamp | undefined,
    updatedAt: d.updatedAt as Timestamp | undefined,
  };
}

export function randomKey(len = 32): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const arr = new Uint32Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => chars[n % chars.length]).join("");
}

export function randomHex(bytes = 24): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => n.toString(16).padStart(2, "0")).join("");
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
