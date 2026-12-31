// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { InferType, object, string } from "yup";
import fetchRest from "@/utils/fetchRest";

const GetInstanceOutputSchema = object({
  result: object({
    sourceUrl: string().required(),
    privacyPolicyUrl: string().nullable().defined(),
    termsUrl: string().nullable().defined(),
    supportUrl: string().nullable().defined(),
  }).required(),
}).required();

export type GetInstanceOutput = InferType<typeof GetInstanceOutputSchema>;

export const getInstance = async (): Promise<GetInstanceOutput> => {
  const res = await fetchRest("/api/v1/instance", {
    validateSchema: GetInstanceOutputSchema,
  });

  return res as GetInstanceOutput;
};
