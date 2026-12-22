import { pricing } from "@/utils/seo/farm-reports";
export { default } from "@/components/seo/document";
export const getStaticProps = () => ({ props: { page: pricing } });
