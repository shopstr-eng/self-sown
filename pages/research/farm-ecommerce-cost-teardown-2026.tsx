import { getSeoPage } from "@/utils/seo";
import { teardown } from "@/utils/seo/farm-reports";
export { default } from "@/components/seo/document";
export const getStaticProps = () => ({
  props: { page: getSeoPage(teardown.path) ?? teardown },
});
