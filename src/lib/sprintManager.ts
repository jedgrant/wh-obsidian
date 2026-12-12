/**
 * Sprint Manager — Obsidian Plugin
 * Direct copy of apps/word-addin/src/lib/sprintManager.ts.
 */

import { db } from "../config/firebase";
import { SprintModel, User } from "@writinghabit/models";
import {
  getSprint as getSprintUtil,
  getCompletedSprints as getCompletedSprintsUtil,
  createSprint as createSprintUtil,
  updateSprint as updateSprintUtil,
  deleteSprint as deleteSprintUtil,
  joinSprint as joinSprintUtil,
  startSprintNow as startSprintNowUtil,
  getSprintsSinceDate as getSprintsSinceDateUtil,
  SprintClient,
  SprintFlushScheduler,
  sprintFlushIntervalMs,
} from "@writinghabit/utils";

export async function getSprint(code: string) {
  return getSprintUtil(db, code);
}

export async function getCompletedSprints() {
  return getCompletedSprintsUtil(db);
}

export async function createSprint(sprint: any, owner?: { orgPrivate?: boolean; organizationId?: string } | null) {
  // owner: a school member's sprint must carry their org (sprintOwnerStamp).
  return createSprintUtil(db, sprint, undefined, owner);
}

export async function updateSprint(id: string, data: any) {
  return updateSprintUtil(db, id, data);
}

export async function deleteSprint(id: string) {
  return deleteSprintUtil(db, id);
}

export async function joinSprint(code: string, user: User) {
  return joinSprintUtil(db, code, user);
}

/** The owner's Start: a transaction, so a group monster counts everyone in the room. */
export async function startSprintNow(sprintId: string, userId: string) {
  return startSprintNowUtil(db, sprintId, userId);
}

export async function leaveSprint(sprint: SprintModel, user: User) {
  // Through the sprint client, so held-back words are dropped rather than
  // written after this writer has been removed.
  return sprintClient.leave(sprint, user);
}

export async function getSprintsSinceDate(userId: string, date: Date) {
  return getSprintsSinceDateUtil(db, userId, date);
}

// ── Paced writes, the bell and leaving ─────────────────────────────────────
// Shared with the web app and the Chrome extension: packages/utils/src/sprint/
// sprintClient.ts and documentation/reference/sprints.md. The plugin never
// joins the websocket room, so it uses the shorter, record-only interval.

export const sprintClient = new SprintClient({
  db,
  intervalMs: (participantCount) => sprintFlushIntervalMs(participantCount, false),
});

/** This writer's flush scheduler for the sprint. */
export function getSprintFlush(sprint: SprintModel, userId: string): SprintFlushScheduler {
  return sprintClient.getFlush(sprint, userId);
}

/** The bell: final counts, then the single verified claim. Safe to call twice. */
export async function finishSprint(
  sprint: SprintModel,
  userId: string,
  reason: "time" | "goal" = "time",
  watch?: () => SprintModel | null
): Promise<void> {
  await sprintClient.finish({ sprint, userId, endedAt: Date.now(), reason, watch });
}
