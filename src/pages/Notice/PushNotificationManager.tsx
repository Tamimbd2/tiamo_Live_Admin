import { useEffect, useState } from "react";
import { db } from "../../lib/firebase";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";
import { Loader2, Send, Smartphone, Trash2, CheckCircle2, AlertCircle, Clock } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "../../lib/AuthProvider";

const TITLE_MAX = 100;
const BODY_MAX = 500;

interface Broadcast {
  id: string;
  title: string;
  body: string;
  status: "queued" | "sending" | "done" | "failed";
  createdAt?: Timestamp;
  devices?: number;
  sent?: number;
  failed?: number;
  error?: string;
}

function formatTime(t?: Timestamp) {
  if (!t) return "";
  return t.toDate().toLocaleString();
}

export default function PushNotificationManager() {
  const { user } = useAuth();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [history, setHistory] = useState<Broadcast[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const q = query(collection(db, "admin_broadcasts"), orderBy("createdAt", "desc"), limit(30));
    return onSnapshot(
      q,
      (snap) => {
        setHistory(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Broadcast, "id">) })));
        setLoading(false);
      },
      () => setLoading(false)
    );
  }, []);

  const send = () => {
    const t = title.trim();
    const b = body.trim();
    if (!t || !b) {
      toast.error("Title and message are both required");
      return;
    }
    if (!user) return;

    toast((tt) => (
      <div className="flex flex-col gap-3 min-w-[260px] p-1">
        <div>
          <p className="text-sm font-bold text-gray-800 dark:text-gray-200">Send to every user?</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            This push goes to all phones that have the app. It cannot be taken back.
          </p>
        </div>
        <div className="flex justify-end gap-2 mt-1">
          <button
            onClick={() => toast.dismiss(tt.id)}
            className="bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 px-3 py-1.5 rounded-xl text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            onClick={async () => {
              toast.dismiss(tt.id);
              setSending(true);
              try {
                await addDoc(collection(db, "admin_broadcasts"), {
                  title: t,
                  body: b,
                  createdBy: user.uid,
                  createdAt: serverTimestamp(),
                  status: "queued",
                });
                toast.success("Sending started");
                setTitle("");
                setBody("");
              } catch (e) {
                console.error(e);
                toast.error("Could not send. Only the mother panel can send pushes.");
              } finally {
                setSending(false);
              }
            }}
            className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded-xl text-xs font-semibold"
          >
            Send
          </button>
        </div>
      </div>
    ), { duration: 10000 });
  };

  const remove = async (id: string) => {
    try {
      await deleteDoc(doc(db, "admin_broadcasts", id));
    } catch {
      toast.error("Could not delete");
    }
  };

  const statusBadge = (h: Broadcast) => {
    if (h.status === "done")
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-600">
          <CheckCircle2 size={14} /> Sent to {h.sent ?? 0} phones
          {h.failed ? <span className="text-gray-400 font-normal">({h.failed} failed)</span> : null}
        </span>
      );
    if (h.status === "failed")
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600">
          <AlertCircle size={14} /> Failed{h.error ? `: ${h.error}` : ""}
        </span>
      );
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600">
        <Clock size={14} /> Sending...
      </span>
    );
  };

  return (
    <div className="max-w-4xl mx-auto py-10 px-4">
      <div className="flex items-center gap-3 mb-8">
        <div className="p-3 bg-blue-500/10 rounded-2xl">
          <Smartphone className="text-blue-500" size={28} />
        </div>
        <div>
          <h1 className="text-2xl font-bold dark:text-white">Push Notification</h1>
          <p className="text-sm text-gray-500">Send a notification to every phone that has the app</p>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-[2rem] p-6 shadow-sm mb-8">
        <label className="text-[11px] font-black text-gray-500 uppercase tracking-wider ml-1 mb-2 block">
          Title
        </label>
        <input
          maxLength={TITLE_MAX}
          placeholder="e.g. Official Live"
          className="w-full p-4 mb-1 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-gray-950/50 dark:text-white outline-none focus:ring-2 ring-blue-500/20 font-medium"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <p className="text-right text-[11px] text-gray-400 mb-4">{title.length}/{TITLE_MAX}</p>

        <label className="text-[11px] font-black text-gray-500 uppercase tracking-wider ml-1 mb-2 block">
          Message
        </label>
        <textarea
          rows={4}
          maxLength={BODY_MAX}
          placeholder="e.g. Official live starts at 10 PM tonight. Don't miss it!"
          className="w-full p-4 mb-1 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-gray-950/50 dark:text-white outline-none focus:ring-2 ring-blue-500/20 font-medium"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <p className="text-right text-[11px] text-gray-400 mb-5">{body.length}/{BODY_MAX}</p>

        <button
          onClick={send}
          disabled={sending || !title.trim() || !body.trim()}
          className="w-full py-4 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-bold transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
        >
          {sending ? <Loader2 className="animate-spin" size={18} /> : <Send size={18} />}
          Send to all users
        </button>
      </div>

      <h2 className="text-lg font-bold dark:text-white mb-3">Sent pushes</h2>
      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="animate-spin text-gray-400" size={32} />
        </div>
      ) : history.length === 0 ? (
        <p className="text-gray-500 text-sm">Nothing sent yet.</p>
      ) : (
        <div className="space-y-3">
          {history.map((h) => (
            <div
              key={h.id}
              className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-4 shadow-sm flex gap-3 items-start"
            >
              <div className="flex-1 min-w-0">
                <p className="font-bold text-gray-800 dark:text-gray-100">{h.title}</p>
                <p className="text-sm text-gray-600 dark:text-gray-300 whitespace-pre-wrap">{h.body}</p>
                <div className="flex flex-wrap items-center gap-3 mt-2">
                  {statusBadge(h)}
                  <span className="text-[11px] text-gray-400">{formatTime(h.createdAt)}</span>
                </div>
              </div>
              <button
                onClick={() => remove(h.id)}
                className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg"
                title="Remove from list"
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
