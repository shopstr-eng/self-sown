import Head from "next/head";
import type { GetServerSideProps } from "next";
import type { FarmMapListingDetail } from "@self-sown/domain";
import FarmDetail from "@/components/farm-map/farm-detail";
import { getListingBySlug } from "@/utils/farm-map/queries";

export const getServerSideProps: GetServerSideProps = async (context) => {
  const slug = String(context.params?.slug ?? "");
  const listing = await getListingBySlug(slug);
  if (!listing) return { notFound: true };
  return { props: { listing } };
};

export default function FarmListingPage({
  listing,
}: {
  listing: FarmMapListingDetail;
}) {
  return (
    <>
      <Head>
        <title>{listing.name}</title>
        <meta
          name="description"
          content={`${listing.name} on the Self-sown farm map.`}
        />
      </Head>
      <div className="bg-earth-cream min-h-screen pt-24 pb-16">
        <div className="mx-auto w-full max-w-2xl px-4">
          <FarmDetail listing={listing} />
        </div>
      </div>
    </>
  );
}
