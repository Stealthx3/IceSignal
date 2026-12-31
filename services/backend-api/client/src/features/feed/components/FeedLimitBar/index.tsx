import { HStack, Text, VisuallyHidden, Icon, Stack } from "@chakra-ui/react";
import { FaTriangleExclamation } from "react-icons/fa6";
import { useUserFeeds } from "../../hooks";
import { feedLimitCountInput } from "../../utils/feedLimitCountInput";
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
  const premiumCount = userFeedsData?.premiumFeedCount ?? 0;
  const maxPremiumCount = userFeedsData?.premiumFeedLimit;

  if (
    currentCount === undefined ||
    maxCount === undefined ||
    maxPremiumCount === undefined
  ) {
    return null;
  }

  const remaining = maxCount - currentCount;
  const isAtLimit = remaining <= 0;
  const nearLimitThreshold = Math.min(3, Math.floor(maxCount * 0.2));
  const isNearLimit = !isAtLimit && remaining <= nearLimitThreshold;
  const premiumRemaining = maxPremiumCount - premiumCount;
  const isAtPremiumLimit =
    premiumRemaining <= 0 && (maxPremiumCount > 0 || premiumCount > 0);
  const premiumNearLimitThreshold = Math.min(
    3,
    Math.floor(maxPremiumCount * 0.2),
  );
  const isNearPremiumLimit =
    premiumRemaining > 0 && premiumRemaining <= premiumNearLimitThreshold;

  if (
    showOnlyWhenConstrained &&
    !isAtLimit &&
    !isNearLimit &&
    !isAtPremiumLimit &&
    !isNearPremiumLimit
  ) {
    return null;
  }

  if (isAtLimit) {
    return (
      <Stack gap={1}>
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
        <PremiumLimit
          currentCount={premiumCount}
          maxCount={maxPremiumCount}
          isAtLimit={isAtPremiumLimit}
          isNearLimit={isNearPremiumLimit}
        />
      </Stack>
    );
  }

  if (isNearLimit) {
    return (
      <Stack gap={1}>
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
        <PremiumLimit
          currentCount={premiumCount}
          maxCount={maxPremiumCount}
          isAtLimit={isAtPremiumLimit}
          isNearLimit={isNearPremiumLimit}
        />
      </Stack>
    );
  }

  return (
    <Stack gap={1}>
      <Text role="status" fontWeight="semibold">
        Feed Limit: {currentCount}/{maxCount}
      </Text>
      <PremiumLimit
        currentCount={premiumCount}
        maxCount={maxPremiumCount}
        isAtLimit={isAtPremiumLimit}
        isNearLimit={isNearPremiumLimit}
      />
    </Stack>
  );
};

const PremiumLimit = ({
  currentCount,
  maxCount,
  isAtLimit,
  isNearLimit,
}: {
  currentCount: number;
  maxCount: number;
  isAtLimit: boolean;
  isNearLimit: boolean;
}) => {
  const remaining = maxCount - currentCount;

  return (
    <HStack role="status" flexWrap="wrap" gap={1}>
      {isAtLimit && (
        <Icon
          as={FaTriangleExclamation}
          color="text.error"
          aria-hidden="true"
        />
      )}
      {isNearLimit && (
        <Icon
          as={FaTriangleExclamation}
          color="text.warning"
          aria-hidden="true"
        />
      )}
      <Text
        color={
          isAtLimit ? "text.error" : isNearLimit ? "text.warning" : undefined
        }
        fontWeight="semibold"
      >
        <VisuallyHidden>
          {isAtLimit ? "Premium feed limit reached: " : ""}
        </VisuallyHidden>
        Premium Feed Limit: {currentCount}/{maxCount}
        {isNearLimit && ` · ${remaining} remaining`}
      </Text>
    </HStack>
  );
};
