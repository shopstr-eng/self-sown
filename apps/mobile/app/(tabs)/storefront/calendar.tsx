import { signSellerEvent } from "@self-sown/nostr";
import { useSessionStore } from "@/stores/session-store";
import { getApiBaseUrl } from "@/lib/api-base-url";
import CalendarDom from "@/components/calendar-dom";
import { calendarClient } from "../../../../../utils/calendar/client";
export default function CalendarScreen() {
  const session = useSessionStore((state) => state.session);
  if (!session) return null;
  return (
    <CalendarDom
      key={session.pubkey}
      seller={session.pubkey}
      call={calendarClient(
        session.pubkey,
        (t) => signSellerEvent(session, t),
        getApiBaseUrl()
      )}
      origin={getApiBaseUrl()}
      browse={async (seller, action, data) => {
        if (
          ![
            "list",
            "book",
            "code",
            "change",
            "manage",
            "cancel",
            "rsvp",
          ].includes(action)
        )
          throw Error("Invalid action");
        return calendarClient(
          seller,
          (t) => signSellerEvent(session, t),
          getApiBaseUrl()
        )(action, data);
      }}
      dom={{ style: { flex: 1 } }}
    />
  );
}
