import { useRouter } from "next/router";
import { WHITEBUTTONCLASSNAMES } from "@/utils/STATIC-VARIABLES";
import { ArrowLeftIcon } from "@heroicons/react/24/outline";
import Link from "next/link";
import InfoPageFooter from "@/components/info-page-footer";

export default function PrivacyPolicy() {
  const router = useRouter();
  const policyContent = [
    {
      title: "Introduction",
      content:
        "Self-sown (operated by Self-sown LLC, a wholly owned subsidiary of Shopstr Markets Inc.) is committed to protecting your privacy and to being honest about the data we handle. The platform is built on two layers: a decentralized core (the Nostr protocol and the Bitcoin/Lightning network) that keeps you in control of your identity and funds, and a hosted backend we operate to make the marketplace fast and to power optional features like card payments, email notifications, custom domains, and analytics. This policy explains, plainly, what stays under your control, what we store on our servers, and how it is protected.",
    },
    {
      title: "How the Platform Is Structured",
      content:
        "Browsing, listing, and peer-to-peer messaging run on open Nostr and Bitcoin protocols, so much of your activity never requires an account with us. To support performance and optional features, we also operate a hosted backend: a PostgreSQL database that caches public Nostr data and stores account, payment, order, email, storefront, affiliate, and analytics records. We aim to minimize what we store, but we do store more than a purely static site would, and the sections below describe exactly what.",
    },
    {
      title: "Cached Nostr Data",
      content:
        "To deliver fast page loads, server-side rendering, search, and link previews, our backend caches public Nostr events in PostgreSQL. This includes product listings and metadata, shop and user profiles, reviews and comments, community posts, and relay/cart configuration. Encrypted direct messages and gift-wrapped order messages are cached only in their already-encrypted form. We store the ciphertext and cannot read their contents. This cached data mirrors what is already public on the relays you publish to.",
    },
    {
      title: "Public Content Safety Checks",
      content:
        "To help enforce our prohibited-content rules, supported public listings, profiles, storefronts, posts, images and PDFs are sent through OpenRouter, a model routing service, to the third-party model that performs the assessment. Prompts for these checks are sent to OpenRouter and the underlying model provider. These checks may occur before publication or when public content is retrieved for display. This includes the text and media being assessed, even when a proposed public upload is rejected. We do not send encrypted messages, private order records, or encrypted private attachments to this classifier. Automated checks can make mistakes. Content is withheld when it cannot be assessed, including during service outages. These checks do not control independent Nostr relays or third-party media hosts, whose copies may remain available or change after a check.",
    },
    {
      title: "Account & Sign-In Data",
      content:
        "You can use much of Self-sown without an account. If you choose to sign in with an email address or a third-party OAuth provider (Apple or Google), we store your email, a securely hashed version of your password (never the plaintext), and an encrypted copy of your Nostr secret key (nsec). Your nsec is encrypted with a key derived from your password or recovery key, so we cannot decrypt it or access your funds. Account recovery stores your email together with hashed recovery credentials and time-limited verification tokens.",
    },
    {
      title: "Bitcoin, Lightning & Cashu Data",
      content:
        "On-chain, Lightning, and Cashu payments occur on their respective networks and follow their own privacy models. These may involve transaction amounts, Bitcoin/Lightning addresses or payment requests, and time-stamped records. Cashu ecash provides additional privacy where implemented. We do not custody your funds.",
    },
    {
      title: "Card Payments (Stripe & Square)",
      content:
        "When you pay by card (for a Herd or Wrangler membership, or for orders placed through our checkout and AI agent (MCP) flows), payment is processed by Stripe — or, for sellers who have connected their own Square account, by Square — under that processor's own privacy policy. We never store full card numbers. We do store payment identifiers and records needed to operate these features, such as customer, subscription, and connected-account IDs, payment status, and subscription details. Where an order is processed through us, we also store the order amount, currency, and the buyer email and shipping address needed for fulfillment (see Order & Shipping Information). If a seller has enabled sales tax on Stripe card checkouts, Stripe also uses your shipping address to calculate the applicable US sales tax shown at checkout.",
    },
    {
      title: "In-Person Payments & Device Location",
      content: (
        <>
          When sellers use Stripe Terminal in the mobile app to accept in-person
          card payments, including Tap to Pay, location access is required to
          verify where payments occur and help reduce fraud and disputes.
          Stripe&apos;s iOS Terminal SDK declares collection of coarse
          (approximate) location for app functionality, and product-interaction
          data for app functionality and analytics. Stripe declares both
          categories as not linked to your identity and not used for advertising
          tracking; it does not declare precise location collection. On Android,
          Stripe Terminal can collect precise device location using GPS when
          fine-location permission is granted, or use network-based location
          otherwise. Its payment requests can include latitude and longitude
          alongside reader and payment identifiers, so we do not describe
          Android payment location as anonymous or unlinked to your account.
          Location is sent to Stripe for payment functionality and fraud
          prevention, security, and compliance. Self-sown does not separately
          collect or store device coordinates on its servers. Stripe retains
          geolocation data as necessary to provide its services, comply with
          law, prevent fraud and financial crime, and address legal claims and
          valid legal process. Stripe does not specify a
          Terminal-location-specific retention period in its public disclosures.
          See{" "}
          <a className="underline" href="https://stripe.com/privacy">
            Stripe&apos;s Privacy Policy
          </a>{" "}
          and{" "}
          <a
            className="underline"
            href="https://stripe.com/legal/privacy-center#how-long-will-stripe-keep-my-data"
          >
            retention information
          </a>
          . You can change location permission in your device settings; Stripe
          in-person payments will not work if the SDK cannot determine device
          location. Other features remain available without granting device
          location permission. Withdrawing permission does not delete
          information already sent to Stripe or prevent approximate location
          being inferred from IP addresses.
        </>
      ),
    },
    {
      title: "Email & Notifications (SendGrid)",
      content:
        "If you provide an email address (to sign in, to receive order updates, for abandoned-cart reminders, or as an affiliate), we store that address in our database in plaintext so we can deliver messages through our email provider, SendGrid. Emails are used for transactional and lifecycle messaging and are not sold or rented for third-party marketing. You can opt out of non-essential emails using the unsubscribe link in any such message. Sellers on the Herd plan can also authenticate their own sending domain so their automated flow emails and order emails are sent from their own email address; to enable this we store the domain name and its DNS verification status (we never ask for or store any login credentials for your DNS or email provider), and if the domain is not verified we automatically fall back to our own verified sender so messages always go out. When a seller on the Herd plan sends emails through their automated email flows, we record engagement analytics for that seller, such as whether a message was opened (using a small tracking pixel) and whether links inside it were clicked, so the seller can measure how their emails perform. This engagement data is private to the sending seller: every analytics request, whether in the orders dashboard or through our AI-agent (MCP) tools, is scoped to that seller's own account, so no seller can ever see another seller's analytics. Our own marketplace storefront runs as an ordinary seller account with no special privileges or admin view into other sellers' data, and we do not access or use an individual seller's raw email analytics for our own purposes.",
    },
    {
      title: "Text Messages (Twilio)",
      content:
        "Text messages are optional. If you opt in, we store your mobile number, the consent wording you agreed to and a record of messages sent, and use Twilio to deliver order alerts to sellers and order updates to buyers. An order alert may include the buyer's name, and an order update may include the shop's name. No mobile information is shared with third parties or affiliates for marketing or promotional purposes, and text messaging opt-in data and consent are not shared with any third party except the providers that deliver the messages. Mobile numbers and SMS opt-in data are not shared or sold to third parties for marketing purposes. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Configure the Twilio Messaging Service inbound webhook as https://self-sown.com/api/sms/inbound.",
    },
    {
      title: "AI Features (OpenRouter)",
      content:
        "Self-sown offers optional AI features: Sprout, an AI helper that anyone can chat with about public listings (at /sprout and on storefronts) and that can manage a seller's own shop conversationally (Settings → Sprout), and an AI-assisted website import for new storefronts. AI features are powered by third-party models accessed through OpenRouter, a model routing service. When you use these features, the content you submit and the account data Sprout reads (including order details) are sent to OpenRouter and the underlying model provider, solely to generate the response you asked for. The seller assistant is restricted to the seller's own account and a limited set of actions — it cannot move funds or read end-to-end-encrypted message contents.",
    },
    {
      title: "Order & Shipping Information",
      content:
        "Order coordination conducted over Nostr direct messages is end-to-end encrypted and unreadable by us. However, to fulfill orders, certain details are stored on our servers in plaintext: when you check out as a guest, place an order via an AI agent, or pay by card, your buyer email and shipping address are stored so the seller can fulfill the order and so we can route notifications. Sellers receive the information needed to ship your order and are responsible for handling it. If a seller uses our integrated shipping-label tools, your shipping address is also shared with Shippo (through the seller's own connected Shippo account) to verify the address, quote shipping rates, and create shipping or return labels.",
    },
    {
      title: "Analytics & Marketing Attribution",
      content:
        "We collect server-side analytics to understand traffic and to attribute referrals and affiliate links. This includes your IP address, browser user-agent, referrer, and UTM campaign parameters (source, medium, campaign, term, and content). We also use Google Analytics 4, when you opt in, to measure page views and understand traffic sources such as organic search and referrals from AI assistants. Google receives browser and device information, limited public paths or generic page categories, and recognized referring sites. We also send confirmed new seller signups and, separately, the optional answer to how you heard about us. We do not send account keys, email addresses or free text in those events. Google may set analytics cookies. We remember consent in your browser and use tab storage for referral attribution and to connect a newly created account to its role choice. We remove query strings and fragments from URLs sent to Google Analytics so private tokens and other URL parameters are not included. You can accept or reject optional analytics in the site prompt, and change that choice using Privacy settings. We do not use this analytics data to build advertising profiles or sell it to advertisers.",
    },
    {
      title: "Sellers, Storefronts & Custom Domains",
      content:
        "If you sell on Self-sown, we store operational records for your storefront, including your shop URL slug, inventory counts and variants, and, if you connect a custom domain, the domain name along with its TLS and verification status. This data is used to run your storefront and route visitors to it.",
    },
    {
      title: "Affiliate Program Data",
      content:
        "If you participate in a seller's affiliate program, we store the information needed to track and pay you, including your name, email address, Lightning address, and (for card payouts) your Stripe account ID, as well as referral and payout records. This data is used to calculate commissions and settle payouts.",
    },
    {
      title: "Local Browser Storage",
      content:
        "Our web interface also keeps data locally in your browser that we cannot access, including in-browser keys (if you choose that storage option), user preferences, relay selections, and interface settings. You can clear this at any time through your browser settings.",
    },
    {
      title: "Third-Party Services",
      content:
        "Depending on how you use Self-sown, your data may be handled by third parties with their own privacy practices, including Stripe and Square (card payments, payouts, and sales-tax calculation), SendGrid (email delivery), Shippo (shipping address verification, rate quotes, and labels when a seller uses our shipping-label tools), OpenRouter and the underlying model providers (Sprout, website import, and public-content safety checks), Apple and Google (OAuth sign-in), YouTube (video content linked from our pages), Neon (database hosting), Google Fonts (storefront typography), Nostr relays you select, Bitcoin/Lightning nodes (including seller-operated LNbits nodes used for agent-paid checkouts), Cashu mints, Blossom media hosts, and DNS providers (for custom domains and NIP-05 verification). We recommend reviewing the privacy policies of any third-party services you rely on.",
    },
    {
      title: "Data Retention",
      content:
        "Cached Nostr data is retained to keep the marketplace responsive and may be refreshed or pruned over time. Account, payment, order, subscription, affiliate, and analytics records are retained as long as needed to provide the service and to meet legal, financial, and operational obligations. Content you publish to Nostr relays is outside our control and may persist on those relays according to each relay's own retention policy.",
    },
    {
      title: "Security Measures",
      content:
        "Security is maintained through open-source code (our codebase is publicly available for review), password hashing and encryption of sensitive material such as your nsec, encrypted transport, cryptographic protocols for communications, and Bitcoin network security for transactions. You remain responsible for safeguarding your private keys, passwords, and wallets.",
    },
    {
      title: "User Rights and Control",
      content:
        "You retain control over your private keys and funds, your listings, your relay selections, and your communication preferences. You can clear local browser data at any time, and opt out of non-essential emails via the unsubscribe link. To request access to or deletion of account, order, email, or affiliate records stored on our backend, contact us through the channels below; some records may be retained where required for legal or financial reasons. Note that content published to Nostr relays may persist independently of us.",
    },
    {
      title: "Changes to Privacy Policy",
      content:
        "We may update this policy as the platform evolves, for example when we add or change hosted features. Material changes will be reflected here along with an updated date at the top of this page. Continued use of Self-sown after an update constitutes acceptance of the revised policy.",
    },
    {
      title: "Contact Information",
      content:
        "For privacy-related questions or data requests, you can reach the Self-sown team through our Nostr channels or GitHub repository.",
    },
  ];

  return (
    <>
      {/* Main container with new background pattern */}
      <div className="flex min-h-screen flex-col bg-white py-8 md:pb-20">
        {/* Centered content with a max-width for readability */}
        <div className="container mx-auto max-w-4xl px-4">
          <div className="mb-12">
            {/* Back button with new neo-brutalist style */}
            <button
              onClick={() => router.back()}
              className={`${WHITEBUTTONCLASSNAMES} mb-8 flex items-center gap-2`}
            >
              <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
              Back
            </button>
            <h1 className="text-center text-5xl font-bold text-black">
              Privacy Policy
            </h1>
            <p className="mt-4 text-center text-lg text-zinc-600">
              How Self-sown protects your privacy
            </p>
            <p className="mt-2 text-center text-sm text-zinc-500">
              Last updated: 2027-01-02
            </p>
            <p className="mt-5 text-center">
              <Link href="/delete-account" className="font-semibold underline">
                Request account or data deletion
              </Link>
            </p>
          </div>

          {/* Map through content and create styled cards */}
          <div className="space-y-6">
            {policyContent.map((section) => (
              <div
                key={section.title}
                // Applying the new neo-brutalist card style
                className="shadow-neo rounded-lg border-2 border-black bg-white p-6"
              >
                <h3 className="mb-2 text-lg font-bold text-black">
                  {section.title}
                </h3>
                <p className="leading-relaxed text-zinc-700">
                  {section.content}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
      <InfoPageFooter />
    </>
  );
}
