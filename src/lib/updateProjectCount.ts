/**
 * Update Project Count
 *
 * Counts user's projects using an aggregation query and updates
 * the user document. Called after creating or deleting projects.
 */

import {
  collection,
  query,
  where,
  getCountFromServer,
  doc,
  updateDoc,
} from "firebase/firestore";
import { db } from "../config/firebase";

/**
 * Count user's projects and update their user document.
 *
 * `projectCount` backs the subscription limit and counts ordinary projects only.
 * Writing-prompt projects are tallied separately in `promptProjectCount` and are
 * not subject to that limit, so they must be excluded here — counting every
 * project (as this used to) inflates the limit for anyone who also uses the web
 * app, which is how counts drifted between the two clients.
 *
 * @param userId - The user's ID
 * @returns The new project count
 */
export async function updateProjectCount(userId: string): Promise<number> {
  try {
    const projectsRef = collection(db, "projects");
    const q = query(
      projectsRef,
      where("userId", "==", userId),
      where("prompt", "==", false)
    );
    const snapshot = await getCountFromServer(q);
    const projectCount = snapshot.data().count;

    const userRef = doc(db, "users", userId);
    await updateDoc(userRef, { projectCount });

    return projectCount;
  } catch (err) {
    console.error("[ProjectCount] Failed to update project count:", err);
    throw err;
  }
}
