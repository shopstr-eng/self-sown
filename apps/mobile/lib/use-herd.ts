import { useEffect, useState } from "react";

import { getMembershipStatus, isMembershipEntitled } from "@/lib/assistant";
import { useSessionStore } from "@/stores/session-store";

/**
 * Whether the signed-in seller has a paid plan. False until the status loads
 * and when it can't be read, so paid switches are never offered by mistake.
 */
export function useIsHerd(): boolean {
  const session = useSessionStore((state) => state.session);
  const [status, setStatus] = useState<{ pubkey: string; isHerd: boolean }>();

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    const { pubkey } = session;
    getMembershipStatus(pubkey)
      .then((membership) => isMembershipEntitled(membership.status))
      .catch(() => false)
      .then((isHerd) => {
        if (!cancelled) setStatus({ pubkey, isHerd });
      });
    return () => {
      cancelled = true;
    };
  }, [session]);

  return Boolean(session && status?.pubkey === session.pubkey && status.isHerd);
}
