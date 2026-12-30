import { useContext, useEffect, useState } from "react";
import Head from "next/head";
import Link from "next/link";
import type { FarmMapMyPin, FarmMapSuggestion } from "@self-sown/domain";
import ProtectedRoute from "@/components/utility-components/protected-route";
import { SettingsBreadCrumbs } from "@/components/settings/settings-bread-crumbs";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import ClaimSuggestions from "@/components/farm-map/claim-suggestions";
import PinEditor from "@/components/farm-map/pin-editor";
import { signedFarmMapFetch } from "@/utils/farm-map/client-auth";
import {
  FARM_MAP_FIXTURE_MY_PIN,
  FARM_MAP_FIXTURE_SUGGESTIONS,
  farmMapFixturesEnabled,
} from "@/utils/farm-map/fixtures";

export async function getServerSideProps() {
  return { props: { preview: farmMapFixturesEnabled() } };
}

function MapPinSettingsInner({ preview }: { preview: boolean }) {
  const { signer, pubkey } = useContext(SignerContext);
  const [pin, setPin] = useState<FarmMapMyPin | null>(
    preview ? FARM_MAP_FIXTURE_MY_PIN : null
  );
  const [suggestions, setSuggestions] = useState<FarmMapSuggestion[]>(
    preview ? FARM_MAP_FIXTURE_SUGGESTIONS : []
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (preview || !signer || !pubkey) return;
    void (async () => {
      const pinResponse = await signedFarmMapFetch(
        signer,
        pubkey,
        "farm-map-pin-read",
        "/api/map/my-pin",
        "GET"
      );
      if (pinResponse.ok) {
        const body = await pinResponse.json();
        setPin(body.pin);
      }
      const suggestionResponse = await signedFarmMapFetch(
        signer,
        pubkey,
        "farm-map-claim",
        "/api/map/claim/suggestions",
        "GET"
      );
      if (suggestionResponse.ok) {
        const body = await suggestionResponse.json();
        setSuggestions(body.suggestions ?? []);
      }
    })();
  }, [preview, signer, pubkey]);

  const save = async () => {
    if (!pin || pin.lat == null || pin.lng == null) {
      setError("Set a pin on the map before saving.");
      return;
    }
    if (preview && !signer) return;
    if (!signer || !pubkey) return;
    setSaving(true);
    setError(null);
    try {
      const response = await signedFarmMapFetch(
        signer,
        pubkey,
        "farm-map-pin-write",
        "/api/map/my-pin",
        "PUT",
        {
          name: pin.name,
          address: pin.address,
          city: pin.city,
          region: pin.region,
          lat: pin.lat,
          lng: pin.lng,
          precision: pin.precision,
          visible: pin.visible,
        }
      );
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Your map pin could not be saved.");
        return;
      }
      setPin(body.pin);
    } finally {
      setSaving(false);
    }
  };

  if (!pin) {
    return <p className="pt-8">Loading map pin</p>;
  }

  return (
    <div className="space-y-8">
      <ClaimSuggestions suggestions={suggestions} />
      <PinEditor pin={pin} onChange={(next) => setPin({ ...pin, ...next })} />
      <label className="flex items-center gap-3 text-sm font-semibold">
        <input
          type="checkbox"
          className="ss-toggle"
          checked={pin.precision === "area"}
          onChange={(event) =>
            setPin({
              ...pin,
              precision: event.target.checked ? "area" : "exact",
            })
          }
        />
        Show only the approximate area
      </label>
      <label className="flex items-center gap-3 text-sm font-semibold">
        <input
          type="checkbox"
          className="ss-toggle"
          checked={pin.visible}
          onChange={(event) =>
            setPin({ ...pin, visible: event.target.checked })
          }
        />
        Show my pin on the farm map
      </label>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Off-farm locations</h2>
        {pin.locations.map((location) => (
          <p key={location.id} className="text-sm">
            {location.name}
          </p>
        ))}
      </section>
      {pin.slug ? (
        <p className="text-sm">
          <Link href={`/farms?pin=${pin.slug}`} className="underline">
            View on farm map
          </Link>
        </p>
      ) : null}
      <button
        type="button"
        disabled={saving}
        onClick={() => void save()}
        className="rounded-md border-2 border-black bg-black px-4 py-2 text-sm font-semibold text-white"
      >
        Save pin
      </button>
      {error ? (
        <p className="text-sm font-semibold text-red-700">{error}</p>
      ) : null}
    </div>
  );
}

export default function MapPinSettingsPage({ preview }: { preview: boolean }) {
  const body = (
    <>
      <Head>
        <title>Map pin</title>
      </Head>
      <div className="bg-earth-cream flex min-h-screen flex-col pt-24 pb-20">
        <div className="mx-auto w-full max-w-3xl px-4">
          <SettingsBreadCrumbs />
          <h1 className="mb-6 text-3xl font-bold text-black">Map pin</h1>
          <MapPinSettingsInner preview={preview} />
        </div>
      </div>
    </>
  );
  if (preview) return body;
  return <ProtectedRoute>{body}</ProtectedRoute>;
}
