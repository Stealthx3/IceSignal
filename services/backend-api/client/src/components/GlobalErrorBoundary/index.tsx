import { Box } from "@chakra-ui/react";
import React, { ReactNode } from "react";
import { ErrorBoundary } from "../ErrorBoundary";
import { ErrorAlert } from "../ErrorAlert";

interface Props {
  children: ReactNode;
}

const FallbackComponent = () => {
  return (
    <Box height="100vh" alignItems="center">
      <ErrorAlert />
    </Box>
  );
};

const fallback = <FallbackComponent />;

export const GlobalErrorBoundary = ({ children }: Props) => {
  return <ErrorBoundary fallback={fallback}>{children}</ErrorBoundary>;
};
