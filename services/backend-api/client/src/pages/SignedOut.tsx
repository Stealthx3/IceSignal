// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { Button, Heading, Stack, Text } from "@chakra-ui/react";
import { useSearchParams } from "react-router-dom";
import { pages } from "../constants";

/**
 * Where signing out and deleting an account lead. It's public: any page that
 * needs a sign-in would send the visitor straight back to Discord.
 */
export const SignedOut = () => {
  const [searchParams] = useSearchParams();
  const accountDeleted = searchParams.get("accountDeleted") === "true";

  return (
    <Stack
      as="main"
      alignItems="center"
      justifyContent="center"
      paddingTop="6rem"
      paddingBottom="10rem"
      paddingX="12"
      textAlign="center"
      gap="4"
    >
      <Heading as="h1">{accountDeleted ? "Your account was deleted" : "You're signed out"}</Heading>
      <Text fontSize="lg">
        {accountDeleted
          ? "Signing in again creates a new, empty account."
          : "Sign in again to manage your feeds."}
      </Text>
      <Button asChild mt={4}>
        <a href={pages.userFeeds()}>Sign in with Discord</a>
      </Button>
    </Stack>
  );
};
