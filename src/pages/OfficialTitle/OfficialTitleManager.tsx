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
  type FieldValue,
} from "firebase/firestore";
import { db } from "../../lib/firebase";
import {
  Award,
  Search,
  Trash2,
  Pencil,
  User as UserIcon,
  Loader2,
  X,
  Crown,
  Briefcase,
  ShieldCheck,
  MessageCircle,
  Code2,
  Check,
  EyeOff,
} from "lucide-react";
import toast from "react-hot-toast";

type TitleKey = "owner" | "manager" | "admin";
type TitleSelection = TitleKey | "keep_coded";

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
  uid?: string;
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
  hideRoleTitle?: boolean;
  [key: string]: unknown;
}

interface CodedRoleInfo {
  label: string;
  badge: string;
  icon: typeof Crown;
}

const nameOf = (u: UserItem) => u.displayName || u.fullName || u.name || "Unknown User";
const idOf = (u: UserItem) => String(u.displayId ?? u.userId ?? u.id);
const photoOf = (u: UserItem) => u.photoUrl || u.photo || u.avatar;
const isTitle = (t: unknown): t is TitleKey => typeof t === "string" && t in TITLES;

/** Keeps digits only; a leading "+" or "00" is dropped (wa.me wants bare digits). */
const cleanNumber = (raw: string) => raw.replace(/[^\d]/g, "").replace(/^00/, "");

/** Returns the hardcoded app title for special users (matches UserRoleBadgeHelper in the app). */
function getAppCodedRole(u: UserItem): CodedRoleInfo | null {
  const displayIdStr = String(u.displayId ?? "").trim();
  const targetUid = String(u.uid ?? u.id ?? "").trim();

  if (displayIdStr === "0" || targetUid === "rr81hYqOoyUMiIRkpHy3FyktaDT2") {
    return {
      label: "Software Engineer",
      badge: "bg-gradient-to-r from-cyan-400 via-sky-500 to-violet-600 text-white",
      icon: Code2,
    };
  }
  if (displayIdStr === "777" || displayIdStr === "999") {
    return {
      label: "OWNER",
      badge: "bg-gradient-to-r from-yellow-400 via-amber-500 to-orange-500 text-white",
      icon: Crown,
    };
  }
  if (displayIdStr === "111") {
    return {
      label: "OFFICIAL MANAGER",
      badge: "bg-gradient-to-r from-teal-600 to-emerald-400 text-white",
      icon: Briefcase,
    };
  }
  return null;
}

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

function UserTitleBadge({ u }: { u: UserItem }) {
  const coded = getAppCodedRole(u);
  // In the app: Software Engineer (ID 0) always takes top priority, then admin officialTitle, then coded 777/999/111
  if (coded && (String(u.displayId ?? "").trim() === "0" || String(u.uid ?? u.id ?? "").trim() === "rr81hYqOoyUMiIRkpHy3FyktaDT2")) {
    const Icon = coded.icon;
    return (
      <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 w-fit shadow-sm ${coded.badge}`}>
        <Icon size={12} />
        {coded.label}
      </span>
    );
  }
  if (isTitle(u.officialTitle)) {
    const t = TITLES[u.officialTitle];
    const Icon = t.icon;
    return (
      <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 w-fit shadow-sm ${t.badge}`}>
        <Icon size={12} />
        {t.label}
      </span>
    );
  }
  if (coded) {
    const Icon = coded.icon;
    return (
      <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 w-fit shadow-sm ${coded.badge}`}>
        <Icon size={12} />
        {coded.label}
      </span>
    );
  }
  return null;
}

export default function OfficialTitleManager() {
  const [users, setUsers] = useState<UserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableSearch, setTableSearch] = useState("");

  // Inline Assign / Quick Search state
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [selectedUser, setSelectedUser] = useState<UserItem | null>(null);
  const [titleChoice, setTitleChoice] = useState<TitleSelection>("admin");
  const [whatsappOn, setWhatsappOn] = useState(false);
  const [whatsapp, setWhatsapp] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  // Edit modal state (for editing existing rows from the table below)
  const [editingUser, setEditingUser] = useState<UserItem | null>(null);
  const [editTitleChoice, setEditTitleChoice] = useState<TitleSelection>("admin");
  const [editWhatsappOn, setEditWhatsappOn] = useState(false);
  const [editWhatsapp, setEditWhatsapp] = useState("");
  const [editTitleShown, setEditTitleShown] = useState(true);
  const [isEditSaving, setIsEditSaving] = useState(false);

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

  // All users who have EITHER an admin-assigned officialTitle OR a hardcoded app title (ID 0, 777, 999, 111)
  const titledUsers = useMemo(
    () => users.filter((u) => isTitle(u.officialTitle) || getAppCodedRole(u) !== null),
    [users]
  );

  const counts = useMemo(() => {
    let adminAssigned = 0;
    let appCoded = 0;
    let withWhatsapp = 0;
    titledUsers.forEach((u) => {
      if (isTitle(u.officialTitle)) adminAssigned++;
      if (getAppCodedRole(u) !== null) appCoded++;
      if (u.officialWhatsapp && cleanNumber(String(u.officialWhatsapp)).length >= 8) {
        withWhatsapp++;
      }
    });
    return { adminAssigned, appCoded, withWhatsapp, total: titledUsers.length };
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

  const searchResults = useMemo(() => {
    const q = userSearchQuery.toLowerCase().trim();
    if (!q) return [];
    const found = users.filter((u) => matches(u, q));
    found.sort((a, b) => Number(idOf(b).toLowerCase() === q) - Number(idOf(a).toLowerCase() === q));
    return found.slice(0, 20);
  }, [users, userSearchQuery]);

  const selectUserForAssign = (u: UserItem) => {
    const coded = getAppCodedRole(u);
    setSelectedUser(u);
    setUserSearchQuery("");
    if (isTitle(u.officialTitle)) {
      setTitleChoice(u.officialTitle);
    } else if (coded) {
      setTitleChoice("keep_coded");
    } else {
      setTitleChoice("admin");
    }
    setWhatsappOn(!!u.officialWhatsapp);
    setWhatsapp(u.officialWhatsapp ? String(u.officialWhatsapp) : "");
  };

  const openEditModal = (u: UserItem) => {
    const coded = getAppCodedRole(u);
    setEditingUser(u);
    if (isTitle(u.officialTitle)) {
      setEditTitleChoice(u.officialTitle);
    } else if (coded) {
      setEditTitleChoice("keep_coded");
    } else {
      setEditTitleChoice("admin");
    }
    setEditWhatsappOn(!!u.officialWhatsapp);
    setEditWhatsapp(u.officialWhatsapp ? String(u.officialWhatsapp) : "");
    setEditTitleShown(u.hideRoleTitle !== true);
  };

  const saveUserTitleAndWhatsapp = async (
    target: UserItem,
    choice: TitleSelection,
    waOn: boolean,
    waRaw: string,
    titleShown?: boolean
  ) => {
    const number = cleanNumber(waRaw);
    if (waOn && number.length < 8) {
      toast.error("Enter a valid WhatsApp number with country code (e.g. 8801XXXXXXXXX)");
      return false;
    }

    const payload: Record<string, FieldValue | string | boolean | undefined> = {
      officialWhatsapp: waOn ? number : deleteField(),
      updatedAt: serverTimestamp(),
    };
    // App 3.8+ hides this user's special title while hideRoleTitle is true.
    if (titleShown !== undefined) {
      payload.hideRoleTitle = titleShown ? deleteField() : true;
    }

    if (choice === "keep_coded") {
      // Keep app-coded badge; clear officialTitle override if any
      if (target.officialTitle) {
        payload.officialTitle = deleteField();
        payload.officialTitleAssignedAt = deleteField();
      }
    } else {
      payload.officialTitle = choice;
      if (target.officialTitleAssignedAt == null) {
        payload.officialTitleAssignedAt = serverTimestamp();
      }
    }

    await updateDoc(doc(db, "users", target.id), payload);
    return true;
  };

  const handleInlineSave = async () => {
    if (!selectedUser) return;
    setIsSaving(true);
    const tid = toast.loading(`Saving settings for ${nameOf(selectedUser)}...`);
    try {
      const ok = await saveUserTitleAndWhatsapp(selectedUser, titleChoice, whatsappOn, whatsapp);
      if (ok) {
        toast.success(`Updated ${nameOf(selectedUser)}`, { id: tid });
        setSelectedUser(null);
      } else {
        toast.dismiss(tid);
      }
    } catch (e) {
      console.error("Failed to save official title:", e);
      toast.error(e instanceof Error ? e.message : "Failed to save", { id: tid });
    } finally {
      setIsSaving(false);
    }
  };

  const handleEditSave = async () => {
    if (!editingUser) return;
    setIsEditSaving(true);
    const tid = toast.loading(`Updating ${nameOf(editingUser)}...`);
    try {
      const ok = await saveUserTitleAndWhatsapp(
        editingUser,
        editTitleChoice,
        editWhatsappOn,
        editWhatsapp,
        editTitleShown
      );
      if (ok) {
        toast.success(`Updated ${nameOf(editingUser)}`, { id: tid });
        setEditingUser(null);
      } else {
        toast.dismiss(tid);
      }
    } catch (e) {
      console.error("Failed to update official title:", e);
      toast.error(e instanceof Error ? e.message : "Failed to update", { id: tid });
    } finally {
      setIsEditSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!userToRemove) return;
    setIsRemoving(true);
    const tid = toast.loading(`Removing title/WhatsApp from ${nameOf(userToRemove)}...`);
    try {
      await updateDoc(doc(db, "users", userToRemove.id), {
        officialTitle: deleteField(),
        officialWhatsapp: deleteField(),
        officialTitleAssignedAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
      toast.success("Removed successfully", { id: tid });
      setUserToRemove(null);
    } catch (e) {
      console.error("Failed to remove official title:", e);
      toast.error(e instanceof Error ? e.message : "Failed to remove", { id: tid });
    } finally {
      setIsRemoving(false);
    }
  };

  const formatDate = (v: unknown) => {
    if (!v) return "App Coded";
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
    <div className="min-h-screen mt-5 pb-16 space-y-8">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="p-3 bg-purple-500/10 border border-purple-500/20 rounded-2xl text-purple-500 shadow-sm">
          <Award size={32} />
        </div>
        <div>
          <h1 className="md:text-3xl text-2xl font-black dark:text-white">Official Titles & WhatsApp</h1>
          <p className="text-gray-500 text-xs font-bold uppercase tracking-wider mt-0.5">
            Assign App Owner / Manager / Admin badges & manage WhatsApp buttons
          </p>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
        <div className="p-6 rounded-3xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-sm">
          <span className="text-xs font-black text-gray-400 uppercase tracking-wider">Total Listed</span>
          <h2 className="text-3xl font-black dark:text-white mt-2">{counts.total}</h2>
          <p className="text-[11px] text-gray-500 mt-1 font-medium">
            {counts.adminAssigned} Admin Assigned · {counts.appCoded} App Coded
          </p>
        </div>
        <div className="p-6 rounded-3xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-sm">
          <span className="text-xs font-black text-gray-400 uppercase tracking-wider">WhatsApp Active</span>
          <h2 className="text-3xl font-black text-green-500 mt-2">{counts.withWhatsapp}</h2>
          <p className="text-[11px] text-gray-500 mt-1 font-medium">Showing WhatsApp button on profile sheet</p>
        </div>
        <div className="p-6 rounded-3xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-sm">
          <span className="text-xs font-black text-gray-400 uppercase tracking-wider">App Coded Users</span>
          <h2 className="text-3xl font-black text-cyan-500 mt-2">{counts.appCoded}</h2>
          <p className="text-[11px] text-gray-500 mt-1 font-medium">ID 0 (Software Eng), 777/999 (Owner), 111 (Manager)</p>
        </div>
      </div>

      {/* Section 1: Search User & Assign Title / WhatsApp */}
      <div className="bg-white dark:bg-gray-900 rounded-[2.5rem] border border-gray-200 dark:border-gray-800 shadow-xl p-6 sm:p-8 space-y-6">
        <div>
          <h2 className="text-lg font-black dark:text-white">Assign Title or Add WhatsApp</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Search any user by ID or Name, pick their badge, and optionally add a WhatsApp number.
          </p>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input
            type="text"
            placeholder="Search by User ID (e.g. 0, 777, 100001) or Name..."
            className="w-full pl-12 pr-10 py-3.5 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 outline-none focus:ring-2 ring-purple-500 font-medium text-sm dark:text-white"
            value={userSearchQuery}
            onChange={(e) => setUserSearchQuery(e.target.value)}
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

        {/* Search Results Dropdown */}
        {userSearchQuery.trim() && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-64 overflow-y-auto pr-1">
            {searchResults.length === 0 ? (
              <div className="col-span-full p-6 text-center border-2 border-dashed border-gray-200 dark:border-gray-800 rounded-2xl">
                <p className="text-xs font-bold text-gray-400">No user found matching "{userSearchQuery}"</p>
              </div>
            ) : (
              searchResults.map((u) => (
                <button
                  type="button"
                  key={u.id}
                  onClick={() => selectUserForAssign(u)}
                  className="p-3.5 rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/30 hover:border-purple-500 transition-all flex items-center justify-between gap-3 text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar u={u} size={40} />
                    <div className="min-w-0">
                      <h4 className="font-bold text-sm dark:text-white truncate">{nameOf(u)}</h4>
                      <p className="text-xs text-gray-500 font-mono font-medium">ID: {idOf(u)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <UserTitleBadge u={u} />
                    <span className="px-3 py-1.5 rounded-xl bg-purple-600 text-white font-extrabold text-xs">
                      Select
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {/* Selected User Configuration */}
        {selectedUser && (
          <div className="p-5 rounded-3xl border border-purple-200 dark:border-purple-900/50 bg-purple-50/40 dark:bg-purple-950/15 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar u={selectedUser} size={48} />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-black text-base dark:text-white truncate">{nameOf(selectedUser)}</h4>
                    <UserTitleBadge u={selectedUser} />
                  </div>
                  <p className="text-xs text-gray-500 font-mono font-medium">ID: {idOf(selectedUser)}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                className="p-2 rounded-full text-gray-400 hover:text-red-500 hover:bg-white dark:hover:bg-gray-800"
              >
                <X size={18} />
              </button>
            </div>

            {/* Title Choice */}
            <div className="space-y-2">
              <label className="text-[11px] font-black uppercase text-gray-400 tracking-wider">
                Select Title
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {getAppCodedRole(selectedUser) && (
                  <button
                    type="button"
                    onClick={() => setTitleChoice("keep_coded")}
                    className={`p-3.5 rounded-2xl border-2 flex flex-col items-center gap-1.5 transition-all ${
                      titleChoice === "keep_coded"
                        ? "border-transparent ring-2 ring-cyan-500 bg-white dark:bg-gray-800 shadow-lg"
                        : "border-gray-200 dark:border-gray-800 bg-white/60 dark:bg-gray-900/40"
                    }`}
                  >
                    <span className={`p-2 rounded-full ${getAppCodedRole(selectedUser)!.badge}`}>
                      <Check size={16} />
                    </span>
                    <span className="text-xs font-black dark:text-white text-center">
                      Keep: {getAppCodedRole(selectedUser)!.label}
                    </span>
                  </button>
                )}
                {TITLE_KEYS.map((k) => {
                  const t = TITLES[k];
                  const Icon = t.icon;
                  const active = titleChoice === k;
                  return (
                    <button
                      type="button"
                      key={k}
                      onClick={() => setTitleChoice(k)}
                      className={`p-3.5 rounded-2xl border-2 flex flex-col items-center gap-1.5 transition-all ${
                        active
                          ? `border-transparent ring-2 ${t.ring} bg-white dark:bg-gray-800 shadow-lg`
                          : "border-gray-200 dark:border-gray-800 bg-white/60 dark:bg-gray-900/40 hover:border-gray-300"
                      }`}
                    >
                      <span className={`p-2 rounded-full ${t.badge}`}>
                        <Icon size={16} />
                      </span>
                      <span className="text-xs font-black dark:text-white">{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional WhatsApp */}
            <div className="space-y-3 p-4 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="p-2 rounded-xl bg-green-500/10 text-green-600">
                    <MessageCircle size={18} />
                  </span>
                  <div>
                    <p className="text-sm font-black dark:text-white">WhatsApp Button (Optional)</p>
                    <p className="text-[11px] text-gray-500">
                      Turn ON and add number with country code to show WhatsApp button on profile sheet.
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
              onClick={handleInlineSave}
              className="w-full py-3.5 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-purple-600/25 transition-all active:scale-[0.98] disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="animate-spin" size={18} /> : <Award size={18} />}
              Save Changes
            </button>
          </div>
        )}
      </div>

      {/* Section 2: All Titled Users (Admin Assigned + App Coded) */}
      <div className="bg-white dark:bg-gray-900 rounded-[2.5rem] border border-gray-200 dark:border-gray-800 shadow-xl overflow-hidden">
        <div className="p-6 border-b border-gray-100 dark:border-gray-800 flex flex-col sm:flex-row justify-between items-center gap-4">
          <div>
            <h2 className="text-lg font-black dark:text-white">Assigned & App-Coded Users</h2>
            <p className="text-xs text-gray-500">
              All users with special badges (Admin assigned + manually coded in app). Click Edit to add/change WhatsApp or title.
            </p>
          </div>
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
            <input
              type="text"
              placeholder="Filter by ID or Name..."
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
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 text-gray-400 gap-3">
            <Loader2 className="animate-spin text-purple-500" size={40} />
            <span className="text-xs font-bold uppercase tracking-wider">Loading...</span>
          </div>
        ) : filteredTitled.length === 0 ? (
          <div className="text-center py-24 p-6">
            <Award className="mx-auto text-gray-300 dark:text-gray-700 mb-3" size={48} />
            <h3 className="text-base font-bold dark:text-white text-gray-800">No titled users found</h3>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/20 text-[11px] font-black uppercase tracking-wider text-gray-400">
                  <th className="py-4 px-6">User</th>
                  <th className="py-4 px-6">User ID</th>
                  <th className="py-4 px-6">Badge / Title</th>
                  <th className="py-4 px-6">Source</th>
                  <th className="py-4 px-6">WhatsApp</th>
                  <th className="py-4 px-6">Assigned</th>
                  <th className="py-4 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800/60 text-sm">
                {filteredTitled.map((u) => {
                  const coded = getAppCodedRole(u);
                  const hasAdminTitle = isTitle(u.officialTitle);
                  const waDigits = u.officialWhatsapp ? cleanNumber(String(u.officialWhatsapp)) : "";
                  return (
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
                        <div className={`flex flex-col gap-1 ${u.hideRoleTitle === true ? "opacity-50" : ""}`}>
                          <UserTitleBadge u={u} />
                        </div>
                        {u.hideRoleTitle === true && (
                          <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-black uppercase text-gray-500">
                            <EyeOff size={11} /> Hidden in app
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-6">
                        {coded && !hasAdminTitle ? (
                          <span className="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20">
                            App Code
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                            Admin Panel
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-6">
                        {waDigits.length >= 8 ? (
                          <a
                            href={`https://wa.me/${waDigits}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-green-600 dark:text-green-400 hover:underline"
                          >
                            <MessageCircle size={14} />+{waDigits}
                          </a>
                        ) : (
                          <span className="text-xs text-amber-500 font-semibold">Not added</span>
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
                            onClick={() => openEditModal(u)}
                            title="Edit title or WhatsApp"
                            className="px-3 py-2 rounded-xl border border-purple-200 dark:border-purple-900/50 hover:bg-purple-50 dark:hover:bg-purple-950/30 text-purple-600 dark:text-purple-400 font-bold text-xs flex items-center gap-1.5 transition-all"
                          >
                            <Pencil size={14} />
                            Edit
                          </button>
                          {(hasAdminTitle || waDigits.length >= 8) && (
                            <button
                              type="button"
                              onClick={() => setUserToRemove(u)}
                              title="Remove admin title / WhatsApp"
                              className="p-2.5 rounded-xl border border-red-200 dark:border-red-900/50 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-500 transition-all"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL: EDIT EXISTING USER */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md lg:pl-64 dark:bg-black/80 bg-black/40">
          <div className="absolute inset-0" onClick={() => !isEditSaving && setEditingUser(null)} />
          <div className="relative w-full max-w-xl rounded-[2.5rem] border bg-white dark:bg-gray-900 border-gray-100 dark:border-gray-800 shadow-2xl overflow-hidden">
            <div className="p-6 border-b border-gray-100 dark:border-gray-800 flex justify-between items-center bg-gray-50/50 dark:bg-gray-900/50">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-purple-500/10 text-purple-500">
                  <Pencil size={20} />
                </div>
                <div>
                  <h2 className="text-lg font-black dark:text-white">Edit User Title & WhatsApp</h2>
                  <p className="text-xs text-gray-500 font-medium">
                    {nameOf(editingUser)} (ID: {idOf(editingUser)})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isEditSaving && setEditingUser(null)}
                className="p-2 rounded-full text-gray-400 hover:text-red-500"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <div className="space-y-2">
                <label className="text-[11px] font-black uppercase text-gray-400 tracking-wider">Title</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {getAppCodedRole(editingUser) && (
                    <button
                      type="button"
                      onClick={() => setEditTitleChoice("keep_coded")}
                      className={`p-3.5 rounded-2xl border-2 flex flex-col items-center gap-1.5 transition-all ${
                        editTitleChoice === "keep_coded"
                          ? "border-transparent ring-2 ring-cyan-500 bg-white dark:bg-gray-800 shadow-lg"
                          : "border-gray-200 dark:border-gray-800"
                      }`}
                    >
                      <span className={`p-2 rounded-full ${getAppCodedRole(editingUser)!.badge}`}>
                        <Check size={16} />
                      </span>
                      <span className="text-xs font-black dark:text-white text-center">
                        Keep: {getAppCodedRole(editingUser)!.label}
                      </span>
                    </button>
                  )}
                  {TITLE_KEYS.map((k) => {
                    const t = TITLES[k];
                    const Icon = t.icon;
                    const active = editTitleChoice === k;
                    return (
                      <button
                        type="button"
                        key={k}
                        onClick={() => setEditTitleChoice(k)}
                        className={`p-3.5 rounded-2xl border-2 flex flex-col items-center gap-1.5 transition-all ${
                          active
                            ? `border-transparent ring-2 ${t.ring} bg-white dark:bg-gray-800 shadow-lg`
                            : "border-gray-200 dark:border-gray-800"
                        }`}
                      >
                        <span className={`p-2 rounded-full ${t.badge}`}>
                          <Icon size={16} />
                        </span>
                        <span className="text-xs font-black dark:text-white">{t.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-4 rounded-2xl border border-gray-200 dark:border-gray-800">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="p-2 rounded-xl bg-violet-500/10 text-violet-600">
                      <EyeOff size={18} />
                    </span>
                    <div>
                      <p className="text-sm font-black dark:text-white">Show Title in App</p>
                      <p className="text-[11px] text-gray-500">
                        Off: nobody sees this user's special title in the app (app 3.8 or newer).
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={editTitleShown}
                    onClick={() => setEditTitleShown((v) => !v)}
                    className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                      editTitleShown ? "bg-violet-500" : "bg-gray-300 dark:bg-gray-700"
                    }`}
                  >
                    <span
                      className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        editTitleShown ? "translate-x-5" : ""
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div className="space-y-3 p-4 rounded-2xl border border-gray-200 dark:border-gray-800">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="p-2 rounded-xl bg-green-500/10 text-green-600">
                      <MessageCircle size={18} />
                    </span>
                    <div>
                      <p className="text-sm font-black dark:text-white">WhatsApp Button</p>
                      <p className="text-[11px] text-gray-500">
                        Show WhatsApp button on profile bottom sheet.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={editWhatsappOn}
                    onClick={() => setEditWhatsappOn((v) => !v)}
                    className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                      editWhatsappOn ? "bg-green-500" : "bg-gray-300 dark:bg-gray-700"
                    }`}
                  >
                    <span
                      className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        editWhatsappOn ? "translate-x-5" : ""
                      }`}
                    />
                  </button>
                </div>
                {editWhatsappOn && (
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-sm">+</span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      placeholder="8801XXXXXXXXX (with country code)"
                      className="w-full pl-8 pr-4 py-3 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 outline-none focus:ring-2 ring-green-500 font-mono text-sm dark:text-white"
                      value={editWhatsapp}
                      onChange={(e) => setEditWhatsapp(e.target.value)}
                    />
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={isEditSaving}
                onClick={handleEditSave}
                className="w-full py-4 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-purple-600/25 transition-all active:scale-[0.98] disabled:opacity-50"
              >
                {isEditSaving ? <Loader2 className="animate-spin" size={18} /> : <Award size={18} />}
                Save Changes
              </button>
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
            <h3 className="text-lg font-black dark:text-white">Remove admin title / WhatsApp?</h3>
            <p className="text-xs text-gray-500 mt-1">
              This removes the admin-assigned badge and WhatsApp number from{" "}
              <span className="font-bold text-black dark:text-white">{nameOf(userToRemove)}</span>.
              {getAppCodedRole(userToRemove) && " (Their app-coded badge will remain.)"}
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
