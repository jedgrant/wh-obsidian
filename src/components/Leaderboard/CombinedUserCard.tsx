import React from "react";
import { CombinedUserCard as SharedCombinedUserCard } from "@writinghabit/ui";
import { CombinedLeaderboard, LeaderboardPeriod } from "@writinghabit/models";
import { useGlobalData } from "../../context/GlobalDataProvider";
import { Typography } from "@mui/material";

interface Props {
  userLeaderboard: CombinedLeaderboard;
  rank: number;
  value: number;
  secondaryValue: number;
  period?: LeaderboardPeriod;
  admin?: boolean;
}

export default function CombinedUserCard({
  userLeaderboard,
  rank,
  value,
  secondaryValue,
  period = "monthlyLeaderboard",
  admin,
}: Props) {
  const { user } = useGlobalData();

  // The plugin has no profile pages yet, so a click on a writer does nothing.
  const handleProfileClick = () => {};

  return (
    <SharedCombinedUserCard
      userLeaderboard={userLeaderboard}
      rank={rank}
      value={value}
      secondaryValue={secondaryValue}
      currentUserId={user?.id}
      period={period}
      onProfileClick={handleProfileClick}
      admin={admin}
      renderValueDisplay={(props) => (
        <Typography
          variant="body2"
          pl={2}
          mt={-1}
          color="text.secondary"
          component="div"
        >
          {props.value?.toLocaleString()} words
        </Typography>
      )}
    />
  );
}
