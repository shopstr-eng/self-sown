import AndroidDownloadBadges from "@/components/android-download-badges";
import { useRouter } from "next/router";
import {
  BuildingStorefrontIcon,
  ChevronRightIcon,
  Cog6ToothIcon,
  DevicePhoneMobileIcon,
  UserIcon,
  UserGroupIcon,
  ArrowRightStartOnRectangleIcon,
  KeyIcon,
  EnvelopeIcon,
  NewspaperIcon,
  CalendarDaysIcon,
  CreditCardIcon,
  TruckIcon,
  MapPinIcon,
  ServerStackIcon,
} from "@heroicons/react/24/outline";
import { LogOut } from "@/utils/nostr/nostr-helper-functions";
import ProtectedRoute from "@/components/utility-components/protected-route";
import { useProMembership } from "@/components/utility-components/pro-membership-context";
import SproutIcon from "@/components/assistant/sprout-icon";

const SettingsPage = () => {
  const router = useRouter();
  const { membership } = useProMembership();

  const settingsItems = [
    {
      id: "market-profile",
      title: "Market Profile",
      description: "Edit your market profile",
      icon: UserIcon,
      iconBg: "bg-slate-600",
      route: "/settings/market-profile",
    },
    {
      id: "market",
      title: "Market Stall",
      description: "Manage your storefront, products, and discounts",
      icon: BuildingStorefrontIcon,
      iconBg: "bg-slate-600",
      route: "/settings/stall",
    },
    {
      id: "map-pin",
      title: "Map pin",
      description: "Set or claim your pin on the farm map",
      icon: MapPinIcon,
      iconBg: "bg-slate-600",
      route: "/settings/map-pin",
    },
    {
      id: "assistant",
      title: "Sprout",
      description: "Chat to manage your stall, products, and orders",
      icon: SproutIcon,
      iconBg: "bg-slate-600",
      route: "/settings/assistant",
    },
    {
      id: "email-flows",
      title: "Email Flows",
      description: "Create automated email sequences for your customers",
      icon: EnvelopeIcon,
      iconBg: "bg-slate-600",
      route: "/settings/email-flows",
    },
    {
      id: "calendar",
      title: "Events & Bookings",
      description: "Manage stall events, availability and reservations",
      icon: CalendarDaysIcon,
      iconBg: "bg-slate-600",
      route: "/settings/calendar",
    },
    {
      id: "blog",
      title: "Blog",
      description:
        "Write blog posts for your storefront and optionally email them to your audience",
      icon: NewspaperIcon,
      iconBg: "bg-slate-600",
      route: "/settings/blog",
    },
    {
      id: "community",
      title: "Community Management",
      description: "Create and manage your seller community",
      icon: UserGroupIcon,
      iconBg: "bg-slate-600",
      route: "/settings/community",
    },
    {
      id: "payments",
      title: "Payments",
      description:
        "Manage your Stripe account, payouts, bank accounts, and verification info",
      icon: CreditCardIcon,
      iconBg: "bg-slate-600",
      route: "/settings/payments",
    },
    {
      id: "shipping",
      title: "Shipping",
      description:
        "Manage default ship-from address, parcel templates, carriers, return labels, and view label history",
      icon: TruckIcon,
      iconBg: "bg-slate-600",
      route: "/settings/shipping",
    },
    {
      id: "addresses",
      title: "Saved Addresses",
      description: "Manage the shipping addresses you reuse during checkout",
      icon: MapPinIcon,
      iconBg: "bg-slate-600",
      route: "/settings/addresses",
    },
    {
      id: "account",
      title: "Account Settings & Preferences",
      description:
        "Back up your account, manage your payment settings, and configure your data storage",
      icon: Cog6ToothIcon,
      iconBg: "bg-slate-600",
      route: "/settings/account",
    },
    {
      id: "api-keys",
      title: "API Keys",
      description: "Manage API keys for MCP and AI agent access",
      icon: KeyIcon,
      iconBg: "bg-slate-600",
      route: "/settings/api-keys",
    },
    {
      id: "connected-apps",
      title: "Connected apps",
      description: "Review and revoke apps signed in with OAuth",
      icon: KeyIcon,
      iconBg: "bg-slate-600",
      route: "/settings/connected-apps",
    },
    // Wrangler (lifetime) only: download a self-hostable copy of your store.
    ...(membership.isLifetime
      ? [
          {
            id: "self-host",
            title: "Self-Host Your Store",
            description:
              "Download a setup bundle to run your own private copy of your store",
            icon: ServerStackIcon,
            iconBg: "bg-slate-600",
            route: "/settings/self-host",
          },
        ]
      : []),
  ];

  return (
    <ProtectedRoute>
      <div className="bg-earth-cream flex min-h-screen flex-col pt-24 pb-20">
        <div className="mx-auto w-full max-w-3xl px-4">
          <h1 className="mb-6 text-4xl font-bold text-black">Settings</h1>

          {/* Account Section */}
          <div className="mb-10">
            <h2 className="mb-3 text-xl font-bold text-black">Account</h2>
            <div className="shadow-neo divide-y divide-gray-200 overflow-hidden rounded-md border-2 border-black bg-white">
              {settingsItems.map((item) => {
                const IconComponent = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => void router.push(item.route)}
                    className="active:bg-primary-yellow w-full cursor-pointer p-4 transition-colors hover:bg-gray-50 focus-visible:outline-offset-[-3px]"
                  >
                    <div className="flex items-center gap-3">
                      <IconComponent className="text-primary-green h-5 w-5 shrink-0" />
                      <span
                        className="flex-1 text-left font-semibold text-black"
                        title={item.description}
                      >
                        {item.title}
                      </span>
                      <ChevronRightIcon
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0"
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mobile App Section */}
          <div className="mb-10">
            <h2 className="mb-3 text-xl font-bold text-black">Mobile App</h2>
            <div className="shadow-neo rounded-md border-2 border-black bg-white p-4">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-center gap-3">
                  <div className="bg-primary-green shrink-0 rounded-md border-2 border-black p-2.5">
                    <DevicePhoneMobileIcon className="h-5 w-5 text-white" />
                  </div>
                  <div className="text-left">
                    <h3 className="text-base font-bold text-black">
                      Self-sown Vendor for Android
                    </h3>
                    <p className="text-sm text-gray-600">
                      Manage your stall, orders, and in-person sales from your
                      phone
                    </p>
                  </div>
                </div>
                <AndroidDownloadBadges />
              </div>
            </div>
          </div>

          {/* Log out Section */}
          <div>
            <button
              onClick={() => {
                LogOut();
                router.push("/marketplace");
              }}
              className="group shadow-neo w-full transform cursor-pointer rounded-md border-2 border-black bg-white p-4 transition-transform hover:-translate-y-0.5 hover:bg-red-100 active:translate-y-0.5"
            >
              <div className="flex items-center gap-3">
                <ArrowRightStartOnRectangleIcon className="h-5 w-5 shrink-0 text-red-600" />
                <div className="flex-1 text-left">
                  <h3 className="text-base font-bold text-black">Log out</h3>
                </div>
              </div>
            </button>
          </div>
        </div>
      </div>
    </ProtectedRoute>
  );
};

export default SettingsPage;
