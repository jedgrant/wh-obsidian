/**
 * Leaderboard Manager — Obsidian Plugin
 *
 * Started as a copy of apps/word-addin/src/lib/leaderboardManager.ts; the
 * 2026-09-30 counting fixes (locked date, manuscript rawTotal) are not in it.
 * No chrome-specific dependencies — uses the same Firestore db instance.
 */

import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
} from "firebase/firestore";
import { db } from "../config/firebase";
import type {
  Project,
  User,
  SessionData,
  UserLeaderboard,
  CombinedLeaderboard,
} from "@writinghabit/models";
import {
  shouldUpdateLeaderboard,
  buildProjectUpdateData,
  buildDailyLeaderboardData,
  buildCombinedLeaderboardData,
  getAllCounts,
  initializeUserLeaderboard,
  initializeCombinedLeaderboard,
} from "@writinghabit/utils";
import dayjs from "dayjs";
import {
  leaderboardScopeOf,
  scopeKeepsTopLevelDoc,
  scopeRowRef,
  scopeRowStamp,
} from "@writinghabit/store";

let _userLeaderboardCreatedThisSession = false;

export async function checkShouldUpdateLeaderboard(
  project: Project,
  allSessionData: SessionData
): Promise<{
  shouldUpdate: boolean;
  incrementalWords: number;
  create: boolean;
  totalWords: number;
}> {
  const counts = getAllCounts(allSessionData);
  const totalWords = counts.allWords;
  const { shouldUpdate, incrementalWords, create } = shouldUpdateLeaderboard(
    project,
    allSessionData
  );
  return { shouldUpdate, incrementalWords, create, totalWords };
}

export async function createUserLeaderboardIfNeeded(
  userId: string,
  user: User,
  manuallyTracked: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    // A school member has no top-level document (it carries their name and is
    // listed unfiltered). See scopeKeepsTopLevelDoc in @writinghabit/store.
    if (!scopeKeepsTopLevelDoc(leaderboardScopeOf(user))) return { success: true };
    const ref = doc(db, "userLeaderboard", userId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const leaderboard = initializeUserLeaderboard({ user, manuallyTracked });
      await setDoc(ref, { ...leaderboard, lastUpdated: serverTimestamp() });
    }
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

/**
 * What one save is counted against. Held fixed for the whole save, as the web
 * app's useChapterUpdater does with its lockedDate, so a save that crosses
 * midnight does not write today's counts under tomorrow's keys.
 */
export interface LeaderboardSaveContext {
  /** YYYY-MM-DD */
  lockedDate: string;
  /**
   * The manuscript total — project.words after this save. Written to
   * `rawTotal` and `dailyProjectTotal`, which are manuscript-derived and must
   * never carry a session count. See documentation/reference/word-recounting.md.
   */
  projectTotal: number;
}

export async function updateDailyLeaderboard(
  userId: string,
  user: User,
  project: Project,
  allSessionData: SessionData,
  { lockedDate }: LeaderboardSaveContext
): Promise<{ success: boolean; error?: string }> {
  try {
    const counts = getAllCounts(allSessionData, lockedDate);
    const id = dayjs(lockedDate).format("YYYY-M-D");
    // A school member's rows are their school's, stamped with it.
    const scope = leaderboardScopeOf(user);
    const ref = scopeRowRef(db, scope, "daily", userId, id);
    const snap = await getDoc(ref);
    let existing: UserLeaderboard | undefined;
    if (snap.exists()) existing = snap.data() as UserLeaderboard;

    const data = { ...buildDailyLeaderboardData(user, project, counts, existing), id };
    if (existing) {
      await updateDoc(ref, { ...data, ...scopeRowStamp(scope), lastUpdated: serverTimestamp() });
    } else {
      await setDoc(ref, { ...data, ...scopeRowStamp(scope), lastUpdated: serverTimestamp() });
    }
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function updateCombinedLeaderboard(
  userId: string,
  user: User,
  projectId: string,
  project: Project,
  allSessionData: SessionData,
  { lockedDate, projectTotal }: LeaderboardSaveContext,
  incrementalTypedWords?: number
): Promise<{ success: boolean; error?: string; removed?: boolean }> {
  try {
    const counts = getAllCounts(allSessionData, lockedDate);
    const currentYear = dayjs(lockedDate).format("YYYY");
    const scope = leaderboardScopeOf(user);
    const ref = scopeRowRef(db, scope, "combined", userId, currentYear);

    const snap = await getDoc(ref);
    let existing: CombinedLeaderboard;
    if (snap.exists()) {
      existing = snap.data() as CombinedLeaderboard;
      // The writer took this project's words off their leaderboard; the rules
      // refuse putting them back, so neither row is written.
      if (existing.removedProjectIds?.includes(projectId)) return { success: true, removed: true };
    } else {
      existing = initializeCombinedLeaderboard({
        user,
        manuallyTracked: project.manuallyTracked || false,
      });
    }

    const previousTotal = existing.projectCounts?.[projectId]?.total || 0;
    const newWords = counts.yearWords - previousTotal;

    const { updateData, updatedLeaderboard, errors, hasErrors } =
      buildCombinedLeaderboardData({
        userName: user.userName,
        projectTitle: project.title,
        projectColor: project.color,
        projectId,
        values: counts,
        manuallyTracked: project.manuallyTracked || false,
        projectTotal,
        allSessionData,
        existingLeaderboard: existing,
        date: dayjs(lockedDate).toDate(),
        newWords,
        incrementalTypedWords,
      });

    if (hasErrors && errors && errors.length > 0) {
      console.error("[LeaderboardManager] Validation errors:", errors);
      return { success: false, error: errors.join("; ") };
    }

    if (snap.exists()) {
      await updateDoc(ref, { ...updateData, ...scopeRowStamp(scope), lastUpdated: serverTimestamp() });
    } else {
      await setDoc(ref, { ...updatedLeaderboard, ...scopeRowStamp(scope), lastUpdated: serverTimestamp() });
    }
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function updateAllLeaderboards(
  userId: string,
  projectId: string,
  user: User,
  project: Project,
  allSessionData: SessionData,
  context: LeaderboardSaveContext,
  incrementalTypedWords?: number
): Promise<{ success: boolean; errors: string[]; updated: string[] }> {
  const errors: string[] = [];
  const updated: string[] = [];

  if (!_userLeaderboardCreatedThisSession) {
    await createUserLeaderboardIfNeeded(userId, user, project.manuallyTracked || false);
    _userLeaderboardCreatedThisSession = true;
  }

  const combinedResult = await updateCombinedLeaderboard(
    userId,
    user,
    projectId,
    project,
    allSessionData,
    context,
    incrementalTypedWords
  );
  // Combined first: it reads the year's row, which says whether this
  // project's words were removed. If so, the daily row is left alone too.
  if (combinedResult.removed) return { success: true, errors, updated };
  if (combinedResult.success) updated.push("combined");
  else if (combinedResult.error) errors.push(`Combined: ${combinedResult.error}`);

  const dailyResult = await updateDailyLeaderboard(userId, user, project, allSessionData, context);
  if (dailyResult.success) updated.push("daily");
  else if (dailyResult.error) errors.push(`Daily: ${dailyResult.error}`);

  return { success: errors.length === 0, errors, updated };
}
