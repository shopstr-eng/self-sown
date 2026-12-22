import Head from "next/head";
import { indexableCommunity } from "@/utils/seo/community-index";
import { useContext, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { nip19 } from "nostr-tools";
import { CommunityContext } from "@/utils/context/context";
import { Community } from "@/utils/types/types";
import SelfSownSpinner from "@/components/utility-components/ss-spinner";
import CommunityFeed from "@/components/communities/CommunityFeed";
import { sanitizeUrl } from "@braintree/sanitize-url";
import { GetServerSideProps } from "next";
import { OgMetaProps, DEFAULT_OG } from "@/components/og-head";
import { fetchCommunityByPubkeyAndIdentifier } from "@/utils/db/db-service";
import { parseCommunityEvent } from "@/utils/parsers/community-parser-functions";

type CommunityPageProps = {
  ogMeta: OgMetaProps;
  community: Community | null;
};

export const getServerSideProps: GetServerSideProps<
  CommunityPageProps
> = async (context) => {
  const { naddr } = context.query;
  const naddrStr = typeof naddr === "string" ? naddr : "";

  if (!naddrStr) {
    return { props: { ogMeta: DEFAULT_OG, community: null } };
  }

  try {
    const decoded = nip19.decode(naddrStr);
    if (decoded.type === "naddr" && decoded.data.kind === 34550) {
      const { pubkey, identifier } = decoded.data;
      const event = await fetchCommunityByPubkeyAndIdentifier(
        pubkey,
        identifier
      );
      if (event) {
        const community = parseCommunityEvent(event);
        if (community) {
          if (!community.relaysList) delete community.relaysList;
          return {
            props: {
              ogMeta: {
                title: community.name || "Self-sown Community",
                description:
                  community.description ||
                  "Check out this community on Self-sown!",
                image: community.image || "/self-sown-black.png",
                url: `/communities/${naddrStr}`,
              },
              community,
            },
          };
        }
      }
      // naddr decoded but no community found — this community doesn't exist.
      return { notFound: true };
    }
  } catch (error) {
    console.error("SSR OG fetch error for community:", error);
  }

  // Invalid naddr or decode error — treat as not found.
  return { notFound: true };
};

const SingleCommunityPage = ({
  community: ssrCommunity,
}: CommunityPageProps) => {
  const router = useRouter();
  const { naddr } = router.query;
  const { communities } = useContext(CommunityContext);
  const [community, setCommunity] = useState<Community | null>(
    ssrCommunity ?? null
  );
  const [isLoading, setIsLoading] = useState(ssrCommunity === null);

  useEffect(() => {
    if (naddr && typeof naddr === "string" && communities.size > 0) {
      try {
        const decoded = nip19.decode(naddr);
        if (decoded.type === "naddr" && decoded.data.kind === 34550) {
          const { pubkey, identifier } = decoded.data;
          for (const c of communities.values()) {
            if (c.pubkey === pubkey && c.d === identifier) {
              setCommunity(c);
              break;
            }
          }
        }
      } catch (e) {
        console.error("Failed to decode naddr:", e);
      } finally {
        setIsLoading(false);
      }
    } else if (communities.size > 0) {
      setIsLoading(false);
    }
  }, [naddr, communities]);

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-white">
        <SelfSownSpinner label="Loading Community..." />
      </div>
    );
  }

  if (!community) {
    return (
      <div className="flex h-screen items-center justify-center bg-white">
        <p className="text-xl font-bold text-black">Community not found.</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-white pt-20">
      {(!ssrCommunity || !indexableCommunity(ssrCommunity)) && (
        <Head>
          <meta name="robots" content="noindex, follow" key="robots" />
        </Head>
      )}
      <div className="container mx-auto max-w-3xl px-4 py-8">
        {/* Community Header - Neo-brutalist Banner */}
        <div className="shadow-neo mb-8 overflow-hidden rounded-lg border-4 border-black">
          {community.image ? (
            <div
              className="relative h-48 w-full bg-cover bg-center"
              style={{
                backgroundImage: `url(${sanitizeUrl(community.image)})`,
              }}
            >
              <div className="absolute inset-0 bg-linear-to-b from-transparent to-black/50"></div>
            </div>
          ) : (
            <div className="flex h-48 w-full items-center justify-center bg-gray-200">
              <p className="text-2xl font-bold tracking-wide text-gray-600 uppercase">
                Community Banner
              </p>
            </div>
          )}
        </div>

        <h1 className="mb-2 text-4xl font-bold text-black">{community.name}</h1>
        <p className="mb-8 text-lg text-gray-700">{community.description}</p>

        <h2 className="mb-2 text-2xl font-bold">Community posts</h2>
        <p>
          Read updates from {community.name} below. Posts load from Nostr
          relays.{" "}
          <a className="underline" href="/communities">
            Browse other local food communities
          </a>
          .
        </p>
        <div className="mt-8">
          <CommunityFeed community={community} />
        </div>
      </div>
    </div>
  );
};

export default SingleCommunityPage;
