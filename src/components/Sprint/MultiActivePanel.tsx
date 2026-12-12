/**
 * Multi Active Panel - Multiplayer Sprint UI for Chrome Extension
 *
 * Displays active multiplayer sprint with participants
 * Uses shared UI components with extension Context state
 */

import React, { useCallback, useEffect, useMemo, useRef } from "react";
import {
  Box,
  Stack,
  Button,
  Theme,
  Typography,
  Paper,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { Delete } from "@mui/icons-material";
import { useSprint } from "../../context/SprintContext";
import { useGlobalData } from "../../context/GlobalDataProvider";
import { deleteSprint, finishSprint } from "../../lib/sprintManager";
import { ParticipantList } from "@writinghabit/ui";
import { useSprintTimer } from "@writinghabit/hooks";
import {
  Participant,
  getSprintGroupTotal,
  groupMonsterPace,
  isGroupMonsterSprint,
  isSprintGoalReached,
} from "@writinghabit/models";
import MultiVictory from "./MultiVictory";

export default function MultiActivePanel() {
  const { user } = useGlobalData();
  const { sprint, setSprintComplete } = useSprint();
  const theme = useTheme() as Theme;

  // Final counts, then a single claim for the whole room — this client no
  // longer writes `complete` itself. See finishSprint in lib/sprintManager.
  // Lets the owner claim as soon as the room's final counts are in.
  const sprintRef = useRef(sprint);
  sprintRef.current = sprint;
  const handleSprintComplete = useCallback(
    async (reason: "time" | "goal" = "time") => {
      if (!sprint || !user) return;
      setSprintComplete({ ...sprint, complete: true });
      await finishSprint(sprint, user.id, reason, () => sprintRef.current ?? null);
    },
    [sprint, user, setSprintComplete]
  );

  const { time, totalSeconds } = useSprintTimer(sprint ?? null, () => handleSprintComplete("time"));

  const participants: Participant[] = useMemo(() => {
    if (!sprint) return [];
    const result: Participant[] = [];
    sprint.participantIds.forEach((id) => {
      if (sprint[id]) result.push(sprint[id]);
    });
    
    return result;
  }, [sprint]);

  // Check for word goal completion
  useEffect(() => {
    if (!sprint || !participants.length) return;
    // The shared check the web app uses: the top writer for a race, the
    // whole room's total for a group monster.
    if (isSprintGoalReached(sprint)) {
      handleSprintComplete("goal");
    }
  }, [sprint, participants, handleSprintComplete]);

  if (!user || !sprint) return null;
  const groupMonster = isGroupMonsterSprint(sprint);

  const color =
    totalSeconds < 60 ? "error" : totalSeconds < 120 ? "warning" : "primary";

  const handleDelete = () => {
    if (sprint.id && user.id === sprint.owner) {
      deleteSprint(sprint.id);
    }
  };

  return (
    <Box component={Paper} p={2}>
      <Stack direction="row" spacing={2} sx={{ mt: -0.5 }}>
        <Box sx={{ minWidth: 100 }}>
          <Typography color="text.secondary" variant="button">
            {groupMonster ? "Health" : "Goal"}
          </Typography>
          <Typography variant="h5" mt={-0.5} color="inherit">
            {groupMonster
              ? `${Math.max(0, sprint.goal - getSprintGroupTotal(sprint)).toLocaleString()} HP`
              : `${sprint?.goal} words`}
          </Typography>
        </Box>
        <Box sx={{ flexGrow: 1 }}>
          <Typography color="text.secondary" variant="button">
            Time
          </Typography>
          <Typography
            variant="h5"
            mt={-0.5}
            color={totalSeconds < 60 ? "error" : "inherit"}
            fontWeight={totalSeconds < 120 ? "bold" : "100"}
          >
            {time}
          </Typography>
        </Box>
        {user.id === sprint?.owner && (
          <Box>
            <Button
              size="small"
              color="inherit"
              variant="contained"
              disableElevation
              onClick={handleDelete}
              sx={{
                minWidth: "auto",
                px: 0.2,
              }}
            >
              <Delete sx={{ fontSize: 18 }} />
            </Button>
          </Box>
        )}
      </Stack>
      {participants?.length > 0 && (
        <ParticipantList
          participants={participants}
          // A group monster's bars fill at each writer's share of it.
          goalWords={groupMonster ? groupMonsterPace(sprint) * sprint.duration : sprint.goal}
          maxHeight={180}
        />
      )}
    </Box>
  );
}