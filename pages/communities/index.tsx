import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { useContext, useState, useMemo } from "react";
import { CommunityContext } from "@/utils/context/context";
import CommunityCard from "@/components/communities/CommunityCard";
import { Input, Divider } from "@heroui/react";
import SelfSownSpinner from "@/components/utility-components/ss-spinner";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";

import { publicCommunities } from "@/utils/server/public-communities";
import type { Community } from "@/utils/types/types";

export async function getServerSideProps() {
  return { props: { initial: await publicCommunities() } };
}
const CommunitiesDiscoveryPage = ({
  initial = [],
}: {
  initial?: Community[];
}) => {
  const { communities, isLoading } = useContext(CommunityContext);
  const { pubkey } = useContext(SignerContext);
  const [searchQuery, setSearchQuery] = useState("");

  const { myCommunities, otherCommunities } = useMemo(() => {
    const all = communities.size ? Array.from(communities.values()) : initial;
    const my = pubkey ? all.filter((c) => c.pubkey === pubkey) : [];
    const others = pubkey ? all.filter((c) => c.pubkey !== pubkey) : all;
    return { myCommunities: my, otherCommunities: others };
  }, [communities, pubkey, initial]);

  const filteredOtherCommunities = useMemo(() => {
    if (!searchQuery) {
      return otherCommunities;
    }
    return otherCommunities.filter(
      (community) =>
        community.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        community.description.toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [otherCommunities, searchQuery]);

  return (
    <div className="flex min-h-screen flex-col bg-white pt-24 pb-20">
      <div className="container mx-auto max-w-7xl px-4">
        {/* Always rendered (also during the initial load) so the server
            HTML that crawlers read has a page heading. */}
        <h1 className="mb-6 text-center text-5xl font-bold text-black">
          Discover Communities
        </h1>
        <p className="mx-auto mb-8 max-w-2xl text-center text-lg text-zinc-700">
          Find local food buying clubs and groups run by producers. Search by
          name or product, then visit a community to read updates and discuss
          pickup with other members.
        </p>
        {isLoading && communities.size === 0 && !initial.length ? (
          <div className="flex justify-center pt-10">
            <SelfSownSpinner label="Loading communities..." />
          </div>
        ) : (
          <>
            {/* --- Main Heading and Search Bar (Centered) --- */}
            <div className="mb-12 flex justify-center">
              <Input
                isClearable
                aria-label="Search"
                placeholder="Search communities..."
                value={searchQuery}
                onClear={() => setSearchQuery("")}
                onValueChange={setSearchQuery}
                className="max-w-lg"
                classNames={{
                  input: "text-black font-medium",
                  inputWrapper:
                    "border-4 border-black shadow-neo bg-white rounded-lg h-14",
                }}
                startContent={
                  <span
                    aria-hidden="true"
                    className="pointer-events-none shrink-0 text-lg leading-none"
                  >
                    <MagnifyingGlassIcon
                      aria-hidden="true"
                      className="inline h-[1em] w-[1em] align-[-0.125em]"
                    />
                  </span>
                }
              />
            </div>

            {/* --- User's Pinned Communities (Conditional) --- */}
            {myCommunities.length > 0 && (
              <div className="mb-12">
                <h2 className="mb-6 text-3xl font-bold text-black">
                  My Community
                </h2>
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {myCommunities.map((community) => (
                    <CommunityCard key={community.id} community={community} />
                  ))}
                </div>
                <Divider className="my-12 h-1 bg-black" />
              </div>
            )}

            {/* --- Grid of Other Communities --- */}
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filteredOtherCommunities.map((community) => (
                <CommunityCard key={community.id} community={community} />
              ))}
            </div>

            {/* --- Message for No Search Results --- */}
            {!isLoading &&
              filteredOtherCommunities.length === 0 &&
              searchQuery && (
                <div className="mt-10 text-center text-gray-700">
                  <p className="text-lg">No communities match your search.</p>
                </div>
              )}
          </>
        )}
      </div>
    </div>
  );
};

export default CommunitiesDiscoveryPage;
