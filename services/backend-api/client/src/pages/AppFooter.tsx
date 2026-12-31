// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { Box, Flex, Link, Text } from "@chakra-ui/react";
import { useLocation } from "react-router-dom";
import {
  BOX_CONSTRAINED_MAX_WIDTH,
  BOX_CONSTRAINED_PADDING_X,
} from "@/components/BoxConstrainedWidth";
import { useInstanceLinks } from "@/features/instance";

/**
 * The credit to the project IceSignal is a fork of, the source code of what
 * this instance runs (AGPL section 13), and the operator's own links.
 */
export const AppFooter = () => {
  const { pathname } = useLocation();
  const { sourceUrl, privacyPolicyUrl, termsUrl, supportUrl } = useInstanceLinks();

  // The message builder is intentionally full-screen and chrome-free.
  if (pathname.endsWith("/message-builder")) {
    return null;
  }

  const links = [
    { label: "Terms", href: termsUrl },
    { label: "Privacy", href: privacyPolicyUrl },
    { label: "Support", href: supportUrl },
  ].filter((link): link is { label: string; href: string } => !!link.href);

  return (
    <Box as="footer" width="100%" marginTop={6} borderTopWidth="1px" borderColor="border">
      <Flex
        maxWidth={BOX_CONSTRAINED_MAX_WIDTH}
        mx="auto"
        paddingX={BOX_CONSTRAINED_PADDING_X}
        py="3"
        gap="4"
        align={{ base: "flex-start", md: "center" }}
        justify="space-between"
        flexDir={{ base: "column-reverse", md: "row" }}
      >
        <Text fontSize="sm" color="fg.muted">
          IceSignal is a fork of{" "}
          <Link
            href="https://github.com/synzen/MonitoRSS"
            target="_blank"
            rel="noopener noreferrer"
            color="fg.muted"
            textDecoration="underline"
          >
            MonitoRSS
          </Link>
          {sourceUrl && (
            <>
              {" · "}
              <Link
                href={sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                color="fg.muted"
                textDecoration="underline"
              >
                Source code
              </Link>
            </>
          )}
        </Text>
        {links.length > 0 && (
          <Flex as="nav" aria-label="About this instance" gap="3" flexWrap="wrap" align="center">
            {links.map(({ label, href }) => (
              <Link
                key={label}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                fontSize="sm"
                color="fg.muted"
                _hover={{ textDecoration: "underline" }}
              >
                {label}
              </Link>
            ))}
          </Flex>
        )}
      </Flex>
    </Box>
  );
};
