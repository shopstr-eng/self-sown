import { Breadcrumbs, BreadcrumbItem, Divider } from "@heroui/react";
import { useRouter } from "next/router";
import { joinClassNames } from "@/utils/class-names";

const pathMap: { [key: string]: string } = {
  settings: "Settings",
  "market-profile": "Market Profile",
  "user-profile": "Profile",
  profile: "Profile",
  account: "Account Settings & Preferences",
  "shop-profile": "Stall Profile",
  stall: "Market Stall",
  "map-pin": "Map pin",
  community: "Community Management",
  "api-keys": "API Keys",
  "connected-apps": "Connected apps",
  "email-flows": "Email Flows",
  blog: "Blog",
  payments: "Payments",
  addresses: "Saved Addresses",
  shipping: "Shipping",
  calendar: "Events & Bookings",
  "self-host": "Self-Host Your Store",
};

export const SettingsBreadCrumbs = () => {
  const router = useRouter();
  const path = router.pathname.split("/").splice(1);

  return (
    <>
      <Breadcrumbs
        key="foreground"
        color="success"
        classNames={{
          base: "pb-2 w-full min-w-0",
          list: "flex-wrap",
        }}
      >
        {path.map((p, i) => {
          const itemClassName = joinClassNames(
            "ml-2 text-black text-2xl font-bold whitespace-normal break-words",
            i !== path.length - 1 ? "opacity-50 hover:opacity-100" : ""
          );
          return (
            <BreadcrumbItem
              key={i}
              onClick={() => {
                router.push(`/${p}`);
              }}
              classNames={{
                base: "min-w-0",
                item: itemClassName,
                separator: "text-black text-2xl",
              }}
            >
              {pathMap[p]}
            </BreadcrumbItem>
          );
        })}
      </Breadcrumbs>
      <Divider className="mb-2" />
    </>
  );
};
