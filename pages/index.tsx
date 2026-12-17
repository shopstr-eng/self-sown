import { useState, useContext, useEffect } from "react";
import type React from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import { HOMEPAGE_FAQ } from "@/utils/homepage-faq";
import { Image } from "@heroui/react";
import { Carousel } from "react-responsive-carousel";
import "react-responsive-carousel/lib/styles/carousel.min.css";
import {
  Bars3Icon,
  XMarkIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "@heroicons/react/24/outline";
import {
  GREENBUTTONCLASSNAMES,
  PRIMARYBUTTONCLASSNAMES,
  WHITEBUTTONCLASSNAMES,
  PREVNEXTBUTTONSTYLES,
} from "@/utils/STATIC-VARIABLES";
import HomesteadBanner from "@/components/HomesteadBanner";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import SignInModal from "@/components/sign-in/SignInModal";
import {
  FREE_FEATURES,
  PRO_FEATURES,
  WRANGLER_EXTRA_FEATURES,
} from "@/components/pro/plan-features";
import { WRANGLER_LIFETIME_PRICE_USD } from "@/utils/pro/constants";
import { SITE_HOST } from "@/utils/site-url";
import { joinClassNames } from "@/utils/class-names";

const CONSULTATION_MAILTO = `mailto:hello@self-sown.com?subject=${encodeURIComponent(
  "Free website design consultation"
)}`;

function FAQItem({ question, answer }: { question: string; answer: string }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="border-b-2 border-black last:border-b-0">
      <button
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        className="flex w-full items-center justify-between py-4 text-left font-bold transition-colors hover:text-zinc-600"
      >
        <span>{question}</span>
        <ChevronDownIcon
          className={joinClassNames(
            "h-5 w-5 transition-transform",
            isOpen ? "rotate-180" : ""
          )}
          aria-hidden="true"
        />
      </button>
      <div
        className={joinClassNames("pb-4 text-zinc-600", isOpen ? "" : "hidden")}
        aria-hidden={!isOpen}
      >
        <p>{answer}</p>
      </div>
    </div>
  );
}

function YouTubeCarousel() {
  const [videos, setVideos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch("/api/youtube-videos")
      .then((res) => res.json())
      .then((data) => {
        if (data.videos) {
          setVideos(data.videos);
        } else {
          setError(true);
        }
        setLoading(false);
      })
      .catch(() => {
        setError(true);
        setLoading(false);
      });
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-black border-t-transparent"></div>
      </div>
    );
  }

  if (error || videos.length === 0) {
    return (
      <div className="rounded-lg border-2 border-black bg-white p-8 text-center">
        <p className="text-zinc-600">
          Unable to load videos at this time. Please check our YouTube channel
          directly.
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full max-w-full min-w-0 overflow-hidden">
      <div className="animate-scroll flex gap-6 will-change-transform">
        {[...videos, ...videos].map((video, index) => (
          <a
            key={`${video.id}-${index}`}
            href={`https://www.youtube.com/watch?v=${video.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="group shadow-neo block w-64 shrink-0 overflow-hidden rounded-lg border-2 border-black bg-white transition-[transform,box-shadow] hover:-translate-y-1 active:translate-y-0 active:shadow-none sm:w-80"
          >
            <div className="relative aspect-video overflow-hidden">
              <Image
                src={video.thumbnail}
                alt={video.title}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/20">
                <div className="rounded-full bg-red-600 p-3 opacity-0 transition-opacity group-hover:opacity-100">
                  <svg
                    className="h-6 w-6 text-white"
                    fill="currentColor"
                    viewBox="0 0 20 20"
                  >
                    <path d="M6.3 2.841A1.5 1.5 0 004 4.11V15.89a1.5 1.5 0 002.3 1.269l9.344-5.89a1.5 1.5 0 000-2.538L6.3 2.84z" />
                  </svg>
                </div>
              </div>
            </div>
            <div className="p-4">
              {/* Card label, not a document heading: these render ahead of the
                  hero H1 in DOM order, so a real h3 would skip a level. */}
              <p className="mb-2 line-clamp-2 font-bold text-black">
                {video.title}
              </p>
              <p className="line-clamp-2 text-sm text-zinc-600">
                {video.description}
              </p>
            </div>
          </a>
        ))}
      </div>
    </div>
  );
}

type ShowcaseStall = {
  name: string;
  url: string;
  href: string;
  alt: string;
  image?: string;
  placeholder?: boolean;
};

const SHOWCASE_STALLS: ShowcaseStall[] = [
  {
    name: "Free Milk",
    url: `${SITE_HOST}/stall/freemilk`,
    href: "/stall/freemilk",
    image: "/stall-freemilk.png",
    alt: "Free Milk stall on Self-sown showing real products: raw goat milk, cheddar cheese, and raw Nubian goat milk with prices",
  },
  {
    name: "Naughty Goat Co.",
    url: "naughtygoat.co",
    href: "https://naughtygoat.co",
    image: "/stall-naughtygoatco.png",
    alt: "Naughty Goat Co. storefront showing their featured Honey Cajeta goat milk caramel",
  },
  {
    name: "Your Farm",
    url: `${SITE_HOST}/stall/your-farm`,
    href: "/onboarding/new-account?flow=seller",
    placeholder: true,
    alt: "Open your own customizable stall on Self-sown in minutes",
  },
];

function YourStallSlide() {
  return (
    <div className="bg-grid-pattern relative flex aspect-video w-full flex-col items-center justify-center gap-3 bg-white px-6 text-center md:gap-4">
      <span className="shadow-neo bg-primary-yellow inline-block rounded-full border-2 border-black px-3 py-1 text-xs font-bold">
        Your turn
      </span>
      {/* Slide content, not a document heading: the showcase carousel renders
          before the hero H1, so this must not be an h3 (heading-level skip). */}
      <p className="text-xl font-black md:text-4xl">Your farm. Your stall.</p>
      <p className="max-w-md text-xs text-zinc-600 md:text-base">
        Picture your own shop right here, with your products, your prices, and
        your branding. Open one in minutes.
      </p>
      <span className="shadow-neo bg-primary-yellow inline-block rounded-lg border-2 border-black px-5 py-2 text-sm font-bold md:text-base">
        Start selling free →
      </span>
    </div>
  );
}

function StallShowcaseCarousel() {
  const signerContext = useContext(SignerContext);
  const [activeIndex, setActiveIndex] = useState(0);
  const hasMultiple = SHOWCASE_STALLS.length > 1;
  const activeStall = SHOWCASE_STALLS[activeIndex] ?? SHOWCASE_STALLS[0];

  // Auto-advance slowly so the "Your turn" slide gets seen; disabled when the
  // user prefers reduced motion. Hovering pauses (carousel stopOnHover).
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPrefersReducedMotion(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  return (
    <div className="shadow-neo mx-auto max-w-4xl overflow-hidden rounded-xl border-3 border-black bg-white">
      {/* Browser chrome */}
      <div className="flex items-center gap-2 border-b-2 border-black bg-zinc-100 px-4 py-3">
        <span className="h-3 w-3 rounded-full border-2 border-black bg-red-400"></span>
        <span className="h-3 w-3 rounded-full border-2 border-black bg-yellow-400"></span>
        <span className="h-3 w-3 rounded-full border-2 border-black bg-green-400"></span>
        <span className="ml-3 hidden truncate rounded-md border-2 border-black bg-white px-3 py-1 text-xs font-bold text-zinc-700 sm:inline-block">
          {activeStall?.url}
        </span>
      </div>

      {/* Stall screenshots */}
      <Carousel
        showArrows={hasMultiple}
        showStatus={false}
        showIndicators={hasMultiple}
        showThumbs={false}
        autoPlay={hasMultiple && !prefersReducedMotion}
        interval={6500}
        infiniteLoop
        swipeable
        emulateTouch
        preventMovementUntilSwipeScrollTolerance
        swipeScrollTolerance={50}
        onChange={(index) => setActiveIndex(index)}
        renderArrowPrev={(onClickHandler, hasPrev, label) =>
          hasPrev && (
            <button
              className={`carousel-control left-4 ${PREVNEXTBUTTONSTYLES}`}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClickHandler();
              }}
              title={label}
            >
              <ChevronLeftIcon className="h-6 w-6 text-black" />
            </button>
          )
        }
        renderArrowNext={(onClickHandler, hasNext, label) =>
          hasNext && (
            <button
              className={`carousel-control right-4 ${PREVNEXTBUTTONSTYLES}`}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClickHandler();
              }}
              title={label}
            >
              <ChevronRightIcon className="h-6 w-6 text-black" />
            </button>
          )
        }
        renderIndicator={(onClickHandler, isSelected, index, label) => {
          const base =
            "inline-block w-3 h-3 rounded-full mx-1 cursor-pointer border-2 border-black";
          return (
            <li
              key={index}
              className={
                isSelected
                  ? `${base} bg-primary-yellow`
                  : `${base} bg-gray-300 hover:bg-gray-400`
              }
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClickHandler(e);
              }}
              title={`${label} ${index + 1}`}
              role="button"
              tabIndex={0}
            />
          );
        }}
      >
        {SHOWCASE_STALLS.map((stall) => {
          const content = stall.placeholder ? (
            <YourStallSlide />
          ) : (
            <img src={stall.image} alt={stall.alt} className="block w-full" />
          );
          // Signed-in visitors already have an account: the "Your turn" slide's
          // new-account CTA should take them to their seller settings instead.
          const href =
            signerContext.isLoggedIn &&
            stall.href.startsWith("/onboarding/new-account")
              ? "/settings"
              : stall.href;
          return stall.href.startsWith("http") ? (
            <a
              key={stall.href}
              href={stall.href}
              target="_blank"
              rel="noopener noreferrer"
              className="block cursor-pointer"
              aria-label={`Visit the ${stall.name} stall (opens in a new tab)`}
            >
              {content}
            </a>
          ) : (
            <Link
              key={stall.href}
              href={href}
              className="block cursor-pointer"
              aria-label={`Visit the ${stall.name} stall`}
            >
              {content}
            </Link>
          );
        })}
      </Carousel>
    </div>
  );
}

export default function StandaloneLanding() {
  const router = useRouter();
  const [contactType, setContactType] = useState<"email" | "nostr">("email");
  const [contact, setContact] = useState("");
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSignInOpen, setIsSignInOpen] = useState(false);

  // Landing nav: transparent over the hero scene at the very top, solid white
  // the moment scrolling starts, transparent again back at the top.
  const [isScrolled, setIsScrolled] = useState(false);
  useEffect(() => {
    // globals.css sets html { overflow: hidden } and body { overflow-y: auto },
    // making <body> the scroll container: window.scrollY stays 0 and window
    // never fires scroll. Scroll events don't bubble but they DO capture, so
    // listen at the document and read every possible scroller.
    const getScrollTop = () =>
      Math.max(
        window.scrollY,
        document.documentElement?.scrollTop ?? 0,
        document.body?.scrollTop ?? 0
      );
    const onScroll = () => setIsScrolled(getScrollTop() > 0);
    onScroll();
    document.addEventListener("scroll", onScroll, {
      capture: true,
      passive: true,
    });
    return () =>
      document.removeEventListener("scroll", onScroll, { capture: true });
  }, []);

  // Signed-in visitors stay on the landing page; CTAs below route them based
  // on intent (seller CTAs → /settings, buyer CTAs → /marketplace).
  const signerContext = useContext(SignerContext);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contact.trim() || !isValidContact) return;

    setIsSubmitting(true);
    setSubmitMessage(null);

    try {
      const response = await fetch("/api/signup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contact: contact.trim(),
          contactType,
        }),
      });

      const data = await response.json();

      if (response.ok) {
        setSubmitMessage({
          type: "success",
          text: "Thanks for signing up! We'll keep you updated on new features and products.",
        });
        setContact("");
      } else {
        setSubmitMessage({
          type: "error",
          text: data.error || "Something went wrong! Please try again.",
        });
      }
    } catch (error) {
      console.error("Error submitting form:", error);
      setSubmitMessage({
        type: "error",
        text: "Network error! Please check your connection and try again.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const isValidEmail = (email: string) => {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  };

  const isValidNostrPub = (npub: string) => {
    return npub.startsWith("npub1") && npub.length === 63;
  };

  const isValidContact =
    contactType === "email" ? isValidEmail(contact) : isValidNostrPub(contact);

  const PlusPattern = () => (
    <div className="pointer-events-none absolute inset-0 opacity-[0.03]">
      <svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern
            id="plus-pattern"
            x="0"
            y="0"
            width="40"
            height="40"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 20 0 L 20 40 M 0 20 L 40 20"
              stroke="#000000"
              strokeWidth="2"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#plus-pattern)" />
      </svg>
    </div>
  );

  return (
    <div className="w-full overflow-x-hidden bg-white font-sans text-black">
      {/* Navigation */}
      <nav className="fixed inset-x-0 top-0 z-50 mx-auto flex max-w-7xl items-center justify-between gap-3 p-4 md:p-6">
        {/* Full-bleed bar background: transparent at the very top so the hero
            scene shows through; solid white once scrolling starts or while
            the mobile menu is open. */}
        <div
          aria-hidden="true"
          className={joinClassNames(
            "absolute inset-y-0 left-1/2 -z-10 w-screen -translate-x-1/2 border-b-2 transition-colors",
            isScrolled || isMobileMenuOpen
              ? "border-black bg-white"
              : "border-transparent"
          )}
        />
        <div className="flex min-w-0 items-center gap-x-6">
          <div className="flex min-w-0 items-center space-x-2">
            <Image
              src="/self-sown-black.png"
              alt="Self-sown logo - local food and artisan marketplace"
              width={32}
              height={32}
              className="h-8 w-8 shrink-0"
              loading="eager"
            />
            <span className="truncate text-lg font-bold sm:text-xl">
              Self-sown
            </span>
          </div>

          <div className="hidden lg:flex lg:items-center lg:space-x-4">
            <a
              href="#how-it-works"
              className="font-bold text-black hover:underline"
            >
              How it works
            </a>
            <a href="#compare" className="font-bold text-black hover:underline">
              Compare
            </a>
            <a href="#pricing" className="font-bold text-black hover:underline">
              Pricing
            </a>
            <Link
              href="/marketplace"
              className="font-bold text-black hover:underline"
            >
              Shop
            </Link>
            <Link href="/sell" className="font-bold text-black hover:underline">
              Sell
            </Link>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <button
            className={`${WHITEBUTTONCLASSNAMES} whitespace-nowrap`}
            onClick={() => {
              if (signerContext.isLoggedIn) {
                router.push("/settings");
              } else {
                setIsSignInOpen(true);
              }
            }}
          >
            Start Selling
          </button>
          <Link href="/marketplace" className="hidden w-auto lg:block">
            <button className={PRIMARYBUTTONCLASSNAMES}>
              Discover Products
            </button>
          </Link>

          <div className="relative lg:hidden">
            <button
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="z-50 rounded-md border-2 border-black bg-white p-2"
              aria-label="Open menu"
            >
              {isMobileMenuOpen ? (
                <XMarkIcon className="h-6 w-6 text-black" />
              ) : (
                <Bars3Icon className="h-6 w-6 text-black" />
              )}
            </button>
            {isMobileMenuOpen && (
              <div className="fixed inset-0 top-16 z-40 flex flex-col items-center space-y-6 bg-white pt-10 md:top-20">
                <a
                  href="#how-it-works"
                  className="text-lg font-bold text-black hover:underline"
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  How it works
                </a>
                <a
                  href="#compare"
                  className="text-lg font-bold text-black hover:underline"
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  Compare
                </a>
                <a
                  href="#pricing"
                  className="text-lg font-bold text-black hover:underline"
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  Pricing
                </a>
                <Link
                  href="/marketplace"
                  className="text-lg font-bold text-black hover:underline"
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  Shop
                </Link>
                <Link
                  href="/sell"
                  className="text-lg font-bold text-black hover:underline"
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  Sell
                </Link>
                <Link href="/marketplace" className="block">
                  <button
                    className={PRIMARYBUTTONCLASSNAMES}
                    onClick={() => setIsMobileMenuOpen(false)}
                  >
                    Discover Products
                  </button>
                </Link>
              </div>
            )}
          </div>
        </div>
      </nav>

      {/* Hero Section - Optimized with single CTA and outcome-first headline */}
      <section className="relative z-10 overflow-hidden border-b-2 border-black bg-[#f7f4ee] px-4 pt-28 pb-16 sm:px-6 md:pt-32 lg:px-8">
        {/* Hero scene from the product's world: hands lifting a plant from
            the soil. The warm-paper wash keeps the headline readable. */}
        <img
          src="/landing/hero-harvest.jpg"
          alt="Hands lifting a young plant with roots and soil from a garden bed in morning light"
          fetchPriority="high"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="pointer-events-none absolute inset-0 bg-[#f7f4ee]/70" />

        <div className="relative z-10 mx-auto max-w-4xl text-center">
          <span className="shadow-neo mb-6 inline-block rounded-full border-2 border-black bg-white px-4 py-1.5 text-xs font-bold">
            For food producers &amp; local artisans
          </span>

          <h1 className="mb-4 text-3xl leading-tight font-black break-words sm:text-4xl md:text-6xl">
            Sell your products online without paying{" "}
            <span className="relative mt-2 inline-block">
              <span className="bg-primary-green relative z-10 inline-block rounded-lg border-[3px] border-black px-3 py-1.5 text-white sm:px-4 sm:py-2">
                $200 a month.
              </span>
              <span className="bg-primary-yellow absolute right-[-5px] bottom-[-5px] z-0 h-full w-full rounded-lg border-[3px] border-black"></span>
            </span>
          </h1>

          <p className="mx-auto mb-5 max-w-2xl text-lg font-bold text-zinc-800 md:text-xl">
            No platform fees. No one can shut you down. Your customers stay
            yours.
          </p>

          <div className="mx-auto mt-8 flex w-full max-w-md flex-col items-center justify-center gap-3 sm:max-w-none sm:flex-row">
            <Link
              href="/onboarding/new-account?flow=seller"
              className="w-full sm:w-auto"
            >
              <button
                className={`${PRIMARYBUTTONCLASSNAMES} w-full px-8 py-4 text-lg sm:w-auto`}
              >
                List Your Own
              </button>
            </Link>
            <Link href="/marketplace" className="w-full sm:w-auto">
              <button
                className={`${WHITEBUTTONCLASSNAMES} w-full px-8 py-4 text-lg sm:w-auto`}
              >
                Discover Products
              </button>
            </Link>
          </div>

          <p className="mt-4 text-sm text-zinc-500">
            Discover products or list your own. Free to start, no mandatory
            fees, ever.
          </p>

          <p className="mt-3 text-sm font-bold text-zinc-700">
            Thinking about selling?{" "}
            <a
              href={CONSULTATION_MAILTO}
              className="underline decoration-2 underline-offset-2 hover:text-black"
            >
              Email us for a free website design consultation
            </a>
            .
          </p>
        </div>
      </section>

      {/* Audience segmentation - sell vs buy funnels */}
      <section className="border-b-2 border-black bg-zinc-50 py-16">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-6 md:grid-cols-2">
            {/* Sell funnel */}
            <div className="shadow-neo flex flex-col rounded-lg border-2 border-black bg-white p-6 sm:p-8">
              <h2 className="mb-3 text-xl font-black sm:text-2xl">
                I want to sell food or maker products
              </h2>
              <p className="mb-6 text-zinc-600">
                Open a stall in minutes, set your prices, and get paid directly
                with no platform fees.
              </p>
              <div className="mt-auto">
                <Link
                  href={
                    signerContext.isLoggedIn
                      ? "/settings"
                      : "/onboarding/new-account?flow=seller"
                  }
                >
                  <button className={`${PRIMARYBUTTONCLASSNAMES} w-full`}>
                    Start Selling
                  </button>
                </Link>
                <a
                  href={CONSULTATION_MAILTO}
                  className="mt-3 block text-center text-sm font-bold text-zinc-600 underline decoration-2 underline-offset-2 hover:text-black"
                >
                  Not ready? Get a free website design consultation →
                </a>
              </div>
            </div>

            {/* Buy funnel */}
            <div className="shadow-neo flex flex-col rounded-lg border-2 border-black bg-white p-6 sm:p-8">
              <h2 className="mb-3 text-xl font-black sm:text-2xl">
                I want to buy from local producers
              </h2>
              <p className="mb-6 text-zinc-600">
                Browse transparent, sustainably sourced food and maker products
                from people near you.
              </p>
              <Link href="/marketplace" className="mt-auto">
                <button className={`${WHITEBUTTONCLASSNAMES} w-full`}>
                  Browse Marketplace
                </button>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Intro paragraph */}
      <section className="border-b-2 border-black bg-white py-12">
        <div className="mx-auto max-w-3xl px-4 text-center">
          <p className="text-lg text-zinc-600 md:text-xl">
            Self-sown is built for farmers, food makers, and artisan producers
            who are tired of handing over 2.9% + 30 cents per sale plus $39 to
            $2,300 a month just to run their own store. List your products in
            minutes. Get paid directly. Keep everything you earn.
          </p>
        </div>
      </section>

      {/* Product Showcase - real storefront screenshot */}
      <section className="bg-grid-pattern relative z-10 overflow-hidden border-b-2 border-black py-16">
        <PlusPattern />

        <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <div className="mb-10 text-center">
            <span className="shadow-neo mb-4 inline-block rounded-full border-2 border-black bg-white px-4 py-1.5 text-xs font-bold">
              See it in action
            </span>
            <h2 className="mb-4 text-3xl font-black md:text-4xl">
              Real stalls. Real food.
            </h2>
            <p className="mx-auto max-w-2xl text-lg text-zinc-600">
              Every seller gets a customizable stall with their own products,
              prices, and branding. Here are real, live shops on Self-sown.
            </p>
          </div>

          {/* Browser-frame mockup with stall carousel */}
          <StallShowcaseCarousel />

          <div className="mt-8 text-center">
            <Link href="/marketplace">
              <button className={PRIMARYBUTTONCLASSNAMES}>
                Discover Products
              </button>
            </Link>
          </div>
        </div>
      </section>

      {/* Social Proof / Trust Bar */}
      <section className="border-b-2 border-black bg-zinc-100 py-6">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-8 px-4 text-center">
          <div>
            <span className="block text-2xl font-black">0%</span>
            <span className="text-sm text-zinc-600">Mandatory Fees</span>
          </div>
          <div>
            <span className="block text-2xl font-black">100%</span>
            <span className="text-sm text-zinc-600">Direct to Maker</span>
          </div>
          <div>
            <span className="block text-2xl font-black">Minutes</span>
            <span className="text-sm text-zinc-600">To Open a Stall</span>
          </div>
          <div>
            <span className="block text-2xl font-black">Open</span>
            <span className="text-sm text-zinc-600">Network You Own</span>
          </div>
        </div>
      </section>

      {/* Problem -> Transformation Section */}
      <section className="relative z-10 border-b-2 border-black bg-white py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-12 lg:grid-cols-2">
            <div className="rounded-lg border-2 border-red-200 bg-red-50 p-8">
              <h3 className="mb-4 text-xl font-black text-red-700">
                Selling online today
              </h3>
              <ul className="space-y-3 text-zinc-700">
                <li className="flex items-start gap-2">
                  <span className="text-red-500">&#10007;</span>
                  Barn2Door and Shopify charge between $39 to $2,300 a month,
                  plus a fee on every sale
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-red-500">&#10007;</span>
                  They own your customer list, and they can shut your store down
                  overnight
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-red-500">&#10007;</span>
                  Accounts get frozen or banned with no explanation and no way
                  to appeal
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-red-500">&#10007;</span>
                  You&apos;re building on someone else&apos;s land, and they can
                  take it back anytime
                </li>
              </ul>
            </div>

            <div className="rounded-lg border-2 border-green-200 bg-green-50 p-8">
              <h3 className="mb-4 text-xl font-black text-green-700">
                With Self-sown
              </h3>
              <ul className="space-y-3 text-zinc-700">
                <li className="flex items-start gap-2">
                  <span className="text-green-500">&#10003;</span>
                  No mandatory fees, so you keep 100% of every sale
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-green-500">&#10003;</span>
                  Your customer list is yours to keep, and we can never take it
                  away
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-green-500">&#10003;</span>
                  No one can freeze or shut down your store
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-green-500">&#10003;</span>
                  Even if Self-sown disappeared tomorrow, your store would stay
                  online
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works - Simplified */}
      <section
        id="how-it-works"
        className="bg-grid-pattern relative z-10 scroll-mt-24 overflow-hidden border-b-2 border-black py-16"
      >
        <PlusPattern />

        {/* Decorative background marks (CSS, not <img>) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[12%] left-[8%] h-24 w-24 bg-[url(/self-sown-mark.png)] bg-contain bg-no-repeat opacity-[0.06]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-[10%] bottom-[15%] h-21 w-21 bg-[url(/self-sown-mark.png)] bg-contain bg-no-repeat opacity-[0.05]"
        />

        <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mb-12 text-center">
            <h2 className="mb-4 text-3xl font-black md:text-4xl">
              How It Works
            </h2>
            <p className="text-lg text-zinc-600">
              Simple for sellers. Simple for shoppers.
            </p>
          </div>

          <div className="grid gap-10 lg:grid-cols-2">
            {/* For sellers */}
            <div>
              <div className="mb-6 flex items-center gap-3">
                <span className="bg-primary-yellow rounded-md border-2 border-black px-3 py-1 text-sm font-black">
                  For Producers (Sell)
                </span>
              </div>
              <div className="space-y-4">
                <div className="shadow-neo flex items-start gap-4 rounded-lg border-2 border-black bg-white p-5">
                  <div className="bg-primary-green flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white">
                    1
                  </div>
                  <div>
                    <h3 className="mb-1 text-lg font-bold">Open your stall</h3>
                    <p className="text-zinc-600">Sign up in minutes.</p>
                  </div>
                </div>
                <div className="shadow-neo flex items-start gap-4 rounded-lg border-2 border-black bg-white p-5">
                  <div className="bg-primary-green flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white">
                    2
                  </div>
                  <div>
                    <h3 className="mb-1 text-lg font-bold">
                      List your products
                    </h3>
                    <p className="text-zinc-600">
                      Add food and goods, set your own prices, pickup, and
                      delivery.
                    </p>
                  </div>
                </div>
                <div className="shadow-neo flex items-start gap-4 rounded-lg border-2 border-black bg-white p-5">
                  <div className="bg-primary-green flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white">
                    3
                  </div>
                  <div>
                    <h3 className="mb-1 text-lg font-bold">
                      Get paid directly
                    </h3>
                    <p className="text-zinc-600">
                      Accept cards, Venmo, Cash App, Zelle, cash, or Bitcoin if
                      your buyers prefer it. You choose what you accept and keep
                      everything you earn.
                    </p>
                  </div>
                </div>
              </div>
              <div className="mt-6">
                <Link href="/onboarding/new-account?flow=seller">
                  <button className={`${PRIMARYBUTTONCLASSNAMES} w-full`}>
                    List Your Own
                  </button>
                </Link>
              </div>
            </div>

            {/* For buyers */}
            <div>
              <div className="mb-6 flex items-center gap-3">
                <span className="rounded-md border-2 border-black bg-white px-3 py-1 text-sm font-black">
                  For Shoppers (Buy)
                </span>
              </div>
              <div className="space-y-4">
                <div className="shadow-neo flex items-start gap-4 rounded-lg border-2 border-black bg-white p-5">
                  <div className="bg-primary-green flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white">
                    1
                  </div>
                  <div>
                    <h3 className="mb-1 text-lg font-bold">
                      Discover local producers
                    </h3>
                    <p className="text-zinc-600">
                      Browse transparent, sustainable products from people near
                      you.
                    </p>
                  </div>
                </div>
                <div className="shadow-neo flex items-start gap-4 rounded-lg border-2 border-black bg-white p-5">
                  <div className="bg-primary-green flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white">
                    2
                  </div>
                  <div>
                    <h3 className="mb-1 text-lg font-bold">
                      Choose what you want
                    </h3>
                    <p className="text-zinc-600">
                      Shop as a guest or with a secure account, and your data
                      stays private.
                    </p>
                  </div>
                </div>
                <div className="shadow-neo flex items-start gap-4 rounded-lg border-2 border-black bg-white p-5">
                  <div className="bg-primary-green flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white">
                    3
                  </div>
                  <div>
                    <h3 className="mb-1 text-lg font-bold">
                      Pay &amp; pick up
                    </h3>
                    <p className="text-zinc-600">
                      Pay the maker directly and arrange pickup or delivery.
                    </p>
                  </div>
                </div>
              </div>
              <div className="mt-6">
                <Link href="/marketplace">
                  <button className={`${WHITEBUTTONCLASSNAMES} w-full`}>
                    Discover Products
                  </button>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Why Choose Us - With Real Numbers */}
      <section className="relative z-10 border-b-2 border-black bg-zinc-50 py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mb-12 text-center">
            <h2 className="mb-4 text-3xl font-black md:text-4xl">
              Why Producers and Shoppers Choose Us
            </h2>
            <p className="mx-auto max-w-2xl text-zinc-600">
              Direct-to-consumer food sales reached{" "}
              <a
                href="https://www.ers.usda.gov/data-products/charts-of-note/chart-detail?chartId=108821"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-blue-700 underline"
              >
                $17.5 billion in 2022
              </a>
              , up 25% since 2017 according to the USDA Census of Agriculture.
              That reflects surging demand for fresh, traceable food bought
              direct from local producers and artisans.
            </p>
          </div>

          <div className="grid gap-8 md:grid-cols-3">
            <div className="shadow-neo rounded-lg border-2 border-black bg-white p-8 text-center">
              <span className="mb-4 block text-4xl">0%</span>
              <h3 className="mb-2 text-xl font-bold">No Mandatory Fees</h3>
              <p className="text-zinc-600">
                Barn2Door charges $119 to $299 a month plus 2.9% + 30 cents per
                transaction. At $200 a month, that is $2,400 a year in
                subscription fees before you sell a single item. On Self-sown
                that is $0. You can choose to donate to support the platform,
                but it is always your call.
              </p>
              <p className="mt-3 text-sm text-zinc-500">
                That 0% is Self-sown&apos;s own fee. Bitcoin payments have no
                fees at all. If you choose to accept cards through Stripe or
                Square, that processor charges its own standard processing fee,
                and Self-sown still adds nothing on top.
              </p>
            </div>
            <div className="shadow-neo rounded-lg border-2 border-black bg-white p-8 text-center">
              <span className="mb-4 block text-4xl">You</span>
              <h3 className="mb-2 text-xl font-bold">Own Your Store</h3>
              <p className="text-zinc-600">
                Your store and your customer list belong to you. No one can
                freeze your account or take your store away. Even if Self-sown
                disappeared tomorrow, your store would stay online, because your
                data lives on Nostr, an open network that runs independently of
                us.
              </p>
            </div>
            <div className="shadow-neo rounded-lg border-2 border-black bg-white p-8 text-center">
              <span className="mb-4 block text-4xl">100%</span>
              <h3 className="mb-2 text-xl font-bold">
                Private &amp; Transparent
              </h3>
              <p className="text-zinc-600">
                Buyers see exactly who they&apos;re buying from and how it was
                made. You see exactly who your customers are, and we never touch
                that data. We don&apos;t track you and we never sell your
                information.
              </p>
            </div>
          </div>

          <blockquote className="shadow-neo mx-auto mt-10 max-w-3xl rounded-lg border-2 border-black bg-white p-6 text-center">
            <p className="mb-3 text-lg text-zinc-700 italic">
              &ldquo;The shorter the chain between raw food and fork, the
              fresher it is and the more transparent the system is.&rdquo;
            </p>
            <cite className="text-sm font-bold text-black not-italic">
              Joel Salatin,{" "}
              <span className="font-normal italic">
                Everything I Want To Do Is Illegal
              </span>
            </cite>
          </blockquote>
        </div>
      </section>

      {/* Comparison - Self-sown vs Shopify, Barn2Door, Square Online, Local Line & GrazeCart */}
      <section
        id="compare"
        className="relative z-10 scroll-mt-24 border-b-2 border-black bg-white py-16"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mb-12 text-center">
            <h2 className="mb-4 text-3xl font-black md:text-4xl">
              How We Compare
            </h2>
            <p className="mx-auto max-w-2xl text-zinc-600">
              Farm and e-commerce platforms charge $39 to $299+ a month, setup
              fees, or extra transaction fees on top of card processing — and
              keep control of your store. Self-sown is free to start with no
              mandatory fees. Here&apos;s how we compare.
            </p>
          </div>

          <p className="mb-2 text-right text-xs text-zinc-500 sm:hidden">
            Swipe to compare all platforms &rarr;
          </p>
          <div className="shadow-neo overflow-x-auto rounded-lg border-2 border-black bg-white">
            <table className="w-full min-w-[780px] text-left">
              <thead>
                <tr className="border-b-2 border-black">
                  <th className="p-2 text-xs font-black sm:p-4 sm:text-sm"></th>
                  <th className="bg-primary-yellow border-x-2 border-black p-2 text-center text-xs font-black sm:p-3 sm:text-sm">
                    Self-sown
                  </th>
                  {[
                    { name: "Shopify", href: "/vs/shopify" },
                    { name: "Barn2Door", href: "/vs/barn2door" },
                    { name: "Square Online", href: "/vs/square-online" },
                    { name: "Local Line", href: "/vs/local-line" },
                    { name: "GrazeCart", href: "/vs/grazecart" },
                  ].map((comp) => (
                    <th
                      key={comp.name}
                      className="p-2 text-center text-xs font-bold text-zinc-700 sm:p-3 sm:text-sm"
                    >
                      <Link
                        href={comp.href}
                        className="underline-offset-2 hover:text-black hover:underline"
                      >
                        {comp.name}
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="text-xs sm:text-sm">
                {[
                  {
                    feature: "Up-front & platform fees",
                    ss: "0%",
                    shopify: "Up to 2%¹",
                    barn: "$399+ setup¹²",
                    square: "0%¹",
                    localLine: "0%¹",
                    grazeCart: "0%¹",
                  },
                  {
                    feature: "Monthly subscription",
                    ss: "Free, or $21 Herd",
                    shopify: "From $39/mo",
                    barn: "From $119/mo²",
                    square: "Free, or $49+/mo",
                    localLine: "From $79/mo³",
                    grazeCart: "From $89/mo",
                  },
                  {
                    feature: "Built for local food & makers",
                    ss: true,
                    shopify: false,
                    barn: true,
                    square: false,
                    localLine: true,
                    grazeCart: true,
                  },
                  {
                    feature: "Mobile app & point-of-sale (POS)",
                    ss: true,
                    shopify: true,
                    barn: true,
                    square: true,
                    localLine: true,
                    grazeCart: false,
                  },
                  {
                    feature: "Sell by weight or volume",
                    ss: true,
                    shopify: "Paid app",
                    barn: true,
                    square: true,
                    localLine: true,
                    grazeCart: true,
                  },
                  {
                    feature: "Subscribe & Save orders",
                    ss: true,
                    shopify: "App",
                    barn: true,
                    square: "Paid tier",
                    localLine: true,
                    grazeCart: true,
                  },
                  {
                    feature: "Custom domain & stall",
                    ss: "Herd",
                    shopify: true,
                    barn: true,
                    square: "Paid tier",
                    localLine: true,
                    grazeCart: true,
                  },
                  {
                    feature: "Agentic management & commerce tools",
                    ss: "Herd",
                    shopify: "Sidekick & MCP",
                    barn: false,
                    square: false,
                    localLine: false,
                    grazeCart: false,
                  },
                  {
                    feature: "Open & decentralized, so you own your store",
                    ss: true,
                    shopify: false,
                    barn: false,
                    square: false,
                    localLine: false,
                    grazeCart: false,
                  },
                  {
                    feature: "Accepts Bitcoin, Lightning & cash natively",
                    ss: true,
                    shopify: false,
                    barn: false,
                    square: false,
                    localLine: false,
                    grazeCart: false,
                  },
                  {
                    feature: "Censorship-resistant, with no central shutdown",
                    ss: true,
                    shopify: false,
                    barn: false,
                    square: false,
                    localLine: false,
                    grazeCart: false,
                  },
                  {
                    feature: "Self-host your own store",
                    ss: "Wrangler",
                    shopify: false,
                    barn: false,
                    square: false,
                    localLine: false,
                    grazeCart: false,
                  },
                ].map((row, i) => {
                  const renderCell = (val: boolean | string) => {
                    if (val === true)
                      return (
                        <span className="text-base text-green-600 sm:text-xl">
                          &#10003;
                        </span>
                      );
                    if (val === false)
                      return (
                        <span className="text-base text-red-400 sm:text-xl">
                          &#10007;
                        </span>
                      );
                    return <span className="font-bold">{val}</span>;
                  };
                  return (
                    <tr
                      key={row.feature}
                      className={joinClassNames(
                        "border-b border-zinc-200 last:border-b-0",
                        i % 2 === 1 ? "bg-zinc-50" : ""
                      )}
                    >
                      <td className="p-2 align-top font-bold sm:p-3.5">
                        {row.feature}
                      </td>
                      <td className="bg-primary-yellow/20 border-x-2 border-black p-2 text-center align-top sm:p-3.5">
                        {renderCell(row.ss)}
                      </td>
                      <td className="p-2 text-center align-top text-zinc-700 sm:p-3.5">
                        {renderCell(row.shopify)}
                      </td>
                      <td className="p-2 text-center align-top text-zinc-700 sm:p-3.5">
                        {renderCell(row.barn)}
                      </td>
                      <td className="p-2 text-center align-top text-zinc-700 sm:p-3.5">
                        {renderCell(row.square)}
                      </td>
                      <td className="p-2 text-center align-top text-zinc-700 sm:p-3.5">
                        {renderCell(row.localLine)}
                      </td>
                      <td className="p-2 text-center align-top text-zinc-700 sm:p-3.5">
                        {renderCell(row.grazeCart)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="mt-4 text-center text-xs text-zinc-500">
            &sup1; Standard card-processing fees apply on all platforms; Shopify
            adds up to 2% per sale when you don&apos;t use Shopify Payments.
            &sup2; Barn2Door plans start at $119/mo billed yearly (Entrepreneur)
            plus a one-time setup fee from $399, rising to $159 and $299/mo
            (with $499 and $599 setup) on higher tiers. &sup3; Local Line plans
            start at $79/mo billed annually. Competitor details are based on
            publicly listed pricing and features and may change.{" "}
            <Link
              href="/vs"
              className="font-semibold text-zinc-700 underline underline-offset-2 hover:text-black"
            >
              See all head-to-head comparisons &rarr;
            </Link>
          </p>

          <div className="mt-8 text-center">
            <h3 className="mb-3 text-2xl font-black md:text-3xl">
              Already on Shopify or Barn2Door?
            </h3>
            <p className="mx-auto mb-6 max-w-2xl text-zinc-600">
              Bring your entire product catalog over in a few clicks. Your
              products, prices, and photos come across automatically, so
              there&apos;s no rebuilding from scratch. And you&apos;ll never pay
              a transaction fee again.
            </p>
            <Link href="/onboarding/new-account?migrate=shopify">
              <button className={PRIMARYBUTTONCLASSNAMES}>
                Migrate from Shopify
              </button>
            </Link>
          </div>
        </div>
      </section>

      {/* Pricing - Free vs Herd vs Wrangler for Sellers */}
      <section
        id="pricing"
        className="relative z-10 scroll-mt-24 border-b-2 border-black bg-white py-16"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mb-12 text-center">
            <h2 className="mb-4 text-3xl font-black md:text-4xl">
              Simple Pricing for Sellers
            </h2>
            <p className="mx-auto max-w-2xl text-zinc-600">
              Start selling for free. Upgrade to Herd when you want a fully
              custom stall and pro tools, or go Wrangler for one-time lifetime
              access. No mandatory transaction fees, ever.
            </p>
          </div>

          <div className="grid gap-8 md:grid-cols-3">
            {/* Free plan */}
            <div className="shadow-neo flex flex-col rounded-lg border-2 border-black bg-white p-8">
              <h3 className="text-2xl font-black">Free</h3>
              <p className="mt-2 mb-6">
                <span className="text-4xl font-black">$0</span>
                <span className="ml-1 text-zinc-600">forever</span>
              </p>
              <ul className="mb-8 space-y-3 text-zinc-700">
                {FREE_FEATURES.map((feature) => (
                  <li key={feature} className="flex items-start gap-2">
                    <span className="text-green-500">&#10003;</span>
                    {feature}
                  </li>
                ))}
              </ul>
              <Link
                href={
                  signerContext.isLoggedIn
                    ? "/settings"
                    : "/onboarding/new-account?flow=seller"
                }
                className="mt-auto"
              >
                <button className={`${WHITEBUTTONCLASSNAMES} w-full`}>
                  Start Selling Free
                </button>
              </Link>
            </div>

            {/* Herd plan */}
            <div className="shadow-neo bg-primary-yellow relative flex flex-col rounded-lg border-2 border-black p-8">
              <span className="bg-primary-green absolute -top-3 right-6 rounded-md border-2 border-black px-3 py-1 text-xs font-bold text-white">
                MOST POPULAR
              </span>
              <h3 className="text-2xl font-black">Herd</h3>
              <p className="mt-2 mb-1">
                <span className="text-4xl font-black">$21</span>
                <span className="ml-1 text-zinc-700">/month</span>
              </p>
              <p className="mb-2 text-sm font-bold text-zinc-700">
                or $168/year, save 33%
              </p>
              <p className="bg-primary-green mb-6 inline-block self-start rounded-md border-2 border-black px-3 py-1 text-xs font-bold text-white">
                30-day free trial, no payment required
              </p>
              <ul className="mb-8 space-y-3 text-zinc-800">
                {PRO_FEATURES.map((feature) => (
                  <li key={feature} className="flex items-start gap-2">
                    <span className="text-green-600">&#10003;</span>
                    {feature}
                  </li>
                ))}
              </ul>
              <Link
                href="/onboarding/new-account?plan=pro&flow=seller"
                className="mt-auto"
              >
                <button className={`${GREENBUTTONCLASSNAMES} w-full`}>
                  Start 30-Day Free Trial
                </button>
              </Link>
            </div>

            {/* Wrangler lifetime plan */}
            <div className="shadow-neo flex flex-col rounded-lg border-2 border-black bg-white p-8">
              <h3 className="text-2xl font-black">Wrangler</h3>
              <p className="mt-2 mb-1">
                <span className="text-4xl font-black">
                  ${WRANGLER_LIFETIME_PRICE_USD.toLocaleString()}
                </span>
                <span className="ml-1 text-zinc-600">one-time</span>
              </p>
              <p className="bg-primary-green mb-6 inline-block self-start rounded-md border-2 border-black px-3 py-1 text-xs font-bold text-white">
                Lifetime access, never expires
              </p>
              <ul className="mb-8 space-y-3 text-zinc-700">
                <li className="flex items-start gap-2">
                  <span className="text-green-600">&#10003;</span>
                  Everything in Herd
                </li>
                {WRANGLER_EXTRA_FEATURES.map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <span className="text-green-600">&#10003;</span>
                    {f}
                  </li>
                ))}
                <li className="flex items-start gap-2">
                  <span className="text-green-600">&#10003;</span>
                  Pay once, keep it for life
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-green-600">&#10003;</span>
                  Early access to new features
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-green-600">&#10003;</span>
                  Priority support line
                </li>
              </ul>
              <Link
                href="/onboarding/new-account?plan=pro&flow=seller"
                className="mt-auto"
              >
                <button className={`${WHITEBUTTONCLASSNAMES} w-full`}>
                  Get Lifetime Access
                </button>
              </Link>
            </div>
          </div>

          <p className="mt-8 text-center text-sm text-zinc-500">
            Pay by card, Bitcoin (Lightning), or manual invoice. Cancel anytime.
          </p>
        </div>
      </section>

      {/* FAQ Section - Objection Handling */}
      <section className="relative z-10 border-b-2 border-black bg-white py-16">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <div className="mb-10 text-center">
            <h2 className="mb-4 text-3xl font-black md:text-4xl">
              Common Questions
            </h2>
          </div>

          <div className="shadow-neo rounded-lg border-2 border-black bg-white p-6">
            {HOMEPAGE_FAQ.map((item) => (
              <FAQItem
                key={item.question}
                question={item.question}
                answer={item.answer}
              />
            ))}
          </div>
        </div>
      </section>

      {/* YouTube Videos Section */}
      <section
        id="videos"
        className="bg-grid-pattern relative z-10 scroll-mt-24 overflow-hidden border-b-2 border-black py-16"
      >
        <PlusPattern />

        {/* Decorative background marks (CSS, not <img>) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[18%] left-[12%] h-22 w-22 bg-[url(/self-sown-mark.png)] bg-contain bg-no-repeat opacity-[0.06]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-[8%] bottom-[20%] h-20 w-20 bg-[url(/self-sown-mark.png)] bg-contain bg-no-repeat opacity-[0.05]"
        />

        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-12 text-center">
            <h2 className="mb-4 text-3xl font-black md:text-4xl">
              Join in on the Journey
            </h2>
            <p className="text-lg text-zinc-600">
              Stories from local producers and the decentralized food movement
            </p>
          </div>

          <div className="flex w-full min-w-0 items-center justify-center">
            <YouTubeCarousel />
          </div>

          <div className="mt-8 text-center">
            <a
              href="https://www.youtube.com/@self-sown"
              target="_blank"
              rel="noopener noreferrer"
              className={`${WHITEBUTTONCLASSNAMES} inline-flex items-center gap-2`}
            >
              Visit Our Channel
            </a>
          </div>
        </div>
      </section>

      {/* Signup Form Section */}
      <section
        id="signup"
        className="relative z-10 overflow-hidden border-b-2 border-black bg-zinc-50 py-16"
      >
        <div className="relative z-10 mx-auto max-w-2xl px-4 text-center sm:px-6 lg:px-8">
          <h2 className="mb-4 text-3xl font-black md:text-4xl">
            Stay in the Loop
          </h2>
          <p className="mb-8 text-lg text-zinc-600">
            Get updates on new producers, products, and the decentralized food
            movement
          </p>

          <div className="shadow-neo rounded-lg border-2 border-black bg-white p-8 text-left">
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
              <div>
                <label className="mb-2 block text-base font-bold">
                  How would you like us to reach you?
                </label>
                <div className="flex gap-6">
                  <label className="flex cursor-pointer items-center">
                    <input
                      type="radio"
                      name="contactType"
                      value="email"
                      checked={contactType === "email"}
                      onChange={() => setContactType("email")}
                      className="mr-2 accent-black"
                    />
                    Email
                  </label>
                  <label className="flex cursor-pointer items-center">
                    <input
                      type="radio"
                      name="contactType"
                      value="nostr"
                      checked={contactType === "nostr"}
                      onChange={() => setContactType("nostr")}
                      className="mr-2 accent-black"
                    />
                    Nostr
                  </label>
                </div>
              </div>

              <div>
                <label
                  htmlFor="contact"
                  className="mb-2 block text-base font-bold"
                >
                  {contactType === "email"
                    ? "Email Address"
                    : "Nostr Public Key (npub)"}
                </label>
                <input
                  id="contact"
                  type="text"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder={
                    contactType === "email" ? "your@email.com" : "npub1..."
                  }
                  className="shadow-neo w-full rounded-lg border-2 border-black p-3 focus:outline-hidden"
                  style={{ backgroundColor: "#f0f0f0" }}
                />
              </div>

              <button
                type="submit"
                disabled={!isValidContact || isSubmitting}
                className={`${GREENBUTTONCLASSNAMES} w-full`}
              >
                {isSubmitting ? "Submitting..." : "Get Updates"}
              </button>
            </form>

            {submitMessage && (
              <div
                className={joinClassNames(
                  "mt-4 rounded-lg p-4",
                  submitMessage.type === "success"
                    ? "border border-green-200 bg-green-100 text-green-800"
                    : "border border-red-200 bg-red-100 text-red-800"
                )}
              >
                <p className="flex items-center space-x-2">
                  <span>
                    {submitMessage.type === "success" ? "&#10003;" : "&#10007;"}
                  </span>
                  <span>{submitMessage.text}</span>
                </p>
              </div>
            )}

            <div className="mt-6 text-center text-sm text-zinc-500">
              <p>Your contact info stays private and will never be shared</p>
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA Section */}
      <section className="relative z-10 bg-black py-16 text-white">
        <div className="mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
          <h2 className="mb-6 text-3xl font-black md:text-4xl">
            Your products. Your customers. Your money.
          </h2>
          <p className="mx-auto mb-8 max-w-2xl text-lg text-zinc-300">
            Join the movement building a transparent, sustainable, and
            decentralized food system. Discover products or list your own.
          </p>
          <div className="mx-auto flex w-full max-w-md flex-col items-center justify-center gap-3 sm:max-w-none sm:flex-row">
            <Link
              href="/onboarding/new-account?flow=seller"
              className="w-full sm:w-auto"
            >
              <button
                className={`${PRIMARYBUTTONCLASSNAMES} w-full px-8 py-4 text-lg sm:w-auto`}
              >
                List Your Own
              </button>
            </Link>
            <Link href="/marketplace" className="w-full sm:w-auto">
              <button
                className={`${WHITEBUTTONCLASSNAMES} w-full px-8 py-4 text-lg sm:w-auto`}
              >
                Discover Products
              </button>
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="relative z-10 bg-gray-900 py-12 text-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 grid gap-6 text-center md:grid-cols-3">
            <div>
              <h3 className="mb-2 font-bold">Private</h3>
              <p className="text-sm text-zinc-400">
                All data encrypted and secure
              </p>
            </div>
            <div>
              <h3 className="mb-2 font-bold">Open Network</h3>
              <p className="text-sm text-zinc-400">
                No central authority controls the platform
              </p>
            </div>
            <div>
              <h3 className="mb-2 font-bold">Peer to Peer</h3>
              <p className="text-sm text-zinc-400">
                Deal directly with local producers
              </p>
            </div>
          </div>

          <div className="border-t border-zinc-700 pt-8 text-center">
            <div className="mb-6 flex items-center justify-center space-x-2">
              <Image
                src="/self-sown-white.png"
                alt="Self-sown logo - decentralized local food marketplace"
                width={32}
                height={32}
                className="h-8 w-8"
              />
              <span className="text-xl font-bold">Self-sown</span>
            </div>
            <p className="mb-6 text-lg font-bold">
              Rearchitecting the food system. Freeing the food.
            </p>
            <div className="mb-6 flex flex-wrap items-center justify-center gap-6">
              <Link href="/about" className="text-sm hover:underline">
                About Us
              </Link>
              <Link href="/manifesto" className="text-sm hover:underline">
                Manifesto
              </Link>
              <Link href="/contact" className="text-sm hover:underline">
                Contact
              </Link>
              <Link href="/faq" className="text-sm hover:underline">
                FAQ
              </Link>
              <Link href="/terms" className="text-sm hover:underline">
                Terms
              </Link>
              <Link href="/privacy" className="text-sm hover:underline">
                Privacy
              </Link>
              <Link href="/delete-account" className="text-sm hover:underline">
                Delete account or data
              </Link>
              <Link href="/vendor-guide" className="text-sm hover:underline">
                Vendor Guide
              </Link>
              <Link href="/tap-to-pay" className="text-sm hover:underline">
                Tap to Pay
              </Link>
              <Link href="/developers" className="text-sm hover:underline">
                Developers
              </Link>
              <Link
                href="/onboarding/new-account?migrate=shopify"
                className="text-sm hover:underline"
              >
                Migrate from Shopify
              </Link>
              <Link href="/vs" className="text-sm hover:underline">
                Compare
              </Link>
              <Link href="/alternatives" className="text-sm hover:underline">
                Alternatives
              </Link>
              <Link href="/best" className="text-sm hover:underline">
                Best-of Guides
              </Link>
            </div>
            <div className="mb-6 flex flex-wrap items-center justify-center gap-6">
              <a
                href="https://github.com/shopstr-eng/self-sown"
                target="_blank"
                rel="noopener noreferrer"
                className="transition-opacity hover:opacity-70"
              >
                <Image
                  src="/github-mark-white.png"
                  alt="Self-sown open source code on GitHub"
                  width={24}
                  height={24}
                />
              </a>
              <a
                href="https://njump.me/self-sown@self-sown.com"
                target="_blank"
                rel="noopener noreferrer"
                className="transition-opacity hover:opacity-70"
              >
                <Image
                  src="/nostr-icon-white-transparent-256x256.png"
                  alt="Self-sown on Nostr decentralized network"
                  width={32}
                  height={32}
                />
              </a>
              <a
                href="https://www.youtube.com/@self-sown"
                target="_blank"
                rel="noopener noreferrer"
                className="transition-opacity hover:opacity-70"
              >
                <Image
                  src="/youtube-icon.png"
                  alt="Self-sown YouTube channel - local food and farming videos"
                  width={24}
                  height={24}
                />
              </a>
            </div>
            <div className="mb-6 flex justify-center">
              <a
                href="https://zapstore.dev/apps/com.selfsown.mobile"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Get Self-sown Vendor on Zapstore"
                className="inline-block transition-opacity hover:opacity-80"
              >
                <Image
                  src="/get-it-on-zapstore.png"
                  alt="Get it on Zapstore"
                  width={156}
                  height={48}
                  className="h-11 w-auto"
                />
              </a>
            </div>
            <p className="text-sm text-zinc-500">
              &copy; {new Date().getFullYear()} Self-sown LLC, a wholly owned
              subsidiary of Shopstr Markets Inc. All rights reserved.
            </p>
          </div>
        </div>
      </footer>

      <HomesteadBanner />

      <SignInModal
        isOpen={isSignInOpen}
        onClose={() => setIsSignInOpen(false)}
        sellerFlow
      />
    </div>
  );
}
