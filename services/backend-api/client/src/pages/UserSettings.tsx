import { Box, Button, Flex, HStack, Heading, Input, Separator, Stack } from "@chakra-ui/react";
import { FaArrowsRotate } from "react-icons/fa6";
import { InferType, bool, object, string } from "yup";
import { yupResolver } from "@hookform/resolvers/yup";
import { Controller, FormProvider, useForm } from "react-hook-form";
import { useEffect, useRef } from "react";
import dayjs from "dayjs";
import { GetUserMeOutput, useUpdateUserMe, useUserMe } from "../features/discordUser";
import {
  BoxConstrained,
  DashboardContentV2,
  SavedUnsavedChangesPopupBar,
  SettingsSection,
} from "../components";
import { PrimaryActionButton } from "@/components/PrimaryActionButton";
import { useLogin } from "../hooks";
import { DatePreferencesForm, RedditConnectionSetting } from "@/features/feed";
import { DeleteAccountSection } from "@/features/account";
import { VerifiedEmailSettingsRow, WorkspacesSettingsSection } from "@/features/workspaces";
import {
  PageAlertContextOutlet,
  PageAlertProvider,
  usePageAlertContext,
} from "../contexts/PageAlertContext";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";

const formSchema = object({
  alertOnDisabledFeeds: bool(),
  dates: object({
    format: string(),
    timezone: string().test("is-timezone", "Must be a valid timezone", (val) => {
      if (!val) {
        return true;
      }

      try {
        dayjs().tz(val);

        return true;
      } catch (err) {
        if (err instanceof RangeError) {
          return false;
        }

        throw err;
      }
    }),
    locale: string(),
  }),
});

type FormData = InferType<typeof formSchema>;

const convertUserMeToFormData = (getUserMeOutput?: GetUserMeOutput): FormData => {
  return {
    alertOnDisabledFeeds: !!getUserMeOutput?.result?.preferences?.alertOnDisabledFeeds,
    dates: {
      format: getUserMeOutput?.result?.preferences?.dateFormat || undefined,
      timezone: getUserMeOutput?.result?.preferences?.dateTimezone || undefined,
      locale: getUserMeOutput?.result?.preferences?.dateLocale || undefined,
    },
  };
};

export const UserSettings = () => {
  const { status, error } = useUserMe();

  return (
    <PageAlertProvider>
      <DashboardContentV2 error={error} loading={status === "pending"}>
        <Flex alignItems="center" flexDir="column" isolation="isolate">
          <PageAlertContextOutlet
            containerProps={{
              maxW: "1400px",
              w: "100%",
              display: "flex",
              justifyContent: "center",
              px: [4, 4, 8, 12],
              pt: 2,
              pb: 2,
            }}
          />
          <BoxConstrained.Wrapper>
            <BoxConstrained.Container paddingTop={4} gap={6} paddingBottom={120}>
              <UserSettingsInner />
            </BoxConstrained.Container>
          </BoxConstrained.Wrapper>
        </Flex>
      </DashboardContentV2>
    </PageAlertProvider>
  );
};

const UserSettingsInner = () => {
  const { status, data } = useUserMe();
  const { mutateAsync } = useUpdateUserMe();
  const { redirectToLogin } = useLogin();
  const formMethods = useForm<FormData>({
    resolver: yupResolver(formSchema),
    mode: "all",
  });
  const {
    handleSubmit,
    control,
    formState: { isSubmitting, errors },
    reset,
  } = formMethods;
  const formFocusRef = useRef<HTMLFormElement>(null);
  const { createSuccessAlert, createErrorAlert } = usePageAlertContext();
  const hasLoaded = status !== "pending";

  useEffect(() => {
    reset(convertUserMeToFormData(data));
  }, [hasLoaded]);

  const hasEmailAvailable = !!data?.result?.email;

  const onClickGrantEmailAccess = () => {
    redirectToLogin({
      addScopes: "email",
    });
  };

  const onSubmit = async ({
    alertOnDisabledFeeds,
    dates: { format: dateFormat, locale: dateLocale, timezone: dateTimezone },
  }: FormData) => {
    try {
      const response = await mutateAsync({
        details: {
          preferences: {
            alertOnDisabledFeeds,
            dateFormat,
            dateLocale,
            dateTimezone,
          },
        },
      });
      reset(convertUserMeToFormData(response));
      createSuccessAlert({
        title: "Successfully updated settings.",
      });
    } catch (err) {
      createErrorAlert({
        title: "Failed to update settings.",
        description: (err as Error).message,
      });
    }
  };

  return (
    <Stack gap={10}>
      <Stack justifyContent="flex-start" width="100%">
        <Heading as="h1">Account Settings</Heading>
      </Stack>
      <SettingsSection
        title="Email"
        description="Your Discord email is used for notifications. Your verified email is used for workspace invitations, and for member notices when it is set. Member notices fall back to your Discord email if you have not verified one."
      >
        <Stack gap={6}>
          <Field
            label="Discord email"
            helperText="Sourced from your Discord account. Refresh it if it has changed there."
          >
            <HStack gap={2} alignSelf="stretch" alignItems="center">
              <Input
                aria-label="Email"
                flex="1"
                readOnly
                value={data?.result.email || "(no email available)"}
              />
              <Button variant="plain" color="text.link" onClick={onClickGrantEmailAccess}>
                <FaArrowsRotate />
                <span>Refresh Email</span>
              </Button>
            </HStack>
          </Field>
          <VerifiedEmailSettingsRow
            onChanged={() => createSuccessAlert({ title: "Your verified email has been updated." })}
          />
        </Stack>
      </SettingsSection>
      <Separator />
      {data?.result.capabilities?.redditAccounts && (
        <>
      <SettingsSection
        title="Integrations"
        description="Third-party connections that your personal feeds fetch with."
      >
        <RedditConnectionSetting
          onRemoveSuccess={() =>
            createSuccessAlert({
              title: "Successfully removed Reddit login.",
            })
          }
          onRemoveError={(description) =>
            createErrorAlert({
              title: "Failed to remove Reddit login.",
              description,
            })
          }
        />
      </SettingsSection>
        </>
      )}
      <WorkspacesSettingsSection />
      <Separator />
      <FormProvider {...formMethods}>
        <form onSubmit={handleSubmit(onSubmit)} ref={formFocusRef} aria-label="Account settings">
          <Stack gap={10}>
            <SettingsSection
              title="Notifications"
              headingId="notifications"
              description="Emails about events that affect your feeds."
            >
              {!hasEmailAvailable && (
                <Alert
                  status="warning"
                  role={undefined}
                  title="To enable notifications, your email is required"
                >
                  <PrimaryActionButton variant="solid" onClick={onClickGrantEmailAccess}>
                    <span>Grant email access</span>
                  </PrimaryActionButton>
                </Alert>
              )}
              <Box role="list" aria-labelledby="notifications">
                {hasEmailAvailable && (
                  <Stack gap={4} role="listitem">
                    <Flex as="div" justifyContent="space-between" flexWrap="wrap" gap={4}>
                      <Box>
                        <Field
                          label="Disabled feed or feed connections"
                          helperText="Whenever feed or feed connections automatically get disabled due to issues while processing."
                        />
                      </Box>
                      <Controller
                        name="alertOnDisabledFeeds"
                        control={control}
                        render={({ field }) => {
                          return (
                            <Switch
                              size="lg"
                              disabled={!hasLoaded || !hasEmailAvailable || isSubmitting}
                              checked={!!field.value}
                              onCheckedChange={(e) => field.onChange(e.checked)}
                            />
                          );
                        }}
                      />
                    </Flex>
                  </Stack>
                )}
              </Box>
            </SettingsSection>
            <Separator />
            <SettingsSection
              title="Date Placeholders"
              headingId="date-preferences"
              description="Customize the format, locale, and timezone used for date placeholders across all feeds."
            >
              <fieldset aria-labelledby="date-preferences">
                <Controller
                  name="dates"
                  control={control}
                  render={({ field }) => {
                    return (
                      <DatePreferencesForm
                        errors={{
                          timezone: errors.dates?.timezone?.message,
                        }}
                        onChange={(values) => {
                          field.onChange({
                            format: values.format,
                            locale: values.locale,
                            timezone: values.timezone,
                          });
                        }}
                        values={{
                          format: field.value?.format,
                          locale: field.value?.locale,
                          timezone: field.value?.timezone,
                        }}
                      />
                    );
                  }}
                />
              </fieldset>
            </SettingsSection>
          </Stack>
          <SavedUnsavedChangesPopupBar restoreFocusRef={formFocusRef} />
        </form>
      </FormProvider>
      <Separator />
      <DeleteAccountSection />
    </Stack>
  );
};
