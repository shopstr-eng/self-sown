import { VS_PAGES } from "@/utils/seo/vs-pages";
import {
  makeSeoGetStaticPaths,
  makeSeoGetStaticProps,
} from "@/utils/seo/static-props";
export { default } from "@/components/seo/document";
export const getStaticPaths = makeSeoGetStaticPaths(VS_PAGES);
export const getStaticProps = makeSeoGetStaticProps(VS_PAGES);
