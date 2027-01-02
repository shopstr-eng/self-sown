import { useState } from "react";
import { useRouter } from "next/router";
import Head from "next/head";
import Link from "next/link";
import { safeJsonLdString } from "@/utils/safe-json-ld";
import { SITE_URL } from "@/utils/site-url";
import { WHITEBUTTONCLASSNAMES } from "@/utils/STATIC-VARIABLES";
import { ArrowLeftIcon } from "@heroicons/react/24/outline";
import { joinClassNames } from "@/utils/class-names";
import { APPLE_PAY_SERVICE_DISCLAIMER } from "@self-sown/domain";
import InfoPageFooter from "@/components/info-page-footer";

export default function Faq() {
  const router = useRouter();
  const faqSections = [
    {
      title: "General Information",
      items: [
        {
          title: "What is Self-sown?",
          content:
            "Self-sown is an online marketplace where farmers, food makers, and artisans sell local food and handmade goods directly to the people who buy them. Sellers set their own prices and get paid directly, and buyers can pay by credit or debit card (Stripe or Square), Bitcoin (Lightning Network and Cashu ecash), or manual methods like cash at pickup. It runs on Nostr, an open network, so each seller's store and customer list belong to them.",
        },
        {
          title: "What is Nostr?",
          content:
            "Nostr is a protocol that allows you to take control of your digital identity and data. No one can stop you from posting what you want, and you can use your Nostr keys to sign into any other compatible Nostr applications, taking your content with you.",
        },
      ],
    },
    {
      title: "Payments",
      items: [
        {
          title: "What payment methods are accepted?",
          content:
            "Self-sown supports Bitcoin payments through the Lightning Network, Cashu, and Nostr Wallet Connect, as well as credit and debit card payments via Stripe or Square (including Apple Pay where the seller's processor supports it) and other fiat options such as Cash App, Venmo, Zelle, PayPal, Apple Pay, and Google Pay. Shoppers and sellers can also arrange cash payments directly during pickup or delivery.",
          // This answer advertises Apple Pay acceptance, so Apple's rules
          // require Apple's own mark here (toolkit SVG, served unmodified —
          // no crop/recolor/overlay; see packages/domain/src/tap-to-pay-marketing-copy.ts).
          applePayMark: true,
        },
        {
          title: "Will I be charged sales tax?",
          content:
            "Only if the seller has turned it on for card checkout. When they have, Stripe automatically calculates the correct US sales tax from your shipping address and adds it at checkout, so you'll see the exact amount before you pay. If a seller hasn't enabled it, or you pay with Bitcoin (Lightning or Cashu), no sales tax is added through the platform.",
        },
        {
          title: "How do I claim a Cashu payment?",
          content:
            "You can instantly claim a received Cashu token to the Lightning address set on your Nostr profile by clicking the claim button then the redeem button when on the orders page. You can also receive the token directly into the integrated Cashu wallet and pay out to an external Lightning wallet at any time, or copy and paste the token into an external Cashu wallet (like Minibits, Coinos, cashu.me, etc.). Setting your profile payment preference to Lightning also automatically handles the claiming of tokens for you.",
        },
        {
          title: "What is Nostr Wallet Connect?",
          content:
            "Nostr Wallet Connect (NIP-47) is a secure protocol that lets you connect your personal Lightning wallet (like Alby or Umbrel) to Self-sown. When you check out, Self-sown will ask your wallet to pay the invoice directly, so you don't have to copy and paste. You can set this up in 'Settings' -> 'Wallet Connection'.",
        },
        {
          title: "Does Self-sown control my funds with NIP-47?",
          content:
            "No. Self-sown never sees your private keys or has control of your funds. The NWC connection only gives Self-sown permission to request payments for purchases you initiate. Depending on your wallet settings, you may need to approve each payment, or you can configure a spending budget that allows automatic payments up to a certain amount.",
        },
      ],
    },
    {
      title: "Selling",
      items: [
        {
          title: "How do I start selling on Self-sown?",
          content:
            "To start selling, you'll simply need to: 1) Sign in with your email, Google or Apple account, or existing Nostr keys, 2) Set up your profile in settings, 3) List your products with descriptions and images, 4) Start receiving orders.",
        },
        {
          title: "How much does it cost to sell?",
          content:
            "Starting is free, with unlimited listings and no mandatory transaction fees, ever. Self-sown never adds a fee of its own. Bitcoin payments have no fees at all, and if you choose to accept cards through Stripe or Square, that processor charges its own standard processing fee. The free plan also includes custom stall design, custom product pages, a community page, and shipping labels through your own Shippo account. Herd is $21/month (or $168/year, saving 33%) and adds self-serve custom domains, affiliate management, discount codes, automated email flows, AI agent (MCP) access, and Sprout, an in-app AI helper that manages your stall through chat. Prefer to pay once? Wrangler is a one-time $2,100 purchase for lifetime access to every Herd feature. You can set an optional donation rate to support the platform, but that's always your choice.",
        },
        {
          title: "Is there a free trial of Herd?",
          content:
            "Yes. New sellers get a 30-day free trial of Herd with no payment required up front. All Herd features are included for the trial period, and we'll remind you to pay for your selected plan before the trial ends. You can stay on the free plan at any time.",
        },
        {
          title: "What is Sprout?",
          content:
            "Sprout is Self-sown's AI market helper. Anyone can ask Sprout about food, shops and deals at self-sown.com/sprout. Herd sellers can also have Sprout help run their stall under 'Settings' -> 'Sprout'. There, Sprout works through the same MCP tools external AI agents use: ask it about orders, listings, stock, discounts, and analytics, or tell it to make changes like adding a listing, updating stock, sending a one-off broadcast email, or buying a shipping label for a paid order. AI features are powered by third-party models accessed through OpenRouter, a model routing service. Prompts are sent to OpenRouter and the underlying model provider, including your chat and the account data Sprout reads to generate answers. Moving money, deleting listings or discount codes, and sending direct messages to buyers stay manual by design.",
        },
        {
          title: "What types of items can I sell?",
          content:
            "Self-sown supports a wide range of local food and goods, including farm-fresh produce, meat, eggs, dairy, baked goods, honey, and more. Each listing should clearly indicate the category and any shipping requirements.",
        },
        {
          title: "How does shipping work?",
          content:
            "Vendors can offer different fulfillment options including free shipping, local pickup, or an added shipping cost, all handled directly by the merchant. The shipping method and any restrictions should be clearly specified in each listing. Shipping labels (via Shippo) are free to use; Shippo bills your own account for postage.",
        },
        {
          title: "Can I collect sales tax?",
          content:
            "Yes. If you've connected a Stripe account, you can turn on automatic sales tax under 'Settings' -> 'Payments'. Once you add the US states where you're registered, Stripe calculates the correct sales tax from each buyer's shipping address and shows it at checkout on card orders. It's free to use and available to every Stripe-connected seller, and it isn't part of Herd.",
        },
      ],
    },
    {
      title: "Communities",
      items: [
        {
          title: "What are Communities?",
          content:
            "Communities are public forums hosted by sellers to interact directly with their customers. Vendors can post announcements, updates, and news about their products, and any user can reply to these announcements to ask questions or give feedback.",
        },
        {
          title: "Who can post in a community?",
          content:
            "Only the community creator and designated moderators (typically the seller) can create new top-level posts, which are called 'announcements'. This ensures the main feed stays on-topic with official updates.",
        },
        {
          title: "Who can reply to announcements?",
          content:
            "Anyone can reply to an announcement. However, all replies must be approved by a moderator before they become publicly visible. This helps maintain a safe and constructive environment.",
        },
        {
          title: "How do I create my own community?",
          content:
            "If you are a seller, you can create and manage your communities by going to 'Settings' -> 'Community Management'. From there, you can create new communities or edit your existing ones.",
        },
        {
          title: "Can I create more than one community?",
          content:
            "Yes, sellers can create and manage multiple communities. You can find all of your communities under 'Settings' -> 'Community Management'.",
        },
        {
          title: "How do I delete a community?",
          content:
            "You can delete a community you created from the 'Community Management' page in your settings. Please be aware that this action is permanent and cannot be undone.",
        },
      ],
    },
    {
      title: "Account & Privacy",
      items: [
        {
          title: "How do I create an account or sign in?",
          content:
            "Self-sown offers multiple ways to sign in. You can sign in with your email address or your Google or Apple account for a familiar experience, with no Nostr knowledge required. If you already have a Nostr account, you can sign in using a browser extension (Alby, nos2x, etc.) or bunker application (Amber, nsec.app, etc.) to keep your private key secure. It is also possible to sign in by pasting your nsec and setting a passphrase, but this is not recommended as it could potentially leak your private key.",
        },
        {
          title: "How are my messages and data kept private?",
          content:
            "All messages are encrypted using Nostr's encrypted messaging protocol, specifically NIP-17. No one but the parties involved in a transaction can see what is happening. Email notifications are also delivered alongside Nostr DMs so you never miss an important update, even if you're not actively using the app. Your data is stored on your selected relays and isn't accessible by third parties.",
        },
        {
          title: "Why am I unable to view my messages?",
          content:
            "If you are unable to view order or inquiry messages, this is most likely due to not having NIP-44 encryption/decryption permissions set within your extension or bunker application. Make sure to go into your settings to see if NIP-44 encryption is supported and approve those permissions. If the issue persists, you are also able to view messages via apps like 0xchat, Amethyst, and other Nostr clients as long as they support NIP-17 DMs.",
        },
      ],
    },
    {
      title: "Customer Experience",
      items: [
        {
          title: "Is there a rating system?",
          content:
            "Yes, Self-sown implements NIP-85 for reviews, allowing buyers to leave feedback for sellers and their products, helping build trust in the marketplace. To leave a review, find the leave a review button at the bottom of an order message window. Merchants are also able to carry over their reviews to other marketplaces that support NIP-85.",
        },
        {
          title: "How do I contact a seller?",
          content:
            "You can contact sellers through Self-sown's encrypted messaging system. Simply navigate to a listing and click on the merchant profile to send a secure message. Messages are sent as encrypted Nostr DMs, and email notifications are also delivered so the seller is alerted even if they're offline. If you signed in with email, Google, or Apple, all of this works without needing a separate Nostr client.",
        },
        {
          title: "Am I able to return an item?",
          content:
            "You can contact sellers directly in order to request a refund and initiate a return.",
        },
      ],
    },
  ];

  // State to manage which accordion item is open
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const handleToggle = (index: number) => {
    setOpenIndex(openIndex === index ? null : index);
  };

  // A counter to give each FAQ item a unique index across all sections
  let globalItemIndex = 0;

  return (
    <>
      <Head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: safeJsonLdString({
              "@context": "https://schema.org",
              "@type": "FAQPage",
              name: "Self-sown FAQ",
              url: `${SITE_URL}/faq`,
              mainEntity: faqSections.flatMap((section) =>
                section.items.map((item) => ({
                  "@type": "Question",
                  name: item.title,
                  acceptedAnswer: {
                    "@type": "Answer",
                    text: item.content,
                  },
                }))
              ),
            }),
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: safeJsonLdString({
              "@context": "https://schema.org",
              "@type": "BreadcrumbList",
              itemListElement: [
                {
                  "@type": "ListItem",
                  position: 1,
                  name: "Home",
                  item: SITE_URL,
                },
                {
                  "@type": "ListItem",
                  position: 2,
                  name: "FAQ",
                  item: `${SITE_URL}/faq`,
                },
              ],
            }),
          }}
        />
      </Head>
      {/* Main container with new background pattern */}
      <div className="flex min-h-screen flex-col bg-white py-8 md:pb-20">
        {/* Centered content with a smaller max-width for the FAQ layout */}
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
              Frequently Asked Questions
            </h1>
            <p className="mt-4 text-center text-lg text-zinc-600">
              Answers to common questions about using Self-sown
            </p>
            <p className="mt-4 text-center">
              <Link
                href="/vendor-guide"
                className="text-primary-green font-bold underline"
              >
                Vendor Guide
              </Link>
            </p>
          </div>

          {faqSections.map((section) => (
            <div key={section.title} className="mb-12">
              <h2 className="mb-6 text-2xl font-bold text-black">
                {section.title}
              </h2>
              <div className="space-y-4">
                {/* Map through items and create accordion */}
                {section.items.map((item) => {
                  const currentIndex = globalItemIndex++;
                  const isOpen = openIndex === currentIndex;
                  return (
                    <div
                      key={item.title}
                      className="shadow-neo rounded-lg border-2 border-black bg-white"
                    >
                      <button
                        onClick={() => handleToggle(currentIndex)}
                        className="flex w-full items-center justify-between p-4 font-bold text-black"
                      >
                        <span>{item.title}</span>
                        <span className="text-2xl">{isOpen ? "-" : "+"}</span>
                      </button>
                      {/* Content area that slides open/closed */}
                      <div
                        className={joinClassNames(
                          "overflow-hidden transition-[max-height] duration-300 ease-in-out",
                          isOpen ? "max-h-screen" : "max-h-0"
                        )}
                      >
                        <div className="border-t-2 border-black p-4 text-zinc-700">
                          {item.content}
                          {"applePayMark" in item && item.applePayMark ? (
                            <>
                              {/* The approved Apple Pay acceptance mark from the
                                  Tap to Pay on iPhone Marketing Toolkit; only its
                                  rendered size is ours. */}
                              {}
                              <img
                                src="/tap-to-pay/logo/Apple_Pay_Mark_RGB_041619.svg"
                                alt="Apple Pay"
                                width={44}
                                className="mt-3 h-auto"
                              />
                              {/* Apple's rules require the service notice wherever
                                  Apple Pay is named; imported from the sanctioned
                                  marketing-copy module, never retyped. */}
                              <p className="mt-3 text-xs leading-relaxed text-zinc-500">
                                {APPLE_PAY_SERVICE_DISCLAIMER}
                              </p>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
      <InfoPageFooter />
    </>
  );
}
