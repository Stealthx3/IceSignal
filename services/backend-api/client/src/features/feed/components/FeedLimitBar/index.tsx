import { HStack, Text, VisuallyHidden, Icon } from "@chakra-ui/react";
import { FaTriangleExclamation } from "react-icons/fa6";
import { useUserFeeds } from "../../hooks";
import { feedLimitCountInput } from "../../utils/feedLimitCountInput";
import { formatFeedLimit } from "../../utils/formatFeedLimit";
import { useFeedScope } from "../../contexts/FeedScopeContext";
import { useDiscordUserMe } from "../../../discordUser";

interface FeedLimitBarProps {
  showOnlyWhenConstrained?: boolean;
}

export const FeedLimitBar = ({
  showOnlyWhenConstrained = false,
}: FeedLimitBarProps) => {
  // In workspace scope the count is the workspace's (the scoped useUserFeeds) and the
  // limit comes from the workspace; in personal scope it's the user's.
  const scope = useFeedScope();
  const isWorkspaceScope = !!scope.workspaceId;
  const { data: userFeedsData } = useUserFeeds(
    feedLimitCountInput(scope.workspaceId),
  );
  const { data: discordUserMe } = useDiscordUserMe();

  const currentCount = userFeedsData?.total;
  const maxCount = isWorkspaceScope
    ? scope.maxFeeds
    : discordUserMe?.maxUserFeeds;

  if (currentCount === undefined || maxCount === undefined) {
    return null;
  }

  const remaining = maxCount - currentCount;
  const isAtLimit = remaining <= 0;
  const nearLimitThreshold = Math.min(3, Math.floor(maxCount * 0.2));
  const isNearLimit = !isAtLimit && remaining <= nearLimitThreshold;

  if (showOnlyWhenConstrained && !isAtLimit && !isNearLimit) {
    return null;
  }

  if (isAtLimit) {
    return (
      <HStack role="status">
        <Icon
          as={FaTriangleExclamation}
          color="text.error"
          aria-hidden="true"
        />
        <Text color="text.error" fontWeight="semibold">
          Feed limit reached ({currentCount}/{maxCount}). Remove a feed to add
          another. The person who runs this IceSignal can change the limit.
        </Text>
      </HStack>
    );
  }

  if (isNearLimit) {
    return (
      <HStack role="status">
        <Icon
          as={FaTriangleExclamation}
          color="text.warning"
          aria-hidden="true"
        />
        <Text color="text.warning" fontWeight="semibold">
          <VisuallyHidden>Warning:</VisuallyHidden>
          Feed Limit: {currentCount}/{maxCount} · {remaining} remaining
        </Text>
      </HStack>
    );
  }

  return (
    <Text role="status" fontWeight="semibold">
      Feed Limit: {formatFeedLimit(currentCount, maxCount)}
    </Text>
  );
};
