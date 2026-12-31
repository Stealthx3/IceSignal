import { Box, Text } from "@chakra-ui/react";
import { getAvatarColor } from "@/utils/getAvatarColor";

/**
 * The first letter of a feed's domain in a coloured circle. Not the site's own
 * icon: loading that would tell its host, or an icon service, what is followed.
 * Hidden from screen readers, so always show it beside the feed's name.
 */
export const FeedAvatar = ({ domain }: { domain: string }) => {
  const name = domain.replace(/^www\./, "");

  return (
    <Box
      w="32px"
      h="32px"
      borderRadius="full"
      bg={getAvatarColor(name)}
      display="flex"
      alignItems="center"
      justifyContent="center"
      flexShrink={0}
      aria-hidden="true"
    >
      <Text color="white" fontSize="sm" fontWeight="bold" lineHeight="1">
        {name.charAt(0).toUpperCase()}
      </Text>
    </Box>
  );
};
