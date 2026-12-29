import { getSeoPage } from "@/utils/seo";
import { pricing } from "@/utils/seo/farm-reports";
export { default } from "@/components/seo/document";
export const getStaticProps = () => ({
  props: { page: getSeoPage(pricing.path) ?? pricing },
});
