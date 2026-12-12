/**
 * Session store — Obsidian Plugin
 *
 * Reads and writes session documents under `projects/{projectId}/sessions/{monthYear}`.
 */

import { collection, doc, getDocs, updateDoc, setDoc } from "firebase/firestore";
import { db } from "../config/firebase";
import type { Session, SessionData, SessionDoc } from "@writinghabit/models";
import { sessionDataFromMonthDocs } from "@writinghabit/utils";
import dayjs from "dayjs";

export function generateSessionId(date?: Date): string {
  return dayjs(date).format("MM-YYYY");
}

/**
 * Every session this writer has on the project, as the web app loads them.
 *
 * All months, not the recent ones: each save rewrites the project's yearly
 * leaderboard totals from whatever is loaded here, so a partial history
 * writes a partial year. See sessionDataFromMonthDocs.
 */
export async function fetchSessionData(
  userId: string,
  projectId: string
): Promise<SessionData | null> {
  try {
    const snapshot = await getDocs(collection(db, `projects/${projectId}/sessions`));
    return sessionDataFromMonthDocs(
      snapshot.docs.map((d) => ({ id: d.id, data: d.data() as SessionDoc })),
      userId
    );
  } catch (err) {
    // null, not an empty history: counting from nothing writes a yearly total
    // of today's sessions. See historyComplete in lib/sessionManager.ts.
    console.error("[sessions store] fetchSessionData failed:", err);
    return null;
  }
}

export async function persistSession(
  userId: string,
  projectId: string,
  session: Session
): Promise<void> {
  const monthYear = generateSessionId(
    session.startingTime ? new Date(session.startingTime) : undefined
  );
  const ref = doc(db, `projects/${projectId}/sessions/${monthYear}`);
  const sessionId = session.id as string;
  const updatePath = `${userId}.${sessionId}`;

  const sessionToSave = Object.fromEntries(
    Object.entries({
      ...session,
      userId,
      sessionDate: dayjs(session.startingTime).format("YYYY-MM-DD"),
    }).filter(([, v]) => v !== undefined)
  );

  try {
    await updateDoc(ref, { [updatePath]: sessionToSave });
  } catch {
    // Document doesn't exist yet — create it
    await setDoc(ref, { [userId]: { [sessionId]: sessionToSave } }, { merge: true });
  }
}
