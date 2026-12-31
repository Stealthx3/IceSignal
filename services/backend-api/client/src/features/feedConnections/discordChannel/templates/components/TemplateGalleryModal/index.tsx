/* eslint-disable react/destructuring-assignment --
   Discriminated-union props (editor vs picker): variant-specific fields exist on only one
   union member, so they're read as props.X after a props.mode check, not destructured upfront. */
import React, { useState, useEffect, useRef } from "react";
import { VStack, Box, Text, VisuallyHidden } from "@chakra-ui/react";
import {
  DialogRoot,
  DialogContent,
  DialogHeader,
  DialogBody,
  DialogTitle,
  DialogCloseTrigger,
} from "@/components/ui/dialog";
import { Alert } from "@/components/ui/alert";
import { useTemplatePreview } from "./useTemplatePreview";
import { useCurrentFormatPreview } from "./useCurrentFormatPreview";
import { TemplateCard } from "../TemplateCard";
import { InlineErrorAlert } from "@/components/InlineErrorAlert";
import { TemplateGalleryLoadingSkeleton } from "./TemplateGalleryLoadingSkeleton";
import { DetectedFields, Template, TestSendFeedback } from "../../types";
import { isTemplateCompatible, getDisabledReason } from "./templateCompatibility";
import { TestSendErrorPanel } from "../TestSendErrorPanel";
import { UserFeed } from "@/features/feed";
import { FeedDiscordChannelConnection } from "@/types";
import { TemplateGalleryLayout } from "./TemplateGalleryLayout";
import { MessageComponentRoot } from "../../../messageBuilder/types";
import { PreviewColumn } from "./PreviewColumn";
import { ModalFooterActions } from "./ModalFooterActions";
import { BrandingProvider, useBrandingContext } from "./BrandingContext";
import { Branding, Article } from "./types";

export type { Article } from "./types";
export type { Branding } from "./types";

const TEMPLATE_GALLERY_HELPER_TEXT =
  "Pick a starting point for your message layout. You can customize everything after applying.";

interface TemplateGalleryBaseProps {
  isOpen: boolean;
  onClose: () => void;
  templates: Template[];
  selectedTemplateId?: string;
  onTemplateSelect: (templateId: string) => void;
  feedFields: string[];
  detectedFields: DetectedFields;
  articles: Article[];
  selectedArticleId?: string;
  onArticleChange: (articleId: string) => void;
  isLoadingArticles?: boolean;
  feedId: string;
  userFeed?: UserFeed;
  finalFocusRef?: React.RefObject<HTMLElement | null>;
  brandingDisabledReason?: string;
  tertiaryActionLabel?: string;
  onTertiaryAction?: () => void;
}

interface TemplateGalleryEditorProps extends TemplateGalleryBaseProps {
  mode: "editor";
  onCancel?: () => void;
  testId?: string;
  onTestSend: (branding?: Branding) => void;
  isTestSendLoading?: boolean;
  testSendFeedback?: TestSendFeedback | null;
  onClearTestSendFeedback?: () => void;
  onSave: (branding?: Branding) => void;
  isSaveLoading?: boolean;
  saveError?: { message: string } | null;
}

interface TemplateGalleryPickerProps extends TemplateGalleryBaseProps {
  mode: "picker";
  connectionId: string;
  connection: FeedDiscordChannelConnection;
  modalTitle: string;
  showComparisonPreview: boolean;
  currentMessageComponent?: MessageComponentRoot;
  primaryActionLabel: string;
  onPrimaryAction: (selectedTemplateId: string, branding?: Branding) => void;
  isPrimaryActionLoading?: boolean;
  secondaryActionLabel: string;
  onSecondaryAction: () => void;
}

export type TemplateGalleryModalProps = TemplateGalleryEditorProps | TemplateGalleryPickerProps;

export { isTemplateCompatible, getMissingFields, getDisabledReason } from "./templateCompatibility";

const TemplateGalleryModalInner = (props: TemplateGalleryModalProps) => {
  const {
    isOpen,
    onClose,
    templates,
    selectedTemplateId,
    onTemplateSelect,
    feedFields,
    detectedFields,
    articles,
    selectedArticleId,
    onArticleChange,
    isLoadingArticles,
    feedId,
    userFeed,
    tertiaryActionLabel,
    onTertiaryAction,
    finalFocusRef,
  } = props;

  const { getBranding } = useBrandingContext();

  const hasArticles = articles.length > 0;
  const canTestSend = hasArticles && !!selectedTemplateId && !!selectedArticleId;

  const [showTemplateError, setShowTemplateError] = useState(false);

  useEffect(() => {
    if (selectedTemplateId) {
      setShowTemplateError(false);
    }
  }, [selectedTemplateId]);

  useEffect(() => {
    if (!isOpen) {
      setShowTemplateError(false);
    }
  }, [isOpen]);

  const selectedTemplate = templates.find((t) => t.id === selectedTemplateId);

  const connectionId = props.mode === "picker" ? props.connectionId : undefined;
  const connection = props.mode === "picker" ? props.connection : undefined;
  const showComparisonPreview = props.mode === "picker" ? props.showComparisonPreview : false;
  const currentMessageComponent =
    props.mode === "picker" ? props.currentMessageComponent : undefined;
  const modalTitle = props.mode === "picker" ? props.modalTitle : undefined;

  const testId = props.mode === "editor" ? props.testId : undefined;
  const onTestSend = props.mode === "editor" ? props.onTestSend : undefined;
  const isTestSendLoading = props.mode === "editor" ? props.isTestSendLoading : undefined;
  const testSendFeedback = props.mode === "editor" ? props.testSendFeedback : undefined;
  const onClearTestSendFeedback =
    props.mode === "editor" ? props.onClearTestSendFeedback : undefined;
  const onSave = props.mode === "editor" ? props.onSave : undefined;
  const isSaveLoading = props.mode === "editor" ? props.isSaveLoading : undefined;
  const saveError = props.mode === "editor" ? props.saveError : undefined;

  const {
    data: previewData,
    isError: isPreviewError,
    fetchStatus,
  } = useTemplatePreview({
    template: selectedTemplate,
    articleId: selectedArticleId,
    feedId,
    connectionId,
    userFeed,
    connection,
    detectedFields,
    enabled: isOpen && !!selectedTemplateId && !!selectedArticleId,
  });

  const {
    data: currentFormatData,
    isError: isCurrentFormatError,
    fetchStatus: currentFormatFetchStatus,
  } = useCurrentFormatPreview({
    currentMessageComponent,
    articleId: selectedArticleId,
    feedId,
    connectionId,
    userFeed,
    connection,
    enabled: isOpen && showComparisonPreview === true && !!selectedArticleId,
  });

  const currentFormatMessages = currentFormatData?.result?.messages || [];
  const isCurrentFormatLoading = currentFormatFetchStatus === "fetching";

  const hasNoFeedFields = feedFields.length === 0;

  const previewMessages = previewData?.result?.messages || [];

  const isActuallyLoading = fetchStatus === "fetching";

  const wasLoadingRef = useRef(false);
  const [previewAnnouncement, setPreviewAnnouncement] = useState("");
  const saveErrorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (wasLoadingRef.current && !isActuallyLoading && previewData && selectedTemplateId) {
      const template = templates.find((t) => t.id === selectedTemplateId);

      if (template) {
        setPreviewAnnouncement(`Preview updated for ${template.name} template`);
        const timer = setTimeout(() => setPreviewAnnouncement(""), 1000);

        return () => clearTimeout(timer);
      }
    }

    wasLoadingRef.current = isActuallyLoading;

    return () => {};
  }, [isActuallyLoading, previewData, selectedTemplateId, templates]);

  useEffect(() => {
    if (saveError && saveErrorRef.current) {
      saveErrorRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [saveError]);

  const showErrorPanel = testSendFeedback?.status === "error" && testSendFeedback.deliveryStatus;

  const validateAndDispatch = (callback: (branding?: Branding) => void) => {
    if (!selectedTemplateId) {
      setShowTemplateError(true);

      return;
    }

    callback(getBranding());
  };

  const handlePrimaryAction = () => {
    if (props.mode !== "picker") return;

    validateAndDispatch((branding) => {
      props.onPrimaryAction(selectedTemplateId!, branding);
    });
  };

  const handleSave = () => {
    if (props.mode !== "editor") return;

    validateAndDispatch((branding) => {
      props.onSave(branding);
    });
  };

  const previewColumnElement = (
    <PreviewColumn
      articles={articles}
      selectedArticleId={selectedArticleId}
      onArticleChange={onArticleChange}
      selectedTemplateId={selectedTemplateId}
      previewMessages={previewMessages}
      isActuallyLoading={isActuallyLoading}
      isPreviewError={isPreviewError}
      showComparisonPreview={showComparisonPreview}
      currentFormatMessages={currentFormatMessages}
      isCurrentFormatLoading={isCurrentFormatLoading}
      isCurrentFormatError={isCurrentFormatError}
      onTestSend={onTestSend}
      isTestSendLoading={isTestSendLoading}
      canTestSend={canTestSend}
      hasArticles={hasArticles}
      testSendFeedback={testSendFeedback}
    />
  );

  const renderModalBodyContent = () => {
    if (showErrorPanel) {
      return (
        <TestSendErrorPanel
          feedback={testSendFeedback}
          onTryAnother={onClearTestSendFeedback || (() => {})}
          onUseAnyway={onSave || (() => {})}
          isUseAnywayLoading={isSaveLoading}
        />
      );
    }

    if (isLoadingArticles) {
      return (
        <>
          <Text color="fg.muted" mb={4}>
            {TEMPLATE_GALLERY_HELPER_TEXT}
          </Text>
          <TemplateGalleryLoadingSkeleton />
        </>
      );
    }

    return (
      <>
        <Text color="fg.muted" mb={4}>
          {TEMPLATE_GALLERY_HELPER_TEXT}
        </Text>
        {hasNoFeedFields && (
          <Alert
            status="info"
            mb={4}
            title="Your feed has no articles yet. You can proceed with Simple Text now, or wait for articles to unlock more template options."
          />
        )}
        <TemplateGalleryLayout
          templateList={
            <Box as="fieldset">
              <VisuallyHidden as="legend">Choose a template</VisuallyHidden>
              <VStack role="radiogroup" gap={3} align="stretch" p={1}>
                {[...templates]
                  .sort((a, b) => {
                    const aCompatible = isTemplateCompatible(a, feedFields, detectedFields);
                    const bCompatible = isTemplateCompatible(b, feedFields, detectedFields);

                    if (aCompatible && !bCompatible) return -1;
                    if (!aCompatible && bCompatible) return 1;

                    return 0;
                  })
                  .map((template) => {
                    const isCompatible = isTemplateCompatible(template, feedFields, detectedFields);
                    const disabledReason = getDisabledReason(template, feedFields, detectedFields);

                    return (
                      <TemplateCard
                        key={template.id}
                        template={template}
                        disabledReason={disabledReason}
                        isDisabled={!isCompatible}
                        value={template.id}
                        isChecked={template.id === selectedTemplateId}
                        onChange={() => onTemplateSelect(template.id)}
                        name="template-selection"
                      />
                    );
                  })}
              </VStack>
            </Box>
          }
          preview={previewColumnElement}
        />
        <VisuallyHidden>
          <div aria-live="polite" aria-atomic="true">
            {previewAnnouncement}
          </div>
        </VisuallyHidden>
        {saveError && (
          <Box mt={4} ref={saveErrorRef}>
            <InlineErrorAlert title="Failed to save" description={saveError.message} />
          </Box>
        )}
      </>
    );
  };

  const renderFooter = () => {
    if (showErrorPanel) return null;

    if (props.mode === "editor") {
      return (
        <ModalFooterActions
          mode="editor"
          showTemplateError={showTemplateError}
          tertiaryActionLabel={tertiaryActionLabel}
          onTertiaryAction={onTertiaryAction}
          onCancel={props.onCancel || onClose}
          isSaveLoading={props.isSaveLoading}
          onSave={handleSave}
        />
      );
    }

    return (
      <ModalFooterActions
        mode="picker"
        showTemplateError={showTemplateError}
        tertiaryActionLabel={tertiaryActionLabel}
        onTertiaryAction={onTertiaryAction}
        secondaryActionLabel={props.secondaryActionLabel}
        onSecondaryAction={props.onSecondaryAction}
        onPrimaryAction={handlePrimaryAction}
        isPrimaryActionLoading={props.isPrimaryActionLoading}
        primaryActionLabel={props.primaryActionLabel}
      />
    );
  };

  return (
    <DialogRoot
      open={isOpen}
      onOpenChange={(e) => {
        if (!e.open) onClose();
      }}
      size={{ base: "full", md: "xl" }}
      scrollBehavior="inside"
      closeOnInteractOutside
      finalFocusEl={finalFocusRef ? () => finalFocusRef.current : undefined}
    >
      <DialogContent
        maxW={{ lg: "1080px" }}
        // The `full` size (mobile) sets `minH: 100dvh` and zeroes the dialog margin; Chakra's
        // responsive `size` overrides per-property and `xl` re-declares neither, so both leak to md+.
        // Reset them to get the standard top-placed, content-height dialog (like every `size="xl"` one).
        minH={{ base: "100dvh", md: "0" }}
        my={{ base: "0", md: 16 }}
        data-testid={testId}
      >
        <DialogHeader>
          <DialogTitle id="template-gallery-modal-header">
            {modalTitle || "Choose a Message Format Template"}
          </DialogTitle>
        </DialogHeader>
        <DialogCloseTrigger />
        <DialogBody>{renderModalBodyContent()}</DialogBody>
        {renderFooter()}
      </DialogContent>
    </DialogRoot>
  );
};

const TemplateGalleryModalComponent = (props: TemplateGalleryModalProps) => (
  <BrandingProvider disabledReason={props.brandingDisabledReason} isOpen={props.isOpen}>
    <TemplateGalleryModalInner {...props} />
  </BrandingProvider>
);

export const TemplateGalleryModal = React.memo(TemplateGalleryModalComponent);
TemplateGalleryModal.displayName = "TemplateGalleryModal";
