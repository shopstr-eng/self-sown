import { useQuery } from "@tanstack/react-query";
import {
  loadBlockedAccounts,
  safetyQueryKey,
} from "../lib/content-safety-runtime";

export function useContentSafety(pubkey?: string) {
  return useQuery({
    queryKey: safetyQueryKey(pubkey ?? "signed-out"),
    enabled: Boolean(pubkey),
    queryFn: () => loadBlockedAccounts(pubkey!),
    staleTime: 0,
  });
}
