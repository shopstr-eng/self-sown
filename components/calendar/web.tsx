import { useContext } from "react";
import { SignerContext } from "../utility-components/nostr-context-provider";
import { Visitor } from "./visitor";
import { calendarClient } from "../../utils/calendar/client";
import type { PublicCalendar } from "../../utils/calendar/model";
export function StallCalendar({
  seller,
  initial,
  access,
}: {
  seller: string;
  initial?: PublicCalendar | null;
  access?: string;
}) {
  const { signer } = useContext(SignerContext);
  return (
    <Visitor
      key={seller + access}
      seller={seller}
      initial={initial}
      access={access}
      canSign={!!signer?.sign}
      call={calendarClient(
        seller,
        signer?.sign ? (t) => signer.sign(t) : undefined
      )}
    />
  );
}
