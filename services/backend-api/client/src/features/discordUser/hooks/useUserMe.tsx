import { useQuery } from "@tanstack/react-query";
import ApiAdapterError from "@/utils/ApiAdapterError";
import { getUserMe, GetUserMeOutput } from "../api";

interface Props {
  enabled?: boolean;
}

export const useUserMe = (props?: Props) => {
  const { refetch, data, error, status, fetchStatus } = useQuery<GetUserMeOutput, ApiAdapterError>(
    {
      queryKey: ["user-me"],
      queryFn: async () => getUserMe(),
      enabled: props?.enabled,
    },
  );

  return {
    data,
    error,
    status,
    fetchStatus,
    refetch,
  };
};
