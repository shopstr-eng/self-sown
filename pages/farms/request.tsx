import { useState } from "react";
import Head from "next/head";
import {
  FARM_MAP_KINDS,
  FARM_MAP_KIND_LABELS,
  FARM_MAP_PRODUCTS,
  FARM_MAP_PRODUCT_LABELS,
  type FarmMapKind,
  type FarmMapProduct,
} from "@self-sown/domain";
import { joinClassNames } from "@/utils/class-names";

export default function RequestListingPage() {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<FarmMapKind>("farm");
  const [products, setProducts] = useState<FarmMapProduct[]>([]);
  const [rawMilk, setRawMilk] = useState(false);
  const [regenerative, setRegenerative] = useState(false);
  const [address, setAddress] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [website, setWebsite] = useState("");
  const [company, setCompany] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggleProduct = (product: FarmMapProduct) => {
    setProducts((current) =>
      current.includes(product)
        ? current.filter((item) => item !== product)
        : [...current, product]
    );
  };

  const submit = async () => {
    setError(null);
    const response = await fetch("/api/map/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        kind,
        products,
        rawMilk,
        regenerative,
        address,
        email,
        phone,
        website,
        company,
      }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(
        body.error || "The listing request could not be saved. Try again."
      );
      return;
    }
    setMessage(
      body.message ||
        "Listing request sent. We review requests before they appear on the map."
    );
  };

  return (
    <>
      <Head>
        <title>Request a listing</title>
      </Head>
      <div className="bg-earth-cream min-h-screen pt-24 pb-16">
        <div className="mx-auto w-full max-w-xl space-y-8 px-4">
          <h1 className="text-3xl font-bold text-black">Request a listing</h1>
          {message ? (
            <p className="font-semibold">{message}</p>
          ) : (
            <>
              <section className="space-y-3">
                <label className="block">
                  <span className="mb-1 block text-sm font-semibold">
                    Farm or business name
                  </span>
                  <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    className="w-full rounded-md border-2 border-black px-3 py-2"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-sm font-semibold">Type</span>
                  <select
                    value={kind}
                    onChange={(event) =>
                      setKind(event.target.value as FarmMapKind)
                    }
                    className="w-full rounded-md border-2 border-black px-3 py-2"
                  >
                    {FARM_MAP_KINDS.map((item) => (
                      <option key={item} value={item}>
                        {FARM_MAP_KIND_LABELS[item]}
                      </option>
                    ))}
                  </select>
                </label>
              </section>
              <section className="space-y-3">
                <p className="text-sm font-semibold">Products and services</p>
                <div className="flex flex-wrap gap-2">
                  {FARM_MAP_PRODUCTS.map((product) => (
                    <button
                      key={product}
                      type="button"
                      onClick={() => toggleProduct(product)}
                      className={joinClassNames(
                        "rounded-md border-2 border-black px-3 py-1.5 text-sm font-semibold",
                        products.includes(product)
                          ? "bg-primary-yellow"
                          : "bg-white"
                      )}
                    >
                      {FARM_MAP_PRODUCT_LABELS[product]}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={rawMilk}
                    onChange={(event) => setRawMilk(event.target.checked)}
                  />
                  Raw milk
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={regenerative}
                    onChange={(event) => setRegenerative(event.target.checked)}
                  />
                  Regenerative
                </label>
              </section>
              <section className="space-y-3">
                <label className="block">
                  <span className="mb-1 block text-sm font-semibold">
                    Address or town
                  </span>
                  <input
                    value={address}
                    onChange={(event) => setAddress(event.target.value)}
                    className="w-full rounded-md border-2 border-black px-3 py-2"
                  />
                </label>
              </section>
              <section className="space-y-3">
                <label className="block">
                  <span className="mb-1 block text-sm font-semibold">
                    Email
                  </span>
                  <input
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="w-full rounded-md border-2 border-black px-3 py-2"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-sm font-semibold">
                    Phone
                  </span>
                  <input
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                    className="w-full rounded-md border-2 border-black px-3 py-2"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-sm font-semibold">
                    Website
                  </span>
                  <input
                    value={website}
                    onChange={(event) => setWebsite(event.target.value)}
                    className="w-full rounded-md border-2 border-black px-3 py-2"
                  />
                </label>
                <input
                  value={company}
                  onChange={(event) => setCompany(event.target.value)}
                  className="hidden"
                  tabIndex={-1}
                  autoComplete="off"
                />
              </section>
              <p className="text-sm">
                Do you sell on Self-sown?{" "}
                <a href="/onboarding/user-type" className="underline">
                  Sign up
                </a>
              </p>
              <button
                type="button"
                onClick={() => void submit()}
                className="rounded-md border-2 border-black bg-black px-4 py-2 text-sm font-semibold text-white"
              >
                Send listing request
              </button>
              {error ? (
                <p className="text-sm font-semibold text-red-700">{error}</p>
              ) : null}
            </>
          )}
        </div>
      </div>
    </>
  );
}
