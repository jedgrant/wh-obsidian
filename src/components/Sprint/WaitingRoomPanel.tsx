/**
 * Waiting Room Panel - Multiplayer Sprint Waiting UI
 *
 * Shows while waiting for sprint to start
 */

import React from "react";
import { Box, Paper } from "@mui/material";
import { deleteField } from "firebase/firestore";
import { useSprint } from "../../context/SprintContext";
import { useGlobalData } from "../../context/GlobalDataProvider";
import { updateSprint, deleteSprint, startSprintNow } from "../../lib/sprintManager";
import { WaitingRoomContent } from "@writinghabit/ui";

export default function WaitingRoomPanel() {
  const { user } = useGlobalData();
  const { sprint } = useSprint();

  if (!user || !sprint) return null;

  const handleStart = async () => {
    // A transaction from the server's copy: a group monster is sized for
    // everyone in the room, including a writer who joined a second ago.
    if (sprint.owner === user.id && sprint.id) {
      await startSprintNow(sprint.id, user.id);
    }
  };

  const handleEndEarly = () => {
    if (sprint.id) deleteSprint(sprint.id);
  };

  const removeParticipant = async (userId: string) => {
    if (!sprint.id) return;
    await updateSprint(sprint.id, {
      participantIds: sprint.participantIds.filter((id) => id !== userId),
      [userId]: deleteField(),
    });
  };

  return (
    <Box component={Paper} p={2}>
      <WaitingRoomContent
        sprint={sprint}
        user={user}
        onStart={handleStart}
        onEndEarly={handleEndEarly}
        onRemoveParticipant={removeParticipant}
      />
    </Box>
  );
}
