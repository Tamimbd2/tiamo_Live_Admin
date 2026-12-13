import { useState, useEffect } from "react";
import { Link } from "react-router";
import { db } from "../../lib/firebase";
import {
  collection,
  onSnapshot,
  doc,
  deleteDoc,
  query,
  Timestamp,
  where,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";
import { Plus, Loader2, Palette, ShoppingBag, ImagePlus, Save } from "lucide-react";
import toast from "react-hot-toast";
import ThemeCard from "./SkinCard";
import ThemeModal from "./SkinModal";

export interface RoomTheme {
  id: string;
  imageURL: string;
  name: string;
  category: string;
  createdAt?: Timestamp;
  subCategory?: string;
  tier?: "free" | "premium";
  price?: number;
}

export default function RoomSkinManager() {
  const [themes, setThemes] = useState<RoomTheme[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTheme, setEditingTheme] = useState<RoomTheme | null>(null);
  const [tierFilter, setTierFilter] = useState("All");

  // Custom Room Theme (Gallery Upload) dynamic pricing (7, 14, 30 days)
  const [customEnabled, setCustomEnabled] = useState(true);
  const [price7Days, setPrice7Days] = useState<string>("5000");
  const [price14Days, setPrice14Days] = useState<string>("9000");
  const [price30Days, setPrice30Days] = useState<string>("15000");
  const [savingCustomPricing, setSavingCustomPricing] = useState(false);

  useEffect(() => {
    const q = query(collection(db, "store"), where("category", "==", "RoomSkin"));
    const unsubscribe = onSnapshot(q, (snap) => {
      const data = snap.docs.map((d) => ({ id: d.id, ...d.data() } as RoomTheme));
      const sortedData = [...data].sort((a, b) => {
        const dateA = a.createdAt ? a.createdAt.toMillis() : 0;
        const dateB = b.createdAt ? b.createdAt.toMillis() : 0;
        return dateB - dateA;
      });
      setThemes(sortedData);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsubConfig = onSnapshot(doc(db, "appSettings", "custom_room_theme"), (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        setCustomEnabled(data.enabled !== false);
        setPrice7Days(String(data.price7Days ?? 0));
        setPrice14Days(String(data.price14Days ?? 0));
        setPrice30Days(String(data.price30Days ?? 0));
      }
    });
    return () => unsubConfig();
  }, []);

  const handleSaveCustomPricing = async () => {
    const p7 = Math.max(0, Math.floor(Number(price7Days) || 0));
    const p14 = Math.max(0, Math.floor(Number(price14Days) || 0));
    const p30 = Math.max(0, Math.floor(Number(price30Days) || 0));

    if (customEnabled && p7 === 0 && p14 === 0 && p30 === 0) {
      toast.error("Set at least one positive coin price for 7, 14, or 30 days");
      return;
    }

    setSavingCustomPricing(true);
    const tid = toast.loading("Saving custom theme pricing...");
    try {
      await setDoc(
        doc(db, "appSettings", "custom_room_theme"),
        {
          enabled: customEnabled,
          price7Days: p7,
          price14Days: p14,
          price30Days: p30,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      toast.success("Custom Room Theme pricing saved!", { id: tid });
    } catch (err) {
      console.error(err);
      toast.error("Failed to save pricing", { id: tid });
    } finally {
      setSavingCustomPricing(false);
    }
  };

  const filtered = themes.filter((i) =>
    tierFilter === "All" || i.tier === tierFilter
  );

  const totalCount = themes.length;
  const freeCount = themes.filter((i) => i.tier === "free" || !i.tier).length;
  const premiumCount = themes.filter((i) => i.tier === "premium").length;

  const handleDelete = async (id: string) => {
    toast((t) => (
      <div className="flex flex-col gap-3 min-w-[220px]">
        <p className="text-sm font-bold leading-tight">Delete this skin permanently?</p>
        <div className="flex gap-2">
          <button
            onClick={async () => {
              toast.dismiss(t.id);
              const loadingId = toast.loading("Deleting...");
              try {
                await deleteDoc(doc(db, "store", id));
                toast.success("Skin deleted", { id: loadingId });
              } catch {
                toast.error("Delete failed", { id: loadingId });
              }
            }}
            className="bg-red-500 text-white px-4 py-2 rounded-xl text-xs font-bold transition-transform active:scale-95"
          >
            Delete
          </button>
          <button
            onClick={() => toast.dismiss(t.id)}
            className="bg-gray-200 text-black px-4 py-2 rounded-xl text-xs font-bold transition-transform active:scale-95"
          >
            Cancel
          </button>
        </div>
      </div>
    ), { duration: 6000, position: "top-right" });
  };

  const openEdit = (theme: RoomTheme) => {
    setEditingTheme(theme);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingTheme(null);
  };

  return (
    <div className="min-h-screen">
      <div className="flex flex-row justify-between items-center gap-4 my-10">
        <div>
          <h1 className="text-2xl font-bold dark:text-white text-black flex items-center gap-2">
            <Palette className="text-blue-500" /> Room Skins
          </h1>
          <p className="text-gray-500 text-sm mt-1">Vertical mobile backgrounds</p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            to="/room-skin-purchase"
            className="flex items-center border rounded-2xl px-4 py-3 dark:text-white justify-center dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-900 transition-all font-bold text-sm shadow-sm active:scale-95 gap-2"
          >
            <ShoppingBag size={18} className="text-yellow-500" />
            <span className="hidden sm:inline">Manual Room Skin</span>
          </Link>
          <button
            onClick={() => setIsModalOpen(true)}
            className="flex items-center border rounded-2xl px-4 py-3 dark:text-white justify-center dark:border-gray-800 bg-blue-600 text-white border-blue-600 hover:bg-blue-700 transition-all font-bold text-sm shadow-md shadow-blue-500/20 active:scale-95 gap-2"
          >
            <Plus size={20} /> <span className="hidden sm:inline">Add New Skin</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4 mb-8">
        <div className="bg-white dark:bg-gray-900 border dark:border-gray-800 rounded-2xl p-4">
          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Total</p>
          <p className="text-3xl font-bold dark:text-white mt-1">{totalCount}</p>
        </div>
        <div className="bg-white dark:bg-gray-900 border dark:border-gray-800 rounded-2xl p-4">
          <p className="text-xs font-bold text-green-500 uppercase tracking-wider">Free</p>
          <p className="text-3xl font-bold dark:text-white mt-1">{freeCount}</p>
        </div>
        <div className="bg-white dark:bg-gray-900 border dark:border-gray-800 rounded-2xl p-4">
          <p className="text-xs font-bold text-yellow-500 uppercase tracking-wider">Premium</p>
          <p className="text-3xl font-bold dark:text-white mt-1">{premiumCount}</p>
        </div>
      </div>

      {/* Custom Gallery Theme Pass Settings (7 / 14 / 30 Days) */}
      <div className="bg-white dark:bg-gray-900 border dark:border-gray-800 rounded-2xl p-5 mb-8 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-pink-500/10 text-pink-500">
              <ImagePlus size={22} />
            </div>
            <div>
              <h2 className="text-base font-bold dark:text-white text-black">
                Custom Room Theme (Gallery Upload)
              </h2>
              <p className="text-xs text-gray-500">
                Set coin prices for 7, 14 &amp; 30 days so users can unlock and upload any photo from their phone gallery as room theme. Set 0 to hide a duration.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={customEnabled}
              onChange={(e) => setCustomEnabled(e.target.checked)}
              className="w-4 h-4 accent-pink-600 rounded cursor-pointer"
            />
            <span className="text-sm font-semibold dark:text-white text-gray-800">
              {customEnabled ? "Enabled" : "Disabled"}
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
          <div>
            <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">
              7 Days (Coins)
            </label>
            <input
              type="number"
              min="0"
              value={price7Days}
              onChange={(e) => setPrice7Days(e.target.value)}
              placeholder="e.g. 5000"
              className="w-full px-4 py-2.5 rounded-xl border dark:border-gray-800 bg-gray-50 dark:bg-black/40 dark:text-white font-bold text-sm outline-none focus:ring-2 ring-pink-500/30"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">
              14 Days (Coins)
            </label>
            <input
              type="number"
              min="0"
              value={price14Days}
              onChange={(e) => setPrice14Days(e.target.value)}
              placeholder="e.g. 9000"
              className="w-full px-4 py-2.5 rounded-xl border dark:border-gray-800 bg-gray-50 dark:bg-black/40 dark:text-white font-bold text-sm outline-none focus:ring-2 ring-pink-500/30"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">
              30 Days (Coins)
            </label>
            <input
              type="number"
              min="0"
              value={price30Days}
              onChange={(e) => setPrice30Days(e.target.value)}
              placeholder="e.g. 15000"
              className="w-full px-4 py-2.5 rounded-xl border dark:border-gray-800 bg-gray-50 dark:bg-black/40 dark:text-white font-bold text-sm outline-none focus:ring-2 ring-pink-500/30"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            onClick={handleSaveCustomPricing}
            disabled={savingCustomPricing}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 disabled:opacity-60 text-white font-bold text-sm transition-all active:scale-95 shadow-sm"
          >
            {savingCustomPricing ? (
              <Loader2 className="animate-spin" size={16} />
            ) : (
              <Save size={16} />
            )}
            <span>Save Custom Pricing</span>
          </button>
        </div>
      </div>

      <div className="flex gap-3 mb-6">
        <select
          value={tierFilter}
          onChange={(e) => setTierFilter(e.target.value)}
          className="px-4 py-2 rounded-xl border dark:border-gray-800 bg-white dark:bg-gray-900 dark:text-white text-sm font-semibold outline-none focus:ring-2 ring-blue-950"
        >
          <option value="All">All tiers</option>
          <option value="free">Free</option>
          <option value="premium">Premium</option>
        </select>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="animate-spin text-gray-400" size={40} />
        </div>
      ) : (
        <div className="md:flex md:flex-wrap grid grid-cols-2 pt-5 gap-8 justify-center">
          {filtered.map((theme) => (
            <ThemeCard
              key={theme.id}
              theme={theme}
              onEdit={() => openEdit(theme)}
              onDelete={() => handleDelete(theme.id)}
            />
          ))}
        </div>
      )}

      {isModalOpen && (
        <ThemeModal
          isOpen={isModalOpen}
          onClose={closeModal}
          editingTheme={editingTheme}
        />
      )}
    </div>
  );
}
