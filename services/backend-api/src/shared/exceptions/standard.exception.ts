export class StandardException extends Error {
  subErrors: StandardException[];

  // Set by exceptions whose message is written for the person who made the
  // request. Other messages stay in the logs and the API sends the generic
  // text of the error code.
  userMessage?: string;

  constructor(
    message?: string | StandardException[],
    options?: {
      subErrors?: StandardException[];
    },
  ) {
    if (typeof message === "string") {
      super(message);
      this.subErrors = options?.subErrors ?? [];
    } else if (Array.isArray(message)) {
      const subErrorMessages = message
        .map((e) => e.message)
        .filter(Boolean)
        .join("; ");
      super(subErrorMessages || "Multiple errors occurred");
      this.subErrors = message;
    } else {
      super();
      this.subErrors = options?.subErrors ?? [];
    }
  }
}
