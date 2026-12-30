/** @jest-environment node */
import { nip19 } from "nostr-tools";
import { getServerSideProps } from "@/pages/communities/[naddr]";
import { fetchCommunityByPubkeyAndIdentifier } from "@/utils/db/db-service";
import type { GetServerSidePropsContext } from "next";

jest.mock("@/utils/db/db-service", () => ({
  fetchCommunityByPubkeyAndIdentifier: jest.fn(),
}));
jest.mock("@/components/communities/CommunityFeed", () => () => null);
jest.mock("@/components/utility-components/ss-spinner", () => () => null);

test("does not render a withheld cached community or emit its Open Graph content", async () => {
  const pubkey = "a".repeat(64);
  (fetchCommunityByPubkeyAndIdentifier as jest.Mock).mockResolvedValue(null);
  const naddr = nip19.naddrEncode({
    pubkey,
    identifier: "withheld",
    kind: 34550,
  });
  const result = await getServerSideProps({
    query: { naddr },
  } as unknown as GetServerSidePropsContext);
  expect(fetchCommunityByPubkeyAndIdentifier).toHaveBeenCalledWith(
    pubkey,
    "withheld"
  );
  expect(result).toEqual({ notFound: true });
  expect(result).not.toHaveProperty("props");
});
