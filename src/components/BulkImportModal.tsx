import { useMemo, useState } from "react";
import { collection, doc, serverTimestamp, writeBatch } from "firebase/firestore";
import { X, Upload, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "../lib/firebase";

/**
 * Bulk import of already-uploaded SVGA gifts / ID entries into the `store` collection.
 *
 * Paste a JSON array of items, or an object like `{ "gifts": [...], "entries": [...] }`.
 * Item fields: name, subCategory, price, tier, imageURL (+ iconURL, duration for gifts;
 * type for entries). Items whose imageURL already exists in this collection are skipped,
 * so running the same import twice never creates duplicates.
 */
type Kind = "Gift" | "IdEntry";

interface ImportItem {
  name: string;
  subCategory: string;
  price: number;
  tier?: "free" | "premium";
  imageURL: string;
  iconURL?: string;
  duration?: number;
  type?: string;
}

interface Props {
  isOpen: boolean;
  kind: Kind;
  existingImageUrls: string[];
  onClose: () => void;
  onDone?: () => void;
}

function parseItems(text: string, kind: Kind): ImportItem[] {
  const data = JSON.parse(text);
  const list = Array.isArray(data) ? data : kind === "Gift" ? data.gifts : data.entries;
  if (!Array.isArray(list)) throw new Error(`No ${kind === "Gift" ? "gifts" : "entries"} array found`);
  return list.map((raw: Record<string, unknown>, i: number) => {
    const item: ImportItem = {
      name: String(raw.name ?? "").trim(),
      subCategory: String(raw.subCategory ?? raw.category ?? "").trim(),
      price: Number(raw.price ?? 0),
      tier: raw.tier === "free" ? "free" : "premium",
      imageURL: String(raw.imageURL ?? "").trim(),
      iconURL: raw.iconURL ? String(raw.iconURL).trim() : undefined,
      duration: raw.duration != null ? Number(raw.duration) : undefined,
      type: raw.type ? String(raw.type) : undefined,
    };
    if (!item.name || !item.imageURL || !item.subCategory) {
      throw new Error(`Item ${i + 1}: name, subCategory and imageURL are required`);
    }
    if (item.tier === "premium" && !(item.price > 0)) {
      throw new Error(`Item ${i + 1} (${item.name}): premium items need a price above 0`);
    }
    return item;
  });
}

function toPayload(item: ImportItem, kind: Kind) {
  const isGif = item.imageURL.toLowerCase().includes(".gif");
  const format = isGif ? "gif" : "svga";
  const price = item.tier === "free" ? 0 : item.price;
  const base = {
    name: item.name,
    subCategory: item.subCategory,
    tier: item.tier,
    price,
    imageURL: item.imageURL,
    isActive: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (kind === "IdEntry") {
    return { ...base, category: "IdEntry", type: item.type || format };
  }
  return {
    ...base,
    category: "Gift",
    iconURL: item.iconURL || item.imageURL,
    soundURL: "",
    soundUrl: "",
    duration: item.duration && item.duration > 0 ? item.duration : isGif ? 4 : 10,
    format,
    animationType: format,
  };
}

export function BulkImportModal({ isOpen, kind, existingImageUrls, onClose, onDone }: Props) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const parsed = useMemo(() => {
    if (!text.trim()) return { items: [] as ImportItem[], error: "" };
    try {
      return { items: parseItems(text, kind), error: "" };
    } catch (e) {
      return { items: [] as ImportItem[], error: e instanceof Error ? e.message : "Invalid JSON" };
    }
  }, [text, kind]);

  const existing = useMemo(() => new Set(existingImageUrls), [existingImageUrls]);
  const fresh = parsed.items.filter((i) => !existing.has(i.imageURL));
  const skipped = parsed.items.length - fresh.length;

  if (!isOpen) return null;

  const runImport = async () => {
    if (!fresh.length) return;
    setBusy(true);
    const tid = toast.loading(`Importing ${fresh.length}...`);
    try {
      // Firestore batches hold at most 500 writes.
      for (let i = 0; i < fresh.length; i += 450) {
        const batch = writeBatch(db);
        for (const item of fresh.slice(i, i + 450)) {
          batch.set(doc(collection(db, "store")), toPayload(item, kind));
        }
        await batch.commit();
      }
      toast.success(`Imported ${fresh.length}${skipped ? `, skipped ${skipped} existing` : ""}`, { id: tid });
      setText("");
      onDone?.();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Import failed", { id: tid });
    } finally {
      setBusy(false);
    }
  };

  const label = kind === "Gift" ? "Gifts" : "ID Entries";

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-3xl bg-white dark:bg-gray-900 border dark:border-gray-800 shadow-2xl">
        <div className="flex items-center justify-between p-5 border-b dark:border-gray-800">
          <h2 className="text-lg font-bold dark:text-white">Bulk Import {label}</h2>
          <button onClick={onClose} aria-label="Close" className="p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 dark:text-white">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <textarea
            aria-label="Import JSON"
            placeholder='Paste JSON: [{"name":"...","subCategory":"...","price":100,"imageURL":"https://...svga"}] or {"gifts":[...],"entries":[...]}'
            className="w-full h-40 p-3 font-mono text-xs bg-gray-50 dark:bg-gray-800 dark:text-white rounded-2xl border outline-none focus:border-blue-500"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {parsed.error && <p className="text-sm text-red-500">{parsed.error}</p>}

          {parsed.items.length > 0 && (
            <>
              <p className="text-sm dark:text-gray-300">
                {fresh.length} new {label.toLowerCase()}
                {skipped > 0 && <span className="text-gray-500"> · {skipped} already exist (skipped)</span>}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {parsed.items.map((item) => {
                  const dup = existing.has(item.imageURL);
                  return (
                    <div
                      key={item.imageURL}
                      className={`flex items-center gap-3 p-2 rounded-xl border dark:border-gray-800 ${dup ? "opacity-40" : ""}`}
                    >
                      {item.iconURL ? (
                        <img src={item.iconURL} alt="" className="w-10 h-10 rounded-lg object-cover" />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-gray-100 dark:bg-gray-800" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold truncate dark:text-white">{item.name}</p>
                        <p className="text-xs text-gray-500">
                          {item.subCategory} · {item.tier === "free" ? "Free" : `${item.price.toLocaleString()} coins`}
                          {item.duration ? ` · ${item.duration}s` : ""}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="flex justify-end gap-3 p-5 border-t dark:border-gray-800">
          <button onClick={onClose} className="px-5 py-2.5 rounded-xl text-sm font-bold border dark:border-gray-800 dark:text-white">
            Cancel
          </button>
          <button
            onClick={runImport}
            disabled={busy || fresh.length === 0}
            className="px-5 py-2.5 rounded-xl text-sm font-bold bg-blue-600 text-white disabled:opacity-40 flex items-center gap-2"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
            Import {fresh.length || ""} {label}
          </button>
        </div>
      </div>
    </div>
  );
}
