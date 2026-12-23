import { useState, useEffect, useMemo } from "react";
import { useParams, useNavigate } from "react-router";
import { ref, onValue, Unsubscribe } from "firebase/database";
import { rtdb } from "../../lib/firebase";
import { Search, ShieldAlert, PowerOff, Pin, PinOff, Radio } from "lucide-react";
import ModeratorTable from "./ModeratorTable";
import toast from "react-hot-toast";
import {
  closeLiveWithNote,
  toggleLivePin,
  toggleOfficialLive,
} from "./livePin";
import { CloseLiveModal } from "./CloseLiveModal";

interface ParticipantData {
  isOnline?: boolean;
  isMuted?: boolean;
  joinedAt?: number;
  role?: string;
  [key: string]: unknown;
}

interface Participant extends ParticipantData {
  id: string;
}

export default function LiveModerator() {
  const { mode, roomId } = useParams<{ mode: "audio" | "video"; roomId: string }>();
  const [users, setUsers] = useState<Participant[]>([]);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [ending, setEnding] = useState(false);
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [pinning, setPinning] = useState(false);
  const [isOfficial, setIsOfficial] = useState(false);
  const [togglingOfficial, setTogglingOfficial] = useState(false);
  const isAudio = mode === "audio";
  const navigate = useNavigate();

  useEffect(() => {
    if (!mode || !roomId) return;
    const path = isAudio ? `room_participants/${roomId}` : `live_participants/${roomId}`;
    const refPoint = ref(rtdb, path);
    const unsub: Unsubscribe = onValue(refPoint, (snap) => {
      const data = snap.val();
      setUsers(
        data
          ? Object.keys(data).map((id) => ({
              id,
              ...(data[id] as ParticipantData),
            }))
          : []
      );
    });
    const streamPath = isAudio ? `rooms/${roomId}` : `live_streams/${roomId}`;
    const unsubStream: Unsubscribe = onValue(ref(rtdb, streamPath), (snap) => {
      const streamData = snap.val() as {
        isPinned?: boolean;
        isOfficialLive?: boolean;
      } | null;
      setIsPinned(streamData?.isPinned === true);
      setIsOfficial(streamData?.isOfficialLive === true);
    });
    return () => {
      unsub();
      unsubStream();
    };
  }, [roomId, mode, isAudio]);

  const handleTogglePin = async () => {
    if (!roomId || !mode || pinning) return;
    setPinning(true);
    try {
      await toggleLivePin(mode, roomId, isPinned);
    } catch (error) {
      console.error("Error toggling pin:", error);
      toast.error("Failed to update pin status");
    } finally {
      setPinning(false);
    }
  };

  const handleToggleOfficial = async () => {
    if (!roomId || !mode || togglingOfficial) return;
    setTogglingOfficial(true);
    try {
      await toggleOfficialLive(mode, roomId, isOfficial);
    } catch (error) {
      console.error("Error toggling official live:", error);
      toast.error("Failed to update Official Live status");
    } finally {
      setTogglingOfficial(false);
    }
  };

  const filtered = useMemo(
    () => users.filter((u) => u.id.toLowerCase().includes(query.toLowerCase())),
    [users, query]
  );

  const handleConfirmClose = async (note: string) => {
    if (!roomId || !mode || ending) return;
    setEnding(true);
    try {
      await closeLiveWithNote(mode, roomId, note);
      setCloseModalOpen(false);
      navigate(isAudio ? "/audio-board" : "/video-board");
    } catch (error) {
      console.error("Error ending stream:", error);
      toast.error("Failed to close live");
      setEnding(false);
    }
  };

  if (!mode || !roomId) {
    return (
      <div className="h-screen flex items-center justify-center dark:bg-black">
        <ShieldAlert size={40} className="text-red-500 opacity-20" />
      </div>
    );
  }

  return (
    <div className="bg-[#FAFAFA] dark:bg-black md:p-12 min-h-screen transition-all duration-700">
      <div>
        <header className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-8 mb-16">
          <div className="space-y-3">
            <div
              className={`px-4 py-1 rounded-full border w-fit text-[9px] font-black uppercase tracking-[0.3em] ${
                isAudio
                  ? "bg-emerald-50 border-emerald-100/50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400"
                  : "bg-purple-50 border-purple-100/50 text-purple-600 dark:bg-purple-500/10 dark:text-purple-400"
              }`}
            >
              Access Level: System {mode}
            </div>
            <h1 className="text-6xl sm:text-7xl font-black tracking-tighter text-gray-900 dark:text-white uppercase leading-none">
              Terminal{" "}
              <span className={isAudio ? "text-emerald-500" : "text-purple-600"}>
                Alpha
              </span>
            </h1>
          </div>
          <div className="relative w-full lg:w-72 group">
            <Search
              className={`absolute left-5 top-1/2 -translate-y-1/2 transition-colors ${
                isAudio
                  ? "group-focus-within:text-emerald-500"
                  : "group-focus-within:text-purple-500"
              } text-gray-400`}
              size={18}
            />
            <input
              type="text"
              placeholder="SEARCH UID"
              className="w-full pl-14 pr-6 py-4 border border-gray-200 dark:border-white/5 rounded-2xl text-[10px] font-bold tracking-widest outline-none dark:text-white focus:ring-4 focus:ring-black/5 dark:focus:ring-white/5"
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="flex flex-wrap gap-3 lg:ml-auto w-full lg:w-auto">
            <button
              onClick={handleToggleOfficial}
              disabled={togglingOfficial}
              className={`flex items-center gap-2 px-5 py-4 rounded-2xl font-bold uppercase tracking-wider text-xs transition-all justify-center disabled:opacity-50 ${
                isOfficial
                  ? "bg-red-600 hover:bg-red-700 text-white"
                  : "bg-red-100 hover:bg-red-200 text-red-700 dark:bg-red-900/30 dark:text-red-300"
              }`}
            >
              <Radio size={16} />
              {togglingOfficial ? "..." : isOfficial ? "Official Live ✓" : "Official Live"}
            </button>
            <button
              onClick={handleTogglePin}
              disabled={pinning}
              className={`flex items-center gap-2 px-5 py-4 rounded-2xl font-bold uppercase tracking-wider text-xs transition-all justify-center disabled:opacity-50 disabled:cursor-not-allowed ${
                isPinned
                  ? "bg-amber-500 hover:bg-amber-600 text-white"
                  : "bg-amber-100 hover:bg-amber-200 text-amber-800 dark:bg-amber-900/30 dark:hover:bg-amber-900/50 dark:text-amber-300"
              }`}
            >
              {isPinned ? <PinOff size={16} /> : <Pin size={16} />}
              {pinning ? "Updating..." : isPinned ? "Unpin Live" : "Pin to Top"}
            </button>
            <button 
              onClick={() => setCloseModalOpen(true)}
              disabled={ending}
              className="flex items-center gap-2 bg-[#ef4444] hover:bg-red-600 text-white px-6 py-4 rounded-2xl font-bold uppercase tracking-wider text-xs transition-all justify-center disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <PowerOff size={16} />
              {ending ? "Closing..." : "Close Live"}
            </button>
          </div>
        </header>

        <ModeratorTable
          data={filtered}
          mode={mode}
          roomId={roomId}
          isAudio={isAudio}
          currentPage={page}
          onPageChange={setPage}
          itemsPerPage={10}
        />
      </div>

      <CloseLiveModal
        isOpen={closeModalOpen}
        title="Close Live Board"
        subtitle={`Room ${roomId}`}
        isSubmitting={ending}
        onClose={() => setCloseModalOpen(false)}
        onConfirm={handleConfirmClose}
      />
    </div>
  );
}
