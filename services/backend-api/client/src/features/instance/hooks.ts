// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { useQuery } from "@tanstack/react-query";
import ApiAdapterError from "@/utils/ApiAdapterError";
import { getInstance, GetInstanceOutput } from "./api";

/**
 * Where this instance's source code is, and the operator's own privacy, terms
 * and support links. A link that isn't set, hasn't loaded or failed to load is
 * undefined, and nothing is shown for it. The server always sends sourceUrl.
 */
export const useInstanceLinks = () => {
  const { data } = useQuery<GetInstanceOutput, ApiAdapterError>({
    queryKey: ["instance"],
    queryFn: getInstance,
  });

  return {
    sourceUrl: data?.result.sourceUrl,
    privacyPolicyUrl: data?.result.privacyPolicyUrl ?? undefined,
    termsUrl: data?.result.termsUrl ?? undefined,
    supportUrl: data?.result.supportUrl ?? undefined,
  };
};
