import { useEffect } from "react";
import { useRouter } from "next/router";

export default function AuthorizeAliasPage() {
  const router = useRouter();
  useEffect(() => {
    if (!router.isReady) return;
    const query = router.asPath.includes("?")
      ? router.asPath.slice(router.asPath.indexOf("?"))
      : "";
    void router.replace(`/oauth/authorize${query}`);
  }, [router]);
  return null;
}
