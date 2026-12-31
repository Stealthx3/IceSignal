import { useUserMe } from "./useUserMe";

/**
 * Whether this instance lets users connect Reddit accounts
 * (BACKEND_API_ENABLE_REDDIT_ACCOUNTS on the server). Off, the control panel
 * offers no Reddit connection and Reddit feeds read Reddit's public feeds.
 */
export const useRedditAccountsEnabled = () => {
  const { data } = useUserMe();

  return data?.result.capabilities?.redditAccounts === true;
};
