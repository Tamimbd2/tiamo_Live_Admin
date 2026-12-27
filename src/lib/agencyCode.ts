import { db } from "./firebase";
import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  where,
  writeBatch,
  type DocumentData,
  type DocumentReference,
} from "firebase/firestore";

/**
 * Agency codes are 3 digits (100-999), picked at random so they do not run in
 * order. The code is also the document ID in `agencies`, and hosts are tied to
 * their agency by it, so a code may never be given out twice.
 */
const MIN_CODE = 100;
const MAX_CODE = 999;

/** Where an agency's code is saved besides `agencies` itself. */
const LINKS: [collection: string, field: string][] = [
  ["users", "agencyId"],
  ["users", "agencyCode"],
  ["agency_applications", "agencyId"],
  ["HostRequests", "agencyId"],
  ["HostRequests", "agentUserId"],
  ["hosting_applications", "agencyId"],
  ["hosting_applications", "agencyCode"],
  ["reseller_coin_requests", "agencyId"],
];

/** Writes per batch; the rest follows in further batches. */
const CHUNK = 40;

export const isThreeDigitCode = (code: unknown): boolean => /^[1-9]\d{2}$/.test(String(code ?? ""));

/** Codes given out by this page, also before the database shows them. */
const handedOut = new Set<string>();

/** The code as text and as number: both are found in the database. */
const bothTypes = (code: string): (string | number)[] => (/^\d+$/.test(code) ? [code, Number(code)] : [code]);

async function usedCodes(): Promise<Set<string>> {
  const [agencies, applications] = await Promise.all([
    getDocs(collection(db, "agencies")),
    getDocs(collection(db, "agency_applications")),
  ]);
  const used = new Set<string>(handedOut);
  agencies.docs.forEach((d) => {
    used.add(d.id);
    used.add(String(d.data().agencyId ?? ""));
  });
  applications.docs.forEach((d) => used.add(String(d.data().agencyId ?? "")));
  return used;
}

/** Hosts of a deleted agency keep its code; they must not land in a new one. */
async function hasOldLinks(code: string): Promise<boolean> {
  const found = await Promise.all(
    LINKS.map(([col, field]) => getDocs(query(collection(db, col), where(field, "in", bothTypes(code)), limit(1))))
  );
  return found.some((s) => !s.empty);
}

async function pickCode(used: Set<string>): Promise<number> {
  const free: number[] = [];
  for (let c = MIN_CODE; c <= MAX_CODE; c++) if (!used.has(String(c))) free.push(c);
  while (free.length > 0) {
    const [code] = free.splice(Math.floor(Math.random() * free.length), 1);
    if (handedOut.has(String(code))) continue;
    // Reserved before the check, so two agencies made at once never share it.
    handedOut.add(String(code));
    used.add(String(code));
    const [taken, links] = await Promise.all([getDoc(doc(db, "agencies", String(code))), hasOldLinks(String(code))]);
    if (!taken.exists() && !links) return code;
  }
  throw new Error("All 3-digit agency codes are in use");
}

/** A free 3-digit code for a new agency. */
export const newAgencyCode = async (): Promise<number> => pickCode(await usedCodes());

export interface CodeChange {
  /** ID of the document in `agencies`, or "" when only the application is left. */
  docId: string;
  oldCode: string;
  newCode: number;
  name: string;
}

const needsNewCode = (docId: string, data: DocumentData) =>
  !isThreeDigitCode(docId) || String(data.agencyId ?? docId) !== docId;

/** How many agencies still need work: a long code, or a change that was cut off. */
export async function countCodeWork(): Promise<number> {
  const snap = await getDocs(collection(db, "agencies"));
  return snap.docs.filter((d) => needsNewCode(d.id, d.data()) || d.data().codeMovePending === true).length;
}

/** Every agency whose code is not 3 digits yet, with its new code. Changes nothing. */
export async function planCodeChanges(): Promise<CodeChange[]> {
  const [agencies, applications, used] = await Promise.all([
    getDocs(collection(db, "agencies")),
    getDocs(collection(db, "agency_applications")),
    usedCodes(),
  ]);
  const plan: CodeChange[] = [];
  const seen = new Set<string>();
  for (const d of agencies.docs) {
    const data = d.data();
    const oldCode = String(data.agencyId ?? d.id);
    seen.add(oldCode).add(d.id);
    if (!needsNewCode(d.id, data)) continue;
    plan.push({ docId: d.id, oldCode, newCode: await pickCode(used), name: String(data.name ?? data.agencyName ?? "—") });
  }
  for (const d of applications.docs) {
    const data = d.data();
    const oldCode = String(data.agencyId ?? "");
    if (!oldCode || seen.has(oldCode) || isThreeDigitCode(oldCode)) continue;
    seen.add(oldCode);
    plan.push({ docId: "", oldCode, newCode: await pickCode(used), name: String(data.agencyName ?? "—") });
  }
  return plan;
}

type LinkUpdate = { ref: DocumentReference; fields: Record<string, string | number> };

/** All documents that still carry one of [oldCodes], with the fields to set. */
async function findLinks(oldCodes: string[], newCode: number): Promise<LinkUpdate[]> {
  const codes = [...new Set(oldCodes)];
  // An agency saved under its owner's user ID: resellers' own coin history also
  // carries that ID and has to keep it.
  const valuesFor = (col: string) =>
    codes.filter((c) => col !== "reseller_coin_requests" || /^\d+$/.test(c)).flatMap(bothTypes);
  const byPath = new Map<string, LinkUpdate>();
  const snaps = await Promise.all(
    LINKS.map(async ([col, field]) => {
      const values = valuesFor(col);
      return values.length ? (await getDocs(query(collection(db, col), where(field, "in", values)))).docs : [];
    })
  );
  snaps.forEach((docs, i) => {
    const field = LINKS[i][1];
    docs.forEach((d) => {
      const link = byPath.get(d.ref.path) ?? { ref: d.ref, fields: {} };
      // Keeps the type: the app compares hosts' codes as text.
      link.fields[field] = typeof d.data()[field] === "number" ? newCode : String(newCode);
      byPath.set(d.ref.path, link);
    });
  });
  return [...byPath.values()];
}

async function moveLinks(links: LinkUpdate[]) {
  for (let i = 0; i < links.length; i += CHUNK) {
    const batch = writeBatch(db);
    links.slice(i, i + CHUNK).forEach((l) => batch.update(l.ref, l.fields));
    await batch.commit();
  }
}

/** Members added on the agency page: their document ID starts with the code. */
async function moveMembers(oldId: string, newCode: number) {
  const [listed, inside] = await Promise.all([
    getDocs(query(collection(db, "agency_members"), where("agencyId", "in", bothTypes(oldId)))),
    getDocs(collection(db, "agencies", oldId, "members")),
  ]);
  const moves = [
    ...listed.docs.map((d) => ({
      from: d.ref,
      to: doc(
        db,
        "agency_members",
        d.id.startsWith(`${oldId}_`) ? `${newCode}${d.id.slice(oldId.length)}` : d.id
      ),
      data: { ...d.data(), agencyId: String(newCode) } as Record<string, unknown>,
    })),
    ...inside.docs.map((d) => ({
      from: d.ref,
      to: doc(db, "agencies", String(newCode), "members", d.id),
      data: d.data() as Record<string, unknown>,
    })),
  ];
  for (let i = 0; i < moves.length; i += CHUNK) {
    const batch = writeBatch(db);
    moves.slice(i, i + CHUNK).forEach((m) => {
      batch.set(m.to, m.data);
      if (m.to.path !== m.from.path) batch.delete(m.from);
    });
    await batch.commit();
  }
}

/**
 * Gives one agency its new code. The agency document moves in one step, so its
 * coins, commission and host list are never missing or doubled, even if a gift
 * arrives meanwhile. Returns how many other documents were changed.
 */
export async function applyCodeChange(change: CodeChange): Promise<number> {
  const { docId, oldCode, newCode } = change;
  const oldCodes = docId ? [docId, oldCode] : [oldCode];
  const links = await findLinks(oldCodes, newCode);
  const first = links.slice(0, CHUNK);

  await runTransaction(db, async (tx) => {
    if (docId) {
      const oldRef = doc(db, "agencies", docId);
      const newRef = doc(db, "agencies", String(newCode));
      const [oldSnap, newSnap] = await Promise.all([tx.get(oldRef), tx.get(newRef)]);
      if (!oldSnap.exists()) throw new Error(`Agency ${oldCode} no longer exists`);
      if (newSnap.exists()) throw new Error(`Code ${newCode} was just taken`);
      const data = oldSnap.data();
      tx.set(newRef, {
        ...data,
        agencyId: typeof data.agencyId === "string" ? String(newCode) : newCode,
        previousAgencyCode: oldCode,
        previousAgencyDocId: docId,
        codeMovePending: true,
      });
      tx.delete(oldRef);
    }
    first.forEach((l) => tx.update(l.ref, l.fields));
  });

  await moveLinks(links.slice(CHUNK));
  if (docId) await finishMove(docId, oldCode, newCode);
  return links.length;
}

/** Moves members and anything that came in with the old code meanwhile. */
async function finishMove(docId: string, oldCode: string, newCode: number) {
  await moveMembers(docId, newCode);
  await moveLinks(await findLinks([docId, oldCode], newCode));
  const batch = writeBatch(db);
  batch.update(doc(db, "agencies", String(newCode)), { codeMovePending: deleteField() });
  await batch.commit();
}

/** Completes changes that were cut off (page closed, no internet). */
export async function finishInterruptedChanges(): Promise<number> {
  const snap = await getDocs(query(collection(db, "agencies"), where("codeMovePending", "==", true)));
  for (const d of snap.docs) {
    const data = d.data();
    await finishMove(String(data.previousAgencyDocId), String(data.previousAgencyCode), Number(d.id));
  }
  return snap.size;
}

/** The agency that has [code] now, if any. */
export async function agencyWithCode(code: string): Promise<{ docId: string; name: string } | null> {
  const snap = await getDoc(doc(db, "agencies", code));
  if (!snap.exists()) return null;
  return { docId: code, name: String(snap.data().name ?? snap.data().agencyName ?? "—") };
}

/**
 * Gives one agency a chosen 3-digit code. If another agency has it, that one
 * first moves to a free random code. Returns that agency's new code.
 */
export async function setAgencyCode(docId: string, code: string): Promise<{ otherName: string; otherCode: number } | null> {
  if (!isThreeDigitCode(code)) throw new Error("The code must be 3 digits, 100 to 999");
  if (docId === code) return null;
  // An unfinished move still looks for its old code; it has to end before that
  // code goes to somebody else.
  await finishInterruptedChanges();
  const own = await getDoc(doc(db, "agencies", docId));
  if (!own.exists()) throw new Error("This agency was not found");

  const other = await agencyWithCode(code);
  let moved: { otherName: string; otherCode: number } | null = null;
  if (other) {
    const otherCode = await newAgencyCode();
    await applyCodeChange({ docId: code, oldCode: code, newCode: otherCode, name: other.name });
    moved = { otherName: other.name, otherCode };
  }
  if (await hasOldLinks(code)) throw new Error(`Hosts of a deleted agency still have code ${code}. Choose another one.`);
  await applyCodeChange({
    docId,
    oldCode: String(own.data().agencyId ?? docId),
    newCode: Number(code),
    name: String(own.data().name ?? "—"),
  });
  return moved;
}
