import { useContext } from "react";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { Editor } from "@/components/calendar/editor";
import { calendarClient } from "@/utils/calendar/client";
export default function CalendarSettings() {
  const { signer, pubkey } = useContext(SignerContext);
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-24">
      {pubkey && signer?.sign ? (
        <Editor
          key={pubkey}
          seller={pubkey}
          call={calendarClient(pubkey, (t) => signer.sign(t))}
        />
      ) : (
        <p>Sign in to manage your calendar.</p>
      )}
    </main>
  );
}
