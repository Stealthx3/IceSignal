import { Alert, Box, useDisclosure } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useRef } from "react";
import { PrimaryActionButton } from "@/components/PrimaryActionButton";
import { FeedConnectionDisabledCode, FeedDiscordChannelConnection } from "@/types";
import { useUpdateDiscordChannelConnection } from "../../hooks";
import { useUserFeedConnectionContext } from "@/features/feed";
import { usePageAlertContext } from "@/contexts/PageAlertContext";
import { EditConnectionDialogContent } from "../EditConnectionDialogContent";

export const ConnectionDisabledAlert = () => {
  const { t } = useTranslation();
  const { connection, userFeed } = useUserFeedConnectionContext<FeedDiscordChannelConnection>();
  const { mutateAsync, status } = useUpdateDiscordChannelConnection();
  const { createSuccessAlert, createErrorAlert } = usePageAlertContext();
  const { open: editIsOpen, onClose: editOnClose, onOpen: editOnOpen } = useDisclosure();
  const configureButtonRef = useRef<HTMLButtonElement>(null);
  const { disabledCode } = connection;

  const onClickEnable = async () => {
    try {
      await mutateAsync({
        feedId: userFeed.id,
        connectionId: connection.id,
        details: {
          disabledCode: null,
        },
      });
      createSuccessAlert({
        title: "Successfully re-enabled feed connection",
      });
    } catch (err) {
      createErrorAlert({
        title: "Failed to re-enable connection",
        description: (err as Error).message,
      });
    }
  };

  if (disabledCode === FeedConnectionDisabledCode.Manual) {
    return (
      <Alert.Root status="info">
        <Alert.Content>
          <Alert.Title>
            {t("features.feedConnections.components.connectionDisabledAlert.manuallyDisabledTitle")}
          </Alert.Title>
          <Alert.Description display="block">
            {t(
              "features.feedConnections.components.connectionDisabledAlert.manuallyDisabledDescription",
            )}
            <Box marginTop="1rem">
              <PrimaryActionButton loading={status === "pending"} onClick={onClickEnable}>
                <span>{t("common.buttons.reEnable")}</span>
              </PrimaryActionButton>
            </Box>
          </Alert.Description>
        </Alert.Content>
      </Alert.Root>
    );
  }

  if (disabledCode === FeedConnectionDisabledCode.BadFormat) {
    return (
      <Alert.Root status="error">
        <Alert.Content>
          <Alert.Title>
            {t("features.feedConnections.components.connectionDisabledAlert.badFormatTitle")}
          </Alert.Title>
          <Alert.Description display="block">
            {t("features.feedConnections.components.connectionDisabledAlert.badFormatDescription")}
          </Alert.Description>
        </Alert.Content>
      </Alert.Root>
    );
  }

  if (disabledCode === FeedConnectionDisabledCode.MissingMedium) {
    return (
      <>
        <EditConnectionDialogContent
          connection={connection}
          isOpen={editIsOpen}
          onClose={editOnClose}
          onCloseRef={configureButtonRef}
        />
        <Alert.Root status="error">
          <Alert.Content>
            <Alert.Title>
              {t("features.feedConnections.components.connectionDisabledAlert.missingMediumTitle")}
            </Alert.Title>
            <Alert.Description display="block">
              {t(
                "features.feedConnections.components.connectionDisabledAlert.missingMediumDescription",
              )}
              <Box marginTop="1rem">
                <PrimaryActionButton ref={configureButtonRef} onClick={editOnOpen}>
                  <span>{t("common.buttons.configure")}</span>
                </PrimaryActionButton>
              </Box>
            </Alert.Description>
          </Alert.Content>
        </Alert.Root>
      </>
    );
  }

  if (disabledCode === FeedConnectionDisabledCode.MissingPermissions) {
    return (
      <Alert.Root status="error">
        <Alert.Content>
          <Alert.Title>
            {t(
              "features.feedConnections.components.connectionDisabledAlert.missingPermissionsTitle",
            )}
          </Alert.Title>
          <Alert.Description display="block">
            {t(
              "features.feedConnections.components.connectionDisabledAlert.missingPermissionsDescription",
            )}
            <Box marginTop="1rem">
              <PrimaryActionButton loading={status === "pending"} onClick={onClickEnable}>
                <span>Attempt to re-enable</span>
              </PrimaryActionButton>
            </Box>
          </Alert.Description>
        </Alert.Content>
      </Alert.Root>
    );
  }

  if (disabledCode === FeedConnectionDisabledCode.NotPaidSubscriber) {
    return (
      <Alert.Root status="info">
        <Alert.Content>
          <Alert.Title>This connection was turned off by an earlier limit</Alert.Title>
          <Alert.Description display="block">
            You can turn it on again to resume article delivery.
            <Box marginTop="1rem">
              <PrimaryActionButton loading={status === "pending"} onClick={onClickEnable}>
                <span>{t("common.buttons.reEnable")}</span>
              </PrimaryActionButton>
            </Box>
          </Alert.Description>
        </Alert.Content>
      </Alert.Root>
    );
  }

  return null;
};
