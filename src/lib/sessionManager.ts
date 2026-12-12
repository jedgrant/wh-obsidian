/**
 * Session Manager — Obsidian Plugin
 *
 * Counts a save the way the web app does. The per-save session arithmetic is
 * the web app's own `sessionUpdate`; everything around it — how much history
 * is loaded, the date a save is counted against, sprint attribution and the
 * project ledger write — follows the web app's useChapterUpdater, through the
 * shared helpers in packages/utils/src/externalTracking.ts.
 *
 * Each vault file is a chapter (chapterId = hashed file path), so chapterId is
 * passed explicitly rather than using projectId as the chapter.
 *
 * THE PROJECT LEDGER
 * There are no chapter documents for these projects: `chapterWords`, keyed by
 * file, is the only copy of the counts. It is written one entry at a time
 * (buildExternalLedgerUpdate), never as a whole map — a whole-map write
 * reverts every file another device has saved since this one last read the
 * project. The web app refuses to recount projects like this one by their
 * `app` field; if you add a new value to `WritingApp`, add it to
 * EXTERNALLY_TRACKED_APPS in packages/utils/src/chapterBacked.ts.
 * History: documentation/planning/word-count-corrections.md §10.
 */

import { orgDocStamp } from "@writinghabit/utils/src/orgMode";
import type { Session, SessionData, SessionChange, Project, User, SprintModel } from "@writinghabit/models";
import {
  sessionUpdate,
  getAllCounts,
  checkIncrementalUpdate,
  getSessionsDateRanges,
  buildExternalLedgerUpdate,
  buildSprintUpdateFromSessions,
  isSprintLive,
  isSprintScoringOpen,
} from "@writinghabit/utils";
import { Timestamp, doc, getDoc } from "firebase/firestore";
import { db } from "../config/firebase";
import dayjs from "dayjs";
import { fetchSessionData, persistSession } from "../store/sessions";
import { getProject, updateProjectFields, createProject } from "../store/project";
import {
  checkShouldUpdateLeaderboard,
  updateAllLeaderboards,
  createUserLeaderboardIfNeeded,
} from "./leaderboardManager";
import { getSprintFlush, updateSprint } from "./sprintManager";

let pendingLBTypedWords = 0;

// In-memory cache of the active sprint, kept in sync by SprintContext.
// No persistence needed — the sprint is reloaded from Firestore on every plugin start.
let _activeSprintCache: SprintModel | undefined;

export function setActiveSprintCache(sprint: SprintModel | null): void {
  _activeSprintCache = sprint ?? undefined;
}

function getActiveSprint(): SprintModel | null {
  return isSprintLive(_activeSprintCache) ? _activeSprintCache! : null;
}

export interface UpdateSessionParams {
  userId: string;
  projectId: string;
  /** Stable hash-based ID for the specific file being edited */
  chapterId: string;
  documentTitle: string;
  /** Title of the active chapter/file (e.g. file.basename in Obsidian) */
  chapterTitle?: string;
  totalWordCount: number;
  content: string;
  sessionChange: SessionChange;
  sessionData?: SessionData;
  project?: Project;
  user: User;
}

export interface UpdateSessionResult {
  success: boolean;
  noChange?: boolean;
  session?: Session;
  allSessions?: SessionData;
  leaderboardUpdated?: boolean;
  updatedProject?: Project;
  /** False when the session history could not be loaded — do not keep allSessions. */
  historyComplete?: boolean;
  error?: string;
}

export async function updateSession(
  params: UpdateSessionParams,
  optimisticUpdate?: (session: Session, allSessions: SessionData, project?: Project) => void
): Promise<UpdateSessionResult> {
  try {
    const {
      userId,
      projectId,
      chapterId,
      documentTitle,
      chapterTitle,
      totalWordCount,
      content,
      sessionChange,
      user,
    } = params;

    // Every count in this save is taken against this date, as the web app's
    // useChapterUpdater does, so a save straddling midnight stays in one day.
    const lockedDate = dayjs().format("YYYY-MM-DD");

    // When the history cannot be loaded the session is still recorded, but
    // nothing recomputed from the whole history is written from it — the
    // leaderboards, the sprint, this file's minutes — and the caller must not
    // keep it, so the next save loads again.
    let historyComplete = true;
    let sessionData: SessionData;
    if (params.sessionData) {
      sessionData = params.sessionData;
    } else {
      const fetched = await fetchSessionData(userId, projectId);
      historyComplete = fetched !== null;
      sessionData = fetched ?? { all: {}, flattened: [], today: [] };
    }

    const project: Project = params.project ??
      (await getProject(projectId)) ?? ({
        id: projectId,
        userId,
        words: totalWordCount,
        title: documentTitle,
      } as unknown as Project);

    const sprint = getActiveSprint();

    const chapter = {
      id: chapterId,
      projectId,
      userId,
      words: totalWordCount,
      html: content,
      content,
    } as unknown as Parameters<typeof sessionUpdate>[0]["chapter"];

    const result = await sessionUpdate({
      newChapterWordCount: totalWordCount,
      sessionData,
      chapter,
      user,
      project,
      sprint,
      splitChapter: false,
      pastedContent: (sessionChange.insert ?? 0) > 0,
      sessionChange,
    });

    if (result.noChange) {
      return {
        success: true,
        noChange: true,
        allSessions: result.allSessionData,
        leaderboardUpdated: false,
        historyComplete,
      };
    }

    if (!result.session || !result.allSessionData) {
      return { success: false, error: "sessionUpdate returned no data" };
    }

    const sessionDate = dayjs(result.session.startingTime).format("YYYY-MM-DD");
    const enrichedSession: Session = { ...result.session, sessionDate };
    const enrichedFlattened = result.allSessionData.flattened.map((s) =>
      s.id === enrichedSession.id ? enrichedSession : s
    );
    const enrichedRanges = getSessionsDateRanges(enrichedFlattened);
    const allSessionData: SessionData = {
      ...result.allSessionData,
      flattened: enrichedFlattened,
      current: enrichedSession,
      ...enrichedRanges,
    };

    // This file's minutes across its whole session history — left as they
    // are when that history did not load.
    const chapterMinutes = historyComplete
      ? Math.round(
          allSessionData.flattened
            .filter((s) => s.chapterId === chapterId)
            .reduce((sum, s) => sum + (s.totalMinutes ?? 0), 0) * 10
        ) / 10
      : undefined;

    // project.words = sum of chapterWords for "full"-tracked files.
    // "stats" files contribute to daily stats / leaderboard but not project total.
    const ledger = buildExternalLedgerUpdate(project, [
      {
        chapterId,
        words: totalWordCount,
        minutes: chapterMinutes,
        title: chapterTitle ?? documentTitle,
      },
    ]);
    const projectTotal = ledger.project.words ?? 0;
    let updatedProject: Project = { ...ledger.project, title: documentTitle };

    if (optimisticUpdate) {
      optimisticUpdate(enrichedSession, allSessionData, updatedProject);
    }

    persistSession(userId, projectId, enrichedSession).catch((err) =>
      console.error("[SessionManager] session persist failed:", err)
    );

    // The web editor's handleSprintUpdate: sprint words are the sessions
    // tagged with the sprint, so nothing written before it began can count.
    // A solo sprint has one writer, so there is nothing to pace; write as before.
    if (sprint?.id && historyComplete && sprint.pve) {
      const sprintUpdate = buildSprintUpdateFromSessions({
        sprint,
        userId,
        projectId,
        sessions: allSessionData.flattened,
      });
      if (sprintUpdate) {
        updateSprint(sprint.id, sprintUpdate).catch((err) =>
          console.error("[SessionManager] sprint update failed:", err)
        );
      }
    }
    // Multiplayer: paced through the shared flush scheduler.
    else if (sprint?.id && historyComplete && isSprintScoringOpen(sprint)) {
      const flush = getSprintFlush(sprint, userId);
      flush.push(
        buildSprintUpdateFromSessions({
          sprint,
          userId,
          projectId,
          sessions: allSessionData.flattened,
          participant: flush.effective(sprint[userId]),
        })
      );
    }

    const { create } = checkIncrementalUpdate(project, projectTotal);
    if (create) {
      createUserLeaderboardIfNeeded(userId, user, project.manuallyTracked || false).catch(
        () => {}
      );
    }

    pendingLBTypedWords += sessionChange.add;

    let leaderboardUpdated = false;
    let leaderboardFields: Partial<Project> = {};
    const lb = await checkShouldUpdateLeaderboard(project, allSessionData);
    if (!historyComplete) {
      console.warn("[SessionManager] Session history unavailable — leaderboards not updated this save");
    } else if (lb.shouldUpdate) {
      const snapshot = pendingLBTypedWords;
      pendingLBTypedWords = 0;
      const lbResult = await updateAllLeaderboards(
        userId,
        projectId,
        user,
        updatedProject,
        allSessionData,
        { lockedDate, projectTotal },
        snapshot
      );
      leaderboardUpdated = lbResult.success;
      if (lbResult.success) {
        leaderboardFields = {
          lastLBUpdate: Timestamp.now() as unknown as string,
          lastLBWords: getAllCounts(allSessionData, lockedDate).dayNetWords,
        };
        updatedProject = { ...updatedProject, ...leaderboardFields };
      }
    }

    const wordsChanged = project.words !== projectTotal;
    const titleChanged = project.title !== documentTitle;
    const chapterWordsChanged = project.chapterWords?.[chapterId] !== totalWordCount;
    if (wordsChanged || titleChanged || chapterWordsChanged || leaderboardUpdated) {
      updateProjectFields(projectId, ledger.fields, {
        title: documentTitle,
        ...leaderboardFields,
      });
    }

    return {
      success: true,
      session: enrichedSession,
      allSessions: allSessionData,
      leaderboardUpdated,
      updatedProject,
      historyComplete,
    };
  } catch (err: unknown) {
    console.error("[SessionManager] updateSession failed:", err);
    return {
      success: false,
      error: (err as Error).message ?? "Unknown error",
    };
  }
}

export async function ensureProjectExists(
  projectId: string,
  vaultName: string,
  userId: string
): Promise<Project> {
  const existing = await getProject(projectId);
  if (existing) return existing;

  // A private org's (a school's) member: the project carries their org's
  // stamp, which the rules require and which keeps it out of public lists.
  const owner = (await getDoc(doc(db, "users", userId))).data() as
    | { orgPrivate?: boolean; organizationId?: string }
    | undefined;

  const newProject: Partial<Project> = {
    ...orgDocStamp(owner),
    id: projectId,
    userId,
    title: vaultName,
    words: 0,
    manuallyTracked: false,
    app: "obsidian",
    prompt: false,
    tags: [],
    type: 0,
    status: "writing" as Project["status"],
    hasAccess: [userId],
  };

  await createProject(projectId, newProject);
  return newProject as Project;
}
