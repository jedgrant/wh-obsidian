/**
 * Public Sprints List - Shows available public sprints
 */

import React from "react";
import { PublicSprints as SharedPublicSprints } from "@writinghabit/ui";
import { useSprint } from "../../context/SprintContext";
import { useGlobalData } from "../../context/GlobalDataProvider";
import {
  leaveSprint,
  deleteSprint,
  startSprintNow,
} from "../../lib/sprintManager";
import { SprintModel } from "@writinghabit/models";

interface Props {
  onJoin?: (code: string) => void | Promise<void>;
}

export default function PublicSprints({ onJoin }: Props) {
  const { publicSprints } = useSprint();
  const { user } = useGlobalData();

  if (!publicSprints || publicSprints.length < 1) return null;

  const handleJoin = (code: string) => {
    onJoin?.(code);
  };

  const handleEndEarly = (id: string) => {
    deleteSprint(id);
  };

  // A transaction from the server's copy: a group monster is sized for
  // everyone in the room, including a writer who joined a second ago.
  const handleStart = async (sprint: SprintModel) => {
    if (sprint.id && user) await startSprintNow(sprint.id, user.id);
  };

  const handleLeave = (sprint: SprintModel) => {
    if (user) leaveSprint(sprint, user);
  };

  return (
    <SharedPublicSprints
      publicSprints={publicSprints}
      user={user!}
      onJoin={handleJoin}
      onEndEarly={handleEndEarly}
      onStart={handleStart}
      onLeave={handleLeave}
    />
  );
}

