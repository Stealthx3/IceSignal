/**
 * Logs a handled error to the browser console. IceSignal sends no error
 * reports to an outside service.
 */
export const logError = (error: unknown, context?: Record<string, unknown>) => {
  if (context) {
    // eslint-disable-next-line no-console
    console.error(error, context);

    return;
  }

  // eslint-disable-next-line no-console
  console.error(error);
};
