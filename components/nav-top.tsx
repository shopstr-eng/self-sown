import { useContext, useEffect, useState } from "react";
import useNavigation from "@/components/hooks/use-navigation";
import { Button, Image, useDisclosure } from "@heroui/react";
import { Bars4Icon } from "@heroicons/react/24/outline";
import { countNumberOfUnreadMessagesFromChatsContext } from "@/utils/messages/utils";
import { ChatsContext, ShopMapContext } from "@/utils/context/context";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { useRouter } from "next/router";
import NextLink from "next/link";
import SignInModal from "./sign-in/SignInModal";
import { ProfileWithDropdown } from "./utility-components/profile/profile-dropdown";
import { ShopProfile } from "../utils/types/types";
import { getLocalStorageJson } from "@/utils/safe-json";
import { joinClassNames } from "@/utils/class-names";

const TopNav = ({
  setFocusedPubkey,
  setSelectedSection,
}: {
  setFocusedPubkey: (value: string) => void;
  setSelectedSection: (value: string) => void;
}) => {
  const {
    isHomeActive,
    isProfileActive,
    isCommunitiesActive,
    isMessagesActive,
    isWalletActive,
    isCartActive,
  } = useNavigation();
  const router = useRouter();

  const chatsContext = useContext(ChatsContext);
  const shopMapContext = useContext(ShopMapContext);

  const [unreadMsgCount, setUnreadMsgCount] = useState(0);
  const [cartQuantity, setCartQuantity] = useState(0);
  const { isOpen, onOpen, onClose } = useDisclosure();
  const { isLoggedIn: signedIn, pubkey: userPubkey } =
    useContext(SignerContext);

  const [shopLogoURL, setShopLogoURL] = useState("");
  const [shopName, setShopName] = useState("");

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const hasShopProfile = Boolean(
    userPubkey &&
    shopMapContext.shopData.has(userPubkey) &&
    typeof shopMapContext.shopData.get(userPubkey) !== "undefined"
  );

  const isMyListingsActive =
    router.pathname === "/settings/stall" && router.query.tab === "products";

  useEffect(() => {
    const fetchAndUpdateCartQuantity = async () => {
      const cartList = getLocalStorageJson<unknown[]>("cart", [], {
        removeOnError: true,
        validate: Array.isArray,
      });
      if (cartList.length > 0) {
        setCartQuantity(cartList.length);
      } else {
        setCartQuantity(0);
      }
    };

    fetchAndUpdateCartQuantity();

    const interval = setInterval(() => {
      fetchAndUpdateCartQuantity();
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const getUnreadMessages = async () => {
      const unreadMsgCount = await countNumberOfUnreadMessagesFromChatsContext(
        chatsContext.chatsMap
      );
      setUnreadMsgCount(unreadMsgCount);
    };
    getUnreadMessages();
  }, [chatsContext]);

  useEffect(() => {
    const npub = router.pathname
      .split("/")
      .find((segment) => segment.includes("npub1"));
    if (
      npub &&
      shopMapContext.shopData.has(npub) &&
      typeof shopMapContext.shopData.get(npub) != "undefined"
    ) {
      const shopProfile: ShopProfile | undefined =
        shopMapContext.shopData.get(npub);
      if (shopProfile) {
        setShopLogoURL(shopProfile.content.ui.picture);
        setShopName(shopProfile.content.name);
      }
    } else if (
      router.pathname.includes("/settings/stall") &&
      userPubkey &&
      shopMapContext.shopData.has(userPubkey) &&
      typeof shopMapContext.shopData.get(userPubkey) != "undefined"
    ) {
      const shopProfile: ShopProfile | undefined =
        shopMapContext.shopData.get(userPubkey);
      if (shopProfile) {
        setShopLogoURL(shopProfile.content.ui.picture);
        setShopName(shopProfile.content.name);
      }
    } else {
      setShopLogoURL("");
      setShopName("");
    }
  }, [router.pathname, shopMapContext, userPubkey]);

  const handleHomeClick = () => {
    setFocusedPubkey("");
    setSelectedSection("");
    router.push("/marketplace");
    setIsMobileMenuOpen(false);
  };

  const MobileMenu = () => (
    <div className="bg-primary-green absolute top-full left-0 w-full border-t border-black shadow-lg">
      <Button
        as={NextLink}
        href="/marketplace"
        className={joinClassNames(
          "w-full justify-start bg-transparent px-6",
          isHomeActive ? "text-primary-yellow" : "text-white",
          "hover:text-primary-yellow"
        )}
        onClick={handleHomeClick}
      >
        Marketplace
      </Button>
      <Button
        as={NextLink}
        href="/farms"
        className={joinClassNames(
          "w-full justify-start bg-transparent px-6",
          router.pathname.startsWith("/farms")
            ? "text-primary-yellow"
            : "text-white",
          "hover:text-primary-yellow"
        )}
        onClick={() => {
          setIsMobileMenuOpen(false);
        }}
      >
        Farm map
      </Button>
      <Button
        as={NextLink}
        href="/communities"
        className={joinClassNames(
          "w-full justify-start bg-transparent px-6",
          isCommunitiesActive ? "text-primary-yellow" : "text-white",
          "hover:text-primary-yellow"
        )}
        onClick={() => {
          setIsMobileMenuOpen(false);
        }}
      >
        Communities
      </Button>
      {hasShopProfile && (
        <Button
          as={NextLink}
          href="/settings/stall?tab=products"
          className={joinClassNames(
            "w-full justify-start bg-transparent px-6",
            isMyListingsActive ? "text-primary-yellow" : "text-white",
            "hover:text-primary-yellow"
          )}
          onClick={(e) => {
            if (!signedIn) {
              e.preventDefault();
              onOpen();
            } else {
              setIsMobileMenuOpen(false);
            }
          }}
        >
          My Listings
        </Button>
      )}
      <Button
        as={NextLink}
        href="/orders"
        className={joinClassNames(
          "w-full justify-start bg-transparent px-6",
          isMessagesActive ? "text-primary-yellow" : "text-white",
          "hover:text-primary-yellow"
        )}
        onClick={(e) => {
          if (!signedIn) {
            e.preventDefault();
            onOpen();
          } else {
            setIsMobileMenuOpen(false);
          }
        }}
      >
        Orders
        {unreadMsgCount > 0 && (
          <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-yellow-600 px-1.5 text-xs font-bold text-white">
            {unreadMsgCount}
          </span>
        )}
      </Button>
      <Button
        as={NextLink}
        href="/wallet"
        className={joinClassNames(
          "w-full justify-start bg-transparent px-6",
          isWalletActive ? "text-primary-yellow" : "text-white",
          "hover:text-primary-yellow"
        )}
        onClick={(e) => {
          if (!signedIn) {
            e.preventDefault();
            onOpen();
          } else {
            setIsMobileMenuOpen(false);
          }
        }}
      >
        Wallet
      </Button>
      <Button
        as={NextLink}
        href="/cart"
        className={joinClassNames(
          "w-full justify-start bg-transparent px-6",
          router.pathname === "/cart" ? "text-primary-yellow" : "text-white",
          "hover:text-primary-yellow"
        )}
        onClick={() => {
          setIsMobileMenuOpen(false);
        }}
      >
        Cart
        {cartQuantity > 0 && (
          <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-yellow-600 px-1.5 text-xs font-bold text-white">
            {cartQuantity}
          </span>
        )}
      </Button>
    </div>
  );

  return (
    <header
      data-main-nav
      className="bg-primary-green fixed top-0 z-50 w-full border-b-2 border-black shadow-lg"
    >
      <nav
        aria-label="Primary"
        className="flex items-center justify-between py-2 pr-4"
      >
        <div className="flex shrink-0 items-center">
          <Button
            as={NextLink}
            href="/marketplace"
            onClick={handleHomeClick}
            className="hover:text-primary-yellow flex items-center bg-transparent text-white duration-200"
          >
            <Image
              alt="Self-sown logo"
              height={40}
              radius="sm"
              src={shopLogoURL != "" ? shopLogoURL : "/self-sown-white.png"}
              width={40}
            />
            <span className="ml-2 text-xl text-white md:hidden lg:flex">
              {shopName != "" ? shopName : "Self-sown"}
            </span>
          </Button>
        </div>
        <div className="ml-auto flex flex-row items-center md:hidden">
          <Button
            className="bg-transparent"
            aria-label={isMobileMenuOpen ? "Close main menu" : "Open main menu"}
            aria-expanded={isMobileMenuOpen}
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          >
            <Bars4Icon className="h-6 w-6 text-white" />
          </Button>
          {signedIn ? (
            <ProfileWithDropdown
              pubkey={userPubkey!}
              baseClassname="shrink-0 rounded-3xl hover:scale-105 hover:shadow-lg"
              dropDownKeys={[
                "shop_profile",
                "user_profile",
                "settings",
                "logout",
              ]}
              nameClassname="hidden text-white"
              bg="dark"
            />
          ) : (
            <Button
              onClick={onOpen}
              className="hover:text-primary-yellow bg-transparent text-white"
            >
              Sign In
            </Button>
          )}
        </div>
        <div className="hidden flex-1 items-center justify-evenly md:flex">
          <Button
            as={NextLink}
            href="/marketplace"
            className={joinClassNames(
              "bg-transparent",
              isHomeActive ? "text-primary-yellow font-bold" : "text-white",
              "hover:text-primary-yellow"
            )}
            onClick={handleHomeClick}
          >
            Marketplace
          </Button>
          <Button
            as={NextLink}
            href="/farms"
            className={joinClassNames(
              "bg-transparent",
              router.pathname.startsWith("/farms")
                ? "text-primary-yellow font-bold"
                : "text-white",
              "hover:text-primary-yellow"
            )}
          >
            Farm map
          </Button>
          <Button
            as={NextLink}
            href="/communities"
            className={joinClassNames(
              "bg-transparent",
              isCommunitiesActive
                ? "text-primary-yellow font-bold"
                : "text-white",
              "hover:text-primary-yellow"
            )}
          >
            Communities
          </Button>
          {hasShopProfile && (
            <Button
              as={NextLink}
              href="/settings/stall?tab=products"
              className={joinClassNames(
                "bg-transparent",
                isMyListingsActive
                  ? "text-primary-yellow font-bold"
                  : "text-white",
                "hover:text-primary-yellow"
              )}
              onClick={(e) => {
                if (!signedIn) {
                  e.preventDefault();
                  onOpen();
                }
              }}
            >
              My Listings
            </Button>
          )}
          <Button
            as={NextLink}
            href="/orders"
            className={joinClassNames(
              "bg-transparent",
              isMessagesActive ? "text-primary-yellow font-bold" : "text-white",
              "hover:text-primary-yellow"
            )}
            onClick={(e) => {
              if (!signedIn) {
                e.preventDefault();
                onOpen();
              }
            }}
          >
            Orders
            {unreadMsgCount > 0 && (
              <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-yellow-600 px-1.5 text-xs font-bold text-white">
                {unreadMsgCount}
              </span>
            )}
          </Button>
          <Button
            as={NextLink}
            href="/wallet"
            className={joinClassNames(
              "bg-transparent",
              isWalletActive ? "text-primary-yellow font-bold" : "text-white",
              "hover:text-primary-yellow"
            )}
            onClick={(e) => {
              if (!signedIn) {
                e.preventDefault();
                onOpen();
              }
            }}
          >
            Wallet
          </Button>
          <Button
            as={NextLink}
            href="/cart"
            className={joinClassNames(
              "bg-transparent",
              isCartActive ? "text-primary-yellow font-bold" : "text-white",
              "hover:text-primary-yellow"
            )}
          >
            Cart
            {cartQuantity > 0 && (
              <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-yellow-600 px-1.5 text-xs font-bold text-white">
                {cartQuantity}
              </span>
            )}
          </Button>
        </div>
        <div className="hidden shrink-0 items-center md:flex">
          {signedIn ? (
            <ProfileWithDropdown
              pubkey={userPubkey!}
              baseClassname="justify-start pl-2 rounded-3xl py-2 hover:scale-105 hover:shadow-lg"
              dropDownKeys={[
                "shop_profile",
                "user_profile",
                "settings",
                "logout",
              ]}
              nameClassname="lg:block text-white"
              bg="dark"
            />
          ) : (
            <Button
              onClick={onOpen}
              className={joinClassNames(
                "bg-transparent",
                isProfileActive
                  ? "text-primary-yellow font-bold"
                  : "text-white",
                "hover:text-primary-yellow duration-200"
              )}
            >
              Sign In
            </Button>
          )}
        </div>
      </nav>
      {isMobileMenuOpen && <MobileMenu />}
      <SignInModal isOpen={isOpen} onClose={onClose} />
    </header>
  );
};

export default TopNav;
