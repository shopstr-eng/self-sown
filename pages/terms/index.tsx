import { useRouter } from "next/router";
import { WHITEBUTTONCLASSNAMES } from "@/utils/STATIC-VARIABLES";
import { ArrowLeftIcon } from "@heroicons/react/24/outline";
import InfoPageFooter from "@/components/info-page-footer";

export default function Tos() {
  const router = useRouter();
  const tosContent = [
    {
      title: "1. Platform Nature",
      content: `Self-sown is operated by Self-sown LLC, a wholly owned subsidiary of Shopstr Markets Inc. It is a peer-to-peer commerce platform for local food and artisan goods. Its primary purpose is to help independent producers publish lawful goods and help buyers discover and purchase them directly. It is not an adult-content, pornography, or sexual-services platform. Self-sown is built on the Nostr and Bitcoin protocols. We do not hold custody of your funds or products, and we are not a party to transactions between buyers and sellers. To operate the marketplace, we run hosted infrastructure (a caching backend, card-payment processing, and email delivery) as described in Section 2 and in our Privacy Policy.`,
    },
    {
      title: "2. Platform Services & Data",
      content:
        "Alongside the decentralized protocols, we operate a hosted backend that caches public Nostr data for performance and stores account, payment, order, email, storefront, affiliate, and analytics records to power optional features. Card payments are handled by Stripe or Square, transactional and lifecycle emails are delivered through SendGrid, optional AI features (Sprout and website import) are powered by third-party models accessed through OpenRouter, a model routing service; prompts are sent to OpenRouter and the underlying model provider, and we collect basic server-side analytics. By using these features you consent to this processing. Our Privacy Policy explains in detail what is stored, what stays end-to-end encrypted, and your choices.",
    },
    {
      title: "3. Relay Selection",
      content: `Nostr relays are independent services. Users can configure relay connections, which affects what products and other events they see and where they publish. The content rules in these Terms apply to users' use of Self-sown even though we do not control every relay, client, or copy of an event. Content hosted or distributed by others may not follow these rules. Users remain responsible for their relay choices and compliance with local law.`,
    },
    {
      title: "4. User Responsibilities",
      content: `Users must maintain the security of their private keys and wallets, understand that transactions may be irreversible, verify seller details before purchasing, and comply with laws that apply to their commerce, imports, and taxes. Users may only offer goods and services they are legally permitted to sell, and must provide accurate listings. Users must not use Self-sown to conduct, promote, or facilitate unlawful activity.`,
    },
    {
      title: "5. Prohibited Content and Conduct",
      content: `You must not use Self-sown or any feature connected to it to create, upload, publish, share, transmit, advertise, list, or facilitate:

• unlawful activity, transactions, goods, or services, including stolen or counterfeit goods and illegal drugs or other prohibited substances;
• nudity, pornography, sexually explicit material, sexual solicitation or services, sexual exploitation, or non-consensual intimate imagery;
• sexual or sexually suggestive material, sexualized imagery, or products marketed for sexual use;
• any sexual content involving minors;
• violent material, including depictions, promotion, or glorification of violence, injury, gore, cruelty, or abuse, whether real-world, fictional, or animated;
• offensive language, including minor profanity, moderate or strong swearing, sexual expletives, slurs, hateful or discriminatory language, or content promoting hatred against people based on protected characteristics;
• references to, depictions of, promotion of, or transactions involving illegal or recreational drugs, controlled substances, drug paraphernalia, or misuse of medications;
• age-restricted products or activities, including alcohol, tobacco, nicotine products, vapes, recreational cannabis, firearms, ammunition, explosives, gambling, betting, lottery entries, or other products or activities subject to a legal minimum purchase or participation age, even where otherwise lawful;
• content encouraging suicide, self-harm, dangerous challenges, terrorism, or violent extremism;
• threats, incitement to real-world violence, harassment, exploitation, impersonation, privacy violations, malware, spam, or content that infringes another person's rights; or
• other content or conduct that violates applicable law.

These restrictions apply to profiles, storefronts, listings, product catalogs, photos, videos, audio, blog or community posts, messages, linked or embedded material, and other material shared through Self-sown. They cover seller-created catalog content as well as other user contributions. Restrictions on sexual material concern content and conduct, not a person's sexual orientation, gender identity, or other protected characteristics. Self-sown is for peer-to-peer commerce, not adult-content distribution or the promotion of age-restricted products. Violations may result in restricted or suspended access to Self-sown-operated services. Supported public content and uploads undergo automated safety checks, which can make mistakes; content that cannot be assessed is withheld on Self-sown. These checks do not assess encrypted private communications. We can act only within systems and services under our control; independent Nostr relays and third-party media hosts may retain, change, or redistribute copies after a check.`,
    },
    {
      title: "6. Transaction Risks",
      content:
        "Users acknowledge that peer-to-peer transactions carry inherent risks including but not limited to: potential for scams, misrepresented items, shipping complications, and payment processing issues. Self-sown cannot intervene in disputes between buyers and sellers.",
    },
    {
      title: "7. Listing Guidelines",
      content: `Listings must be for lawful peer-to-peer commerce and contain accurate descriptions, clear images, pricing, and shipping details. Listings and images must follow the prohibited-content rules in Section 5. Vendors should respond promptly to inquiries and communicate professionally.`,
    },
    {
      title: "8. Technical Requirements",
      content:
        "Payment requirements depend on the method: Bitcoin Lightning payments need a compatible Lightning wallet, Cashu payments need a Cashu wallet, and card or manual-fiat payments need only a browser — guest checkout works with just an email address. A Nostr key pair is needed for account features, authentication, and encrypted communication; signing in with Apple or Google creates one for you and stores it encrypted. Users must ensure adequate network fees for Bitcoin transactions and maintain reliable internet connectivity.",
    },
    {
      title: "9. Disclaimers",
      content: `Self-sown is not a custodial service, cannot guarantee product quality or seller reliability, and cannot reverse blockchain transactions. We may restrict access to services we operate for violations of these Terms, but we cannot guarantee removal of an original event or copies from independent Nostr relays or third-party media hosts. We are not responsible for user errors or losses resulting from key mismanagement.`,
    },
    {
      title: "10. Dispute Resolution",
      content:
        "Any disputes must be resolved directly between buyers and sellers. We encourage users to communicate clearly and honestly. The platform's review system helps create accountability in the marketplace, but Self-sown cannot enforce resolutions or provide refunds.",
    },
    {
      title: "11. Herd & Wrangler Memberships",
      content:
        'Selling on Self-sown is free with unlimited listings and no mandatory transaction fees. The free plan includes custom stall design, custom product pages, a community page, and shipping labels bought through your own Shippo account, managed by hand, with your stall served under a /stall/ address. The optional Herd plan includes features beyond the free plan (affiliate management, discount codes, self-serve custom domains, automated email flows with engagement analytics that you can send from your own authenticated email domain, additional stall options such as removing the "Powered by Self-sown" line, and AI agent/MCP access including Sprout, a built-in AI stall helper) for $21/month or $168/year. The Wrangler plan is a one-time $2,100 purchase that grants lifetime access to every Herd feature and never expires. New sellers receive a 30-day free trial of Herd with no payment required up front; we will remind you to pay for your selected plan before the trial ends. Paid Herd plans renew automatically until cancelled, and you can downgrade to the free plan at any time. On the free plan your custom domain redirects to your /stall/ address, your discount and affiliate codes stop applying at checkout, and paid stall options are switched off. Your saved settings are kept. Payments are processed by Stripe or by Bitcoin/manual invoice and are non-refundable except where required by law. Engagement analytics from your email flows are private to your seller account: every request is scoped to your own account so no other seller can see them, and we do not access or use an individual seller\'s raw email analytics for our own purposes, even though we operate our own storefront on the marketplace as an ordinary seller.',
    },
    {
      title:
        "12. Regulation & Compliance Answers — Legal Information, Not Legal Advice",
      content:
        "Self-sown's food-regulation answers feature provides legal information, not legal advice. Answers are drawn from cited statutes, regulations, and agency guidance, each linked to its original source, and when a question isn't covered by a verified source the feature says so instead of guessing. Laws change, and how they apply depends on your specific products, channels, and circumstances. Using this feature does not create an attorney-client relationship, and Self-sown is not a law firm. You are solely responsible for complying with the laws that apply to what you sell — confirm requirements with the listed agency or a qualified attorney before you sell. Self-sown is not liable for fines, penalties, or other consequences arising from reliance on regulation answers.",
    },
    {
      title: "13. Modifications",
      content:
        "These terms may be updated periodically. Users are responsible for reviewing changes. Continued use of Self-sown constitutes acceptance of current terms.",
    },
    {
      title: "14. Text Messages",
      content:
        "The Self-sown order alerts program is operated by Self-sown LLC. If you opt in, you agree to get texts about new orders (sellers) or about your order (buyers) at the number you give. Consent is not a condition of purchase. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, or HELP for help, or email support@self-sown.com. Carriers are not liable for delayed or undelivered messages. See our Privacy Policy for how your number is handled.",
    },
    {
      title: "15. Contact",
      content:
        "Questions about these terms can be addressed through our Nostr channels or GitHub repository.",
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
              Terms of Service
            </h1>
            <p className="mt-4 text-center text-lg text-zinc-600">
              User agreement and usage guidelines for Self-sown
            </p>
            <p className="mt-2 text-center text-sm text-zinc-500">
              Last updated: 2027-01-02
            </p>
            <p className="mx-auto mt-3 max-w-2xl text-center text-sm text-zinc-600">
              This draft is for general information and is not legal advice.
              Have a qualified attorney review it before relying on it.
            </p>
          </div>

          {/* Map through content and create styled cards */}
          <div className="space-y-6">
            {tosContent.map((section) => (
              <div
                key={section.title}
                // Applying the new neo-brutalist card style
                className="shadow-neo rounded-lg border-2 border-black bg-white p-6"
              >
                <h3 className="mb-2 text-lg font-bold text-black">
                  {section.title}
                </h3>
                <p className="leading-relaxed whitespace-pre-line text-zinc-700">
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
