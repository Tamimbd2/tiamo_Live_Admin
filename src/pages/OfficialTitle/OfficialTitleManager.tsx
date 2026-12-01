import { useState, useEffect, useMemo } from "react";
import {
  collection,
  onSnapshot,
  doc,
  updateDoc,
  query,
  orderBy,
  serverTimestamp,
  deleteField,
} from "firebase/firestore";
import { db } from "../../lib/firebase";
import {
  Award,
  Search,
  UserPlus,
  Trash2,
  Pencil,
  User as UserIcon,
  Loader2,
  X,
  Crown,
  Briefcase,
  ShieldCheck,
  MessageCircle,
  ArrowLeft,
} from "lucide-react";
import toast from "react-hot-toast";

/**
 * Official titles shown on a user's profile bottom sheet in the app.
 * Stored on users/{uid}: officialTitle ("owner" | "manager" | "admin") and,
 * optionally, officialWhatsapp (digits with country code). The app shows the
 * title as the profile badge and, when a number is set, a WhatsApp button.
 * These fields are display-only: they never change the user's `role`.
 */
type TitleKey = "owner" | "manager" | "admin";

const TITLES: Record<
  TitleKey,
  { label: string; hint: string; icon: typeof Crown; badge: string; ring: string }
> = {
  owner: {
    label: "App Owner",
    hint: "Gold badge",
    icon: Crown,
    badge: "bg-gradient-to-r from-yellow-400 via-amber-500 to-orange-500 text-white",
    ring: "ring-amber-500",
  },
  manager: {
    label: "Manager",
    hint: "Green badge",
    icon: Briefcase,
    badge: "bg-gradient-to-r from-teal-600 to-emerald-400 text-white",
    ring: "ring-emerald-500",
  },
  admin: {
    label: "Admin",
    hint: "Red badge",
    icon: ShieldCheck,
    badge: "bg-gradient-to-r from-rose-600 to-pink-500 text-white",
    ring: "ring-rose-500",
  },
};

const TITLE_KEYS = Object.keys(TITLES) as TitleKey[];

interface UserItem {
  id: string;
  displayId?: string | number;
  userId?: string | number;
  displayName?: string;
  fullName?: string;
  name?: string;
  email?: string;
  photoUrl?: string;
  photo?: string;
  avatar?: string;
  officialTitle?: string;
  officialWhatsapp?: string;
  officialTitleAssignedAt?: unknown;
  [key: string]: unknown;
}

const nameOf = (u: UserItem) => u.displayName || u.fullName || u.name || "Unknown User";
const idOf = (u: UserItem) => String(u.displayId ?? u.userId ?? u.id);
const photoOf = (u: UserItem) => u.photoUrl || u.photo || u.avatar;
const isTitle = (t: unknown): t is TitleKey => typeof t === "string" && t in TITLES;

/** Keeps digits only; a leading "+" or "00" is dropped (wa.me wants bare digits). */
const cleanNumber = (raw: string) => raw.replace(/[^\d]/g, "").replace(/^00/, "");

function Avatar({ u, size = 44 }: { u: UserItem; size?: number }) {
  const src = photoOf(u);
  return src ? (
    <img
      src={src}
      alt=""
      style={{ width: size, height: size }}
      className="rounded-full object-cover border border-gray-200 dark:border-gray-700 shrink-0"
    />
  ) : (
    <div
      style={{ width: size, height: size }}
      className="rounded-full bg-purple-100 dark:bg-purple-950/40 flex items-center justify-center text-purple-500 shrink-0"
    >
      <UserIcon size={size * 0.45} />
    </div>
  );
}

function TitleBadge({ title }: { title: TitleKey }) {
  const t = TITLES[title];
  const Icon = t.icon;
  return (
    <span
      className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 w-fit shadow-sm ${t.badge}`}
    >
      <Icon size={12} />
      {t.label}
    </span>
  );
}

export default function OfficialTitleManager() {
  const [users, setUsers] = useState<UserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableSearch, setTableSearch] = useState("");

  // Assign / edit modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [selectedUser, setSelectedUser] = useState<UserItem | null>(null);
  const [title, setTitle] = useState<TitleKey>("admin");
  const [whatsappOn, setWhatsappOn] = useState(false);
  const [whatsapp, setWhatsapp] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  // Remove confirmation
  const [userToRemove, setUserToRemove] = useState<UserItem | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);

  useEffect(() => {
    setLoading(true);
    const q = query(collection(db, "users"), orderBy("createdAt", "desc"));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setUsers(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as UserItem[]);
        setLoading(false);
      },
      (error) => {
        console.error("Error fetching users for official titles:", error);
        toast.error("Failed to load users");
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, []);

  const titledUsers = useMemo(
    () => users.filter((u) => isTitle(u.officialTitle)),
    [users]
  );

  const counts = useMemo(() => {
    const c: Record<TitleKey, number> = { owner: 0, manager: 0, admin: 0 };
    titledUsers.forEach((u) => c[u.officialTitle as TitleKey]++);
    return c;
  }, [titledUsers]);

  const matches = (u: UserItem, q: string) =>
    idOf(u).toLowerCase().includes(q) ||
    nameOf(u).toLowerCase().includes(q) ||
    String(u.email || "").toLowerCase().includes(q) ||
    u.id.toLowerCase().includes(q);

  const filteredTitled = useMemo(() => {
    const q = tableSearch.toLowerCase().trim();
    return q ? titledUsers.filter((u) => matches(u, q)) : titledUsers;
  }, [titledUsers, tableSearch]);

  const modalResults = useMemo(() => {
    const q = userSearchQuery.toLowerCase().trim();
    if (!q) return users.slice(0, 30);
    // An exact ID match goes first.
    const found = users.filter((u) => matches(u, q));
    found.sort((a, b) => Number(idOf(b) === q) - Number(idOf(a) === q));
    return found.slice(0, 50);
  }, [users, userSearchQuery]);

  const openAssign = () => {
    setSelectedUser(null);
    setUserSearchQuery("");
    setTitle("admin");
    setWhatsappOn(false);
    setWhatsapp("");
    setIsModalOpen(true);
  };

  const pickUser = (u: UserItem) => {
    setSelectedUser(u);
    setTitle(isTitle(u.officialTitle) ? u.officialTitle : "admin");
    setWhatsappOn(!!u.officialWhatsapp);
    setWhatsapp(u.officialWhatsapp || "");
  };

  const openEdit = (u: UserItem) => {
    pickUser(u);
    setUserSearchQuery("");
    setIsModalOpen(true);
  };

  const closeModal = () => {
    if (isSaving) return;
    setIsModalOpen(false);
  };

  const handleSave = async () => {
    if (!selectedUser) return;
    const number = cleanNumber(whatsapp);
    if (whatsappOn && number.length < 8) {
      toast.error("Enter a valid WhatsApp number with country code (e.g. 8801XXXXXXXXX)");
      return;
    }

    setIsSaving(true);
    const tid = toast.loading(`Saving ${TITLES[title].label} for ${nameOf(selectedUser)}...`);
    try {
      await updateDoc(doc(db, "users", selectedUser.id), {
        officialTitle: title,
        officialWhatsapp: whatsappOn ? number : deleteField(),
        officialTitleAssignedAt: selectedUser.officialTitleAssignedAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      toast.success(`${nameOf(selectedUser)} is now ${TITLES[title].label}`, { id: tid });
      setIsModalOpen(false);
    } catch (e) {
      console.error("Failed to save official title:", e);
      toast.error(e instanceof Error ? e.message : "Failed to save", { id: tid });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!userToRemove) return;
    setIsRemoving(true);
    const tid = toast.loading(`Removing title from ${nameOf(userToRemove)}...`);
    try {
      await updateDoc(doc(db, "users", userToRemove.id), {
        officialTitle: deleteField(),
        officialWhatsapp: deleteField(),
        officialTitleAssignedAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
      toast.success("Title removed", { id: tid });
      setUserToRemove(null);
    } catch (e) {
      console.error("Failed to remove official title:", e);
      toast.error(e instanceof Error ? e.message : "Failed to remove", { id: tid });
    } finally {
      setIsRemoving(false);
    }
  };

  const formatDate = (v: unknown) => {
    if (!v) return "N/A";
    try {
      const d =
        typeof (v as { toDate?: unknown }).toDate === "function"
          ? (v as { toDate: () => Date }).toDate()
          : new Date(v as string | number);
      if (isNaN(d.getTime())) return "N/A";
      return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    } catch {
      return "N/A";
    }
  };

  return (
    <div className="min-h-screen mt-5 pb-16">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-purple-500/10 border border-purple-500/20 rounded-2xl text-purple-500 shadow-sm">
            <Award size={32} />
          </div>
          <div>
            <h1 className="md:text-3xl text-2xl font-black dark:text-white">Official Titles</h1>
            <p className="text-gray-500 text-xs font-bold uppercase tracking-wider mt-0.5">
              App Owner · Manager · Admin badges on the user's profile
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openAssign}
          className="px-6 py-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 bg-purple-600 hover:bg-purple-700 text-white shadow-lg shadow-purple-600/25 transition-all active:scale-95 self-start md:self-auto"
        >
          <UserPlus size={20} strokeWidth={2.5} />
          Assign Title
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 mb-8">
        {TITLE_KEYS.map((k) => {
          const t = TITLES[k];
          const Icon = t.icon;
          return (
            <div
              key={k}
              className="p-6 rounded-3xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-sm"
            >
              <div className="flex justify-between items-center mb-2">
                <span className="text-xs font-black text-gray-400 uppercase tracking-wider">{t.label}</span>
                <span className={`p-1.5 rounded-xl ${t.badge}`}>
                  <Icon size={16} />
                </span>
              </div>
              <h2 className="text-3xl font-black dark:text-white">{counts[k]}</h2>
              <p className="text-[11px] text-gray-500 mt-1 font-medium">{t.hint} on the profile sheet</p>
            </div>
          );
        })}
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-gray-900 rounded-[2.5rem] border border-gray-200 dark:border-gray-800 shadow-xl overflow-hidden">
        <div className="p-6 border-b border-gray-100 dark:border-gray-800 flex flex-col sm:flex-row justify-between items-center gap-4">
          <div className="relative w-full sm:w-96">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
            <input
              type="text"
              placeholder="Search by ID, Name or Email..."
              className="w-full pl-12 pr-10 py-3 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-gray-800/60 outline-none focus:ring-2 ring-purple-500 text-sm font-medium dark:text-white transition-all"
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
            />
            {tableSearch && (
              <button
                type="button"
                onClick={() => setTableSearch("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
              >
                <X size={16} />
              </button>
            )}
          </div>
          <div className="text-xs font-bold text-gray-400">
            Showing <span className="text-black dark:text-white font-extrabold">{filteredTitled.length}</span> of{" "}
            {titledUsers.length}
          </div>
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-32 text-gray-400 gap-3">
            <Loader2 className="animate-spin text-purple-500" size={40} />
            <span className="text-xs font-bold uppercase tracking-wider">Loading...</span>
          </div>
        ) : filteredTitled.length === 0 ? (
          <div className="text-center py-32 p-6">
            <Award className="mx-auto text-gray-300 dark:text-gray-700 mb-3" size={48} />
            <h3 className="text-base font-bold dark:text-white text-gray-800">No titled users</h3>
            <p className="text-xs text-gray-400 mt-1 max-w-sm mx-auto">
              {tableSearch
                ? "No titled user matches your search."
                : "Click 'Assign Title' to search a user by ID and give them a title."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/20 text-[11px] font-black uppercase tracking-wider text-gray-400">
                  <th className="py-4 px-6">User</th>
                  <th className="py-4 px-6">User ID</th>
                  <th className="py-4 px-6">Title</th>
                  <th className="py-4 px-6">WhatsApp</th>
                  <th className="py-4 px-6">Assigned</th>
                  <th className="py-4 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800/60 text-sm">
                {filteredTitled.map((u) => (
                  <tr key={u.id} className="hover:bg-gray-50/60 dark:hover:bg-gray-800/40 transition-colors">
                    <td className="py-4 px-6">
                      <div className="flex items-center gap-3">
                        <Avatar u={u} />
                        <div className="min-w-0">
                          <h4 className="font-bold text-sm dark:text-white text-gray-900 truncate">{nameOf(u)}</h4>
                          <p className="text-xs text-gray-400 truncate">{u.email || "No email"}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-6">
                      <span className="font-mono font-bold text-xs px-2.5 py-1 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-gray-700">
                        {idOf(u)}
                      </span>
                    </td>
                    <td className="py-4 px-6">
                      <TitleBadge title={u.officialTitle as TitleKey} />
                    </td>
                    <td className="py-4 px-6">
                      {u.officialWhatsapp ? (
                        <a
                          href={`https://wa.me/${u.officialWhatsapp}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-green-600 dark:text-green-400 hover:underline"
                        >
                          <MessageCircle size={14} />+{u.officialWhatsapp}
                        </a>
                      ) : (
                        <span className="text-xs text-gray-400">Off</span>
                      )}
                    </td>
                    <td className="py-4 px-6">
                      <span className="text-xs text-gray-500 font-medium">
                        {formatDate(u.officialTitleAssignedAt)}
                      </span>
                    </td>
                    <td className="py-4 px-6">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          title="Edit"
                          className="p-2.5 rounded-xl border border-purple-200 dark:border-purple-900/50 hover:bg-purple-50 dark:hover:bg-purple-950/30 text-purple-500 transition-all"
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setUserToRemove(u)}
                          title="Remove title"
                          className="p-2.5 rounded-xl border border-red-200 dark:border-red-900/50 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-500 transition-all"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL: ASSIGN / EDIT */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md lg:pl-64 dark:bg-black/80 bg-black/40">
          <div className="absolute inset-0" onClick={closeModal} />
          <div className="relative w-full max-w-2xl rounded-[2.5rem] border bg-white dark:bg-gray-900 border-gray-100 dark:border-gray-800 shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
            <div className="p-6 border-b border-gray-100 dark:border-gray-800 flex justify-between items-center bg-gray-50/50 dark:bg-gray-900/50">
              <div className="flex items-center gap-3">
                {selectedUser && (
                  <button
                    type="button"
                    onClick={() => setSelectedUser(null)}
                    title="Pick another user"
                    className="p-2 rounded-full text-gray-400 hover:text-purple-500 hover:bg-gray-100 dark:hover:bg-gray-800"
                  >
                    <ArrowLeft size={20} />
                  </button>
                )}
                <div className="p-2.5 rounded-2xl bg-purple-500/10 text-purple-500">
                  <Award size={24} />
                </div>
                <div>
                  <h2 className="text-xl font-black dark:text-white">
                    {selectedUser ? "Set Title" : "Find User"}
                  </h2>
                  <p className="text-xs text-gray-500 font-medium">
                    {selectedUser
                      ? "Choose a title and, optionally, a WhatsApp number."
                      : "Search by user ID or name, then pick the user."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="p-2 rounded-full text-gray-400 hover:text-red-500 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              {!selectedUser ? (
                <>
                  <div className="relative">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                    <input
                      type="text"
                      placeholder="User ID (e.g. 100001) or Name..."
                      className="w-full pl-12 pr-10 py-3.5 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 outline-none focus:ring-2 ring-purple-500 font-medium text-sm dark:text-white"
                      value={userSearchQuery}
                      onChange={(e) => setUserSearchQuery(e.target.value)}
                      autoFocus
                    />
                    {userSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setUserSearchQuery("")}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>

                  {modalResults.length === 0 ? (
                    <div className="p-8 text-center border-2 border-dashed border-gray-200 dark:border-gray-800 rounded-2xl">
                      <p className="text-xs font-bold text-gray-400">No user found</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 max-h-80 overflow-y-auto pr-1">
                      {modalResults.map((u) => (
                        <button
                          type="button"
                          key={u.id}
                          onClick={() => pickUser(u)}
                          className="p-3.5 rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/30 hover:border-purple-500 transition-all flex items-center justify-between gap-3 text-left"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar u={u} />
                            <div className="min-w-0">
                              <h4 className="font-bold text-sm dark:text-white truncate">{nameOf(u)}</h4>
                              <p className="text-xs text-gray-500 font-mono font-medium">ID: {idOf(u)}</p>
                            </div>
                          </div>
                          {isTitle(u.officialTitle) ? (
                            <TitleBadge title={u.officialTitle} />
                          ) : (
                            <span className="px-3 py-1.5 rounded-xl bg-purple-600 text-white font-extrabold text-xs shrink-0">
                              Select
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <>
                  {/* Selected user */}
                  <div className="p-4 rounded-2xl border border-purple-200 dark:border-purple-900/50 bg-purple-50/60 dark:bg-purple-950/20 flex items-center gap-3">
                    <Avatar u={selectedUser} size={52} />
                    <div className="min-w-0">
                      <h4 className="font-black text-base dark:text-white truncate">{nameOf(selectedUser)}</h4>
                      <p className="text-xs text-gray-500 font-mono font-medium">ID: {idOf(selectedUser)}</p>
                    </div>
                  </div>

                  {/* Title choice */}
                  <div className="space-y-2">
                    <label className="text-[11px] font-black uppercase text-gray-400 tracking-wider">Title</label>
                    <div className="grid grid-cols-3 gap-3">
                      {TITLE_KEYS.map((k) => {
                        const t = TITLES[k];
                        const Icon = t.icon;
                        const active = title === k;
                        return (
                          <button
                            type="button"
                            key={k}
                            onClick={() => setTitle(k)}
                            className={`p-4 rounded-2xl border-2 flex flex-col items-center gap-2 transition-all ${
                              active
                                ? `border-transparent ring-2 ${t.ring} bg-white dark:bg-gray-800 shadow-lg`
                                : "border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700"
                            }`}
                          >
                            <span className={`p-2.5 rounded-full ${t.badge}`}>
                              <Icon size={20} />
                            </span>
                            <span className="text-sm font-black dark:text-white">{t.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* WhatsApp (optional) */}
                  <div className="space-y-3 p-4 rounded-2xl border border-gray-200 dark:border-gray-800">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="p-2 rounded-xl bg-green-500/10 text-green-600">
                          <MessageCircle size={18} />
                        </span>
                        <div>
                          <p className="text-sm font-black dark:text-white">WhatsApp button</p>
                          <p className="text-[11px] text-gray-500">
                            Optional. When on, a WhatsApp button shows on their profile.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={whatsappOn}
                        onClick={() => setWhatsappOn((v) => !v)}
                        className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                          whatsappOn ? "bg-green-500" : "bg-gray-300 dark:bg-gray-700"
                        }`}
                      >
                        <span
                          className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                            whatsappOn ? "translate-x-5" : ""
                          }`}
                        />
                      </button>
                    </div>
                    {whatsappOn && (
                      <div className="relative">
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-sm">+</span>
                        <input
                          type="tel"
                          inputMode="numeric"
                          placeholder="8801XXXXXXXXX (with country code)"
                          className="w-full pl-8 pr-4 py-3 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 outline-none focus:ring-2 ring-green-500 font-mono text-sm dark:text-white"
                          value={whatsapp}
                          onChange={(e) => setWhatsapp(e.target.value)}
                        />
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleSave}
                    className="w-full py-4 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-purple-600/25 transition-all active:scale-[0.98] disabled:opacity-50"
                  >
                    {isSaving ? <Loader2 className="animate-spin" size={18} /> : <Award size={18} />}
                    Save {TITLES[title].label}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM REMOVE */}
      {userToRemove && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md lg:pl-64 dark:bg-black/80 bg-black/40">
          <div className="absolute inset-0" onClick={() => setUserToRemove(null)} />
          <div className="relative w-full max-w-md rounded-3xl border bg-white dark:bg-gray-900 border-gray-100 dark:border-gray-800 shadow-2xl p-6 text-center">
            <div className="w-14 h-14 rounded-full bg-red-100 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 flex items-center justify-center text-red-500 mx-auto mb-4">
              <Trash2 size={26} />
            </div>
            <h3 className="text-lg font-black dark:text-white">Remove title?</h3>
            <p className="text-xs text-gray-500 mt-1">
              <span className="font-bold text-black dark:text-white">{nameOf(userToRemove)}</span> will lose the{" "}
              {isTitle(userToRemove.officialTitle) ? TITLES[userToRemove.officialTitle].label : ""} badge and the
              WhatsApp button.
            </p>
            <div className="flex gap-3 mt-6">
              <button
                type="button"
                onClick={() => setUserToRemove(null)}
                className="flex-1 py-3 rounded-2xl border border-gray-200 dark:border-gray-800 font-bold text-xs text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRemoving}
                onClick={handleRemove}
                className="flex-1 py-3 rounded-2xl bg-red-500 hover:bg-red-600 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-red-500/20 active:scale-95 disabled:opacity-50"
              >
                {isRemoving ? <Loader2 className="animate-spin" size={16} /> : <Trash2 size={16} />}
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
