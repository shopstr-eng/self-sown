import Head from "next/head";
import { useEffect, useState } from "react";
import { StallCalendar } from "@/components/calendar/web";
export default function Calendar() {
  const [id, load] = useState(""),
    [error, fail] = useState(false);
  function open(value: string) {
    const token = value.trim().split("#").at(-1) ?? "";
    if (!/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(token)) {
      fail(true);
      return;
    }
    load(token);
  }
  useEffect(() => {
    if (location.hash) {
      open(location.hash);
      history.replaceState(null, "", location.pathname);
    }
  }, []);
  const [seller, access] = id.split(".");
  return (
    <main className="mx-auto max-w-5xl px-4 py-32">
      <Head>
        <title>Manage reservation | Self-sown</title>
        <meta name="robots" content="noindex,nofollow" />
      </Head>
      {seller && access ? (
        <StallCalendar seller={seller} access={access} />
      ) : (
        <form
          className="mx-auto max-w-xl space-y-5 rounded-xl border-2 border-black bg-white p-7 text-black shadow-[4px_4px_0_black]"
          onSubmit={(e) => {
            e.preventDefault();
            open(
              String(new FormData(e.currentTarget).get("privateLink") || "")
            );
          }}
        >
          <h1 className="text-3xl font-bold">Manage reservation</h1>
          <p>
            Use the private link from your booking confirmation to change your
            time, update reminders or cancel.
          </p>
          <label className="block font-bold">
            Private booking link
            <input
              type="password"
              autoComplete="off"
              className="mt-2 block w-full rounded-lg border-2 border-black p-3 font-normal"
              name="privateLink"
              placeholder="Paste your link here"
              required
            />
          </label>
          {error && (
            <p role="alert">
              Enter the complete link, including the part after #.
            </p>
          )}
          <button
            type="submit"
            className="rounded-lg border-2 border-black bg-[#21513b] px-5 py-3 font-bold text-white"
          >
            View reservation
          </button>
        </form>
      )}
    </main>
  );
}
