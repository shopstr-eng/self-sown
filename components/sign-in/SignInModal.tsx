import {
  useSellerSource,
  sellerCreated,
  stallSignupStarted,
} from "@/components/analytics/seller-source";
import { useEffect, useState, useContext } from "react";
import {
  Modal,
  ModalContent,
  ModalBody,
  Button,
  Image,
  Input,
  InputProps,
} from "@heroui/react";
import {
  WHITEBUTTONCLASSNAMES,
  BLUEBUTTONCLASSNAMES,
} from "@/utils/STATIC-VARIABLES";
import {
  setLocalStorageDataOnSignIn,
  validateNSecKey,
  parseBunkerToken,
} from "@/utils/nostr/nostr-helper-functions";
import * as nip49 from "nostr-tools/nip49";
import { getPublicKey } from "nostr-tools";
import SelfSownSpinner from "@/components/utility-components/ss-spinner";
import { RelaysContext } from "../../utils/context/context";
import { useRouter } from "next/router";
import FailureModal from "../../components/utility-components/failure-modal";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { NostrSigner } from "@/utils/nostr/signers/nostr-signer";
import { NostrNSecSigner } from "@/utils/nostr/signers/nostr-nsec-signer";
import {
  InformationCircleIcon,
  EyeIcon,
  EyeSlashIcon,
} from "@heroicons/react/24/outline";
import RecoveryKeyModal from "./RecoveryKeyModal";
import { joinClassNames } from "@/utils/class-names";

export default function SignInModal({
  isOpen,
  onClose,
  sellerFlow,
  sellerBranding,
  sellerFontHeading,
  sellerFontBody,
}: {
  isOpen: boolean;
  onClose: () => void;
  sellerFlow?: boolean;
  sellerBranding?: { shopName?: string | null; logoUrl?: string | null };
  sellerFontHeading?: string;
  sellerFontBody?: string;
}) {
  // When the modal is shown on a seller's custom domain / stall, present the
  // seller's shop name + logo instead of the Self-sown branding. Falls back
  // to Self-sown on the main marketplace (no branding passed).
  const brandName = sellerBranding?.shopName?.trim() || "Self-sown";
  const brandLogo = sellerBranding?.logoUrl?.trim() || "/self-sown-black.png";

  // On a seller's custom stall / domain (branding present), new accounts have no
  // association to the marketplace and are always buyers — skip the role
  // selection step and send them straight to the buyer profile step. On the main
  // site, the destination depends on which flow opened the modal (see below).
  const isCustomStall = !!sellerBranding;
  const discovery = useSellerSource();
  // On a custom stall, mirror the storefront's typography (like the contact
  // capture popup) so the sign-in / sign-up steps feel native to the shop.
  const bodyFontStyle =
    isCustomStall && sellerFontBody
      ? { fontFamily: sellerFontBody }
      : undefined;
  const headingFontStyle =
    isCustomStall && sellerFontHeading
      ? { fontFamily: sellerFontHeading }
      : undefined;
  const signUpRedirect = isCustomStall
    ? "/onboarding/market-profile?type=buyer"
    : sellerFlow
      ? "/onboarding/shop-profile?type=seller"
      : "/marketplace";
  // Sign-ins skip onboarding entirely: the seller flow (main-site "Start
  // Selling") lands on settings so sellers manage their shop options; buyer
  // flows (marketplace, follows, messages) land on the marketplace.
  const signInRedirect =
    sellerFlow && !isCustomStall ? "/settings" : "/marketplace";

  // The two sign-up paths that leave the modal before reaching a destination
  // ("Create New Account" → /onboarding/new-account, and OAuth → external
  // redirect) both funnel through /onboarding/user-type afterward — except in
  // the seller flow, which threads flow=seller (mirroring OAuth) so
  // new-account starts the seller at stall setup. For custom-stall
  // sign-ups we can't route directly, so we leave a short-lived marker that
  // user-type reads to skip the role step and force a buyer.
  const markBuyerOnlySignup = () => {
    if (isCustomStall && typeof window !== "undefined") {
      // Store the time so user-type can ignore a stale marker left behind by an
      // abandoned or cancelled sign-up (see BUYER_ONLY_SIGNUP_TTL_MS there).
      localStorage.setItem("buyerOnlySignup", String(Date.now()));
    }
  };

  // Clear any stale marker whenever the modal opens off a custom stall, so a
  // previously-abandoned custom-stall sign-up can't force a later main-site
  // sign-up into the buyer flow.
  useEffect(() => {
    if (isOpen && !isCustomStall && typeof window !== "undefined") {
      localStorage.removeItem("buyerOnlySignup");
    }
  }, [isOpen, isCustomStall]);
  const [bunkerToken, setBunkerToken] = useState("");
  const [validBunkerToken, setValidBunkerToken] =
    useState<InputProps["color"]>("default");

  const [passphrase, setPassphrase] = useState<string>("");
  const [privateKey, setPrivateKey] = useState<string>("");
  const [validPrivateKey, setValidPrivateKey] =
    useState<InputProps["color"]>("default");

  const [showBunkerSignIn, setShowBunkerSignIn] = useState(false);
  const [isBunkerConnecting, setIsBunkerConnecting] = useState(false);

  const [showNsecSignIn, setShowNsecSignIn] = useState(false);
  const [isNcryptsec, setIsNcryptsec] = useState(false);
  const [ncryptsecError, setNcryptsecError] = useState("");

  const [showFailureModal, setShowFailureModal] = useState(false);
  const [failureText, setFailureText] = useState("");

  const [showRecoveryKeyModal, setShowRecoveryKeyModal] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState("");
  const [pendingSignUpSigner, setPendingSignUpSigner] =
    useState<NostrSigner | null>(null);

  const [showPrivateKey, setShowPrivateKey] = useState(false);
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [showSignInOptions, setShowSignInOptions] = useState(false);
  const [showSignUpOptions, setShowSignUpOptions] = useState(false);
  const [showEmailSignIn, setShowEmailSignIn] = useState(false);
  const [showNostrSignUpOptions, setShowNostrSignUpOptions] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isEmailSignUp, setIsEmailSignUp] = useState(false);

  const relaysContext = useContext(RelaysContext);

  const router = useRouter();
  const { newSigner } = useContext(SignerContext);

  const saveSigner = async (signer: NostrSigner, signerPassphrase?: string) => {
    if (
      !relaysContext.isLoading &&
      relaysContext.relayList.length >= 0 &&
      relaysContext.readRelayList &&
      relaysContext.writeRelayList
    ) {
      const generalRelays = relaysContext.relayList;
      const readRelays = relaysContext.readRelayList;
      const writeRelays = relaysContext.writeRelayList;
      await setLocalStorageDataOnSignIn({
        signer,
        signerPassphrase,
        relays: generalRelays,
        readRelays: readRelays,
        writeRelays: writeRelays,
      });
    } else {
      await setLocalStorageDataOnSignIn({
        signer,
        signerPassphrase,
      });
    }
  };

  const startExtensionLogin = async () => {
    setShowBunkerSignIn(false);
    setShowNsecSignIn(false);
    try {
      const signer = newSigner!("nip07", {});
      await signer.getPubKey();
      await saveSigner(signer);
      onClose();
      router.push(signInRedirect);
    } catch (error) {
      setFailureText("Extension sign-in failed! " + error);
      setShowFailureModal(true);
    }
  };

  const startBunkerLogin = async () => {
    setIsBunkerConnecting(true);
    try {
      const signer = newSigner!("nip46", { bunker: bunkerToken });
      await signer.connect();
      await saveSigner(signer, passphrase);
      setIsBunkerConnecting(false);
      await signer.getPubKey();
      onClose();
      router.push(signInRedirect);
    } catch {
      setFailureText("Bunker sign-in failed!");
      setShowFailureModal(true);
      setIsBunkerConnecting(false);
    }
  };

  useEffect(() => {
    if (bunkerToken === "") {
      setValidBunkerToken("default");
    } else {
      setValidBunkerToken(parseBunkerToken(bunkerToken) ? "success" : "danger");
    }
  }, [bunkerToken]);

  const handleGenerateKeys = () => {
    setShowNostrSignUpOptions(true);
  };

  const startNewAccountCreation = () => {
    markBuyerOnlySignup();
    // Seller CTAs ("Start Selling") skip the buyer-oriented role picker and
    // go to stall setup after key creation — mirror the OAuth flow=seller
    // threading so new-account knows where to send them.
    const flowParam = sellerFlow && !isCustomStall ? "?flow=seller" : "";
    router.push(`/onboarding/new-account${flowParam}`);
    onClose();
  };

  const startExtensionSignup = async () => {
    try {
      const signer = newSigner!("nip07", {});
      await signer.getPubKey();
      await saveSigner(signer);
      onClose();
      router.push(signUpRedirect);
    } catch (error) {
      setFailureText("Extension sign-up failed! " + error);
      setShowFailureModal(true);
    }
  };

  const startBunkerSignup = async () => {
    setIsBunkerConnecting(true);
    try {
      const signer = newSigner!("nip46", { bunker: bunkerToken });
      await signer.connect();
      await saveSigner(signer, passphrase);
      setIsBunkerConnecting(false);
      await signer.getPubKey();
      onClose();
      router.push(signUpRedirect);
    } catch {
      setFailureText("Bunker sign-up failed!");
      setShowFailureModal(true);
      setIsBunkerConnecting(false);
    }
  };

  const handleNsecSignup = async () => {
    if (validPrivateKey === "success" || isNcryptsec) {
      if (!passphrase || passphrase.trim() === "") {
        setFailureText("No passphrase provided!");
        setShowFailureModal(true);
      } else {
        let encryptedPrivKey: string;
        let pubkey: string;

        if (isNcryptsec) {
          try {
            setNcryptsecError("");
            const decryptedSecretKey = await nip49.decrypt(
              privateKey,
              passphrase
            );
            pubkey = getPublicKey(decryptedSecretKey);
            encryptedPrivKey = privateKey;
          } catch {
            setNcryptsecError("Incorrect passphrase or invalid ncryptsec.");
            setFailureText(
              "Could not decrypt ncryptsec. Check your passphrase and try again."
            );
            setShowFailureModal(true);
            return;
          }
        } else {
          ({ encryptedPrivKey, pubkey } = NostrNSecSigner.getEncryptedNSEC(
            privateKey,
            passphrase
          ));
        }

        setTimeout(() => {
          onClose();
        }, 500);

        const signer = newSigner!("nsec", {
          encryptedPrivKey: encryptedPrivKey,
          pubkey,
        });
        await signer.getPubKey();
        saveSigner(signer);
        onClose();

        router.push(signUpRedirect);
      }
    } else {
      setFailureText(
        "The private key inputted was not valid! Generate a new key pair or try again."
      );
      setShowFailureModal(true);
    }
  };

  const handleEmailSignIn = async () => {
    if (!email || !password) {
      setFailureText("Email and password are required!");
      setShowFailureModal(true);
      return;
    }

    try {
      const endpoint = isEmailSignUp
        ? "/api/auth/email-signup"
        : "/api/auth/email-signin";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        setFailureText(data.error || "Authentication failed!");
        setShowFailureModal(true);
        return;
      }

      const { encryptedPrivKey, pubkey } = NostrNSecSigner.getEncryptedNSEC(
        data.nsec,
        password
      );

      const signer = newSigner!("nsec", {
        encryptedPrivKey: encryptedPrivKey,
        pubkey,
        passphrase: password,
      });
      await signer.getPubKey();

      localStorage.setItem("authProvider", "email");
      localStorage.setItem("authEmail", email);

      if (
        isEmailSignUp &&
        sellerFlow &&
        !isCustomStall &&
        response.status === 201 &&
        data.success === true &&
        data.pubkey === pubkey
      ) {
        stallSignupStarted();
        sellerCreated(pubkey, discovery.source);
      }
      if (isEmailSignUp && data.recoveryKey) {
        setPendingSignUpSigner(signer);
        setRecoveryKey(data.recoveryKey);
        setShowRecoveryKeyModal(true);
      } else {
        saveSigner(signer);
        onClose();
        router.push(isEmailSignUp ? signUpRedirect : signInRedirect);
      }
    } catch (error) {
      setFailureText("Email sign-in failed: " + error);
      setShowFailureModal(true);
    }
  };

  const handleOAuthSignIn = (
    provider: "google" | "apple",
    isSignUp = false
  ) => {
    // A new OAuth account created from a custom stall must become a buyer and
    // skip the role step, same as the other sign-up paths.
    if (isSignUp) markBuyerOnlySignup();
    // Use window.location.href to get the full URL including port
    const currentUrl = new URL(window.location.href);
    const redirectUri = `${currentUrl.protocol}//${currentUrl.host}/api/auth/oauth-callback`;
    // Seller CTAs skip buyer onboarding (new sellers go to stall setup,
    // returning sellers to /settings);
    // thread that through the OAuth handshake (oauth-redirect allowlists it).
    const flowParam = sellerFlow && !isCustomStall ? "&flow=seller" : "";
    window.location.href = `/api/auth/oauth-redirect?provider=${provider}&redirect_uri=${encodeURIComponent(
      redirectUri
    )}${flowParam}`;
  };

  const handleSignIn = async () => {
    if (validPrivateKey === "success" || isNcryptsec) {
      if (!passphrase || passphrase.trim() === "") {
        setFailureText("No passphrase provided!");
        setShowFailureModal(true);
      } else {
        let encryptedPrivKey: string;
        let pubkey: string;

        if (isNcryptsec) {
          try {
            setNcryptsecError("");
            const decryptedSecretKey = await nip49.decrypt(
              privateKey,
              passphrase
            );
            pubkey = getPublicKey(decryptedSecretKey);
            encryptedPrivKey = privateKey;
          } catch {
            setNcryptsecError("Incorrect passphrase or invalid ncryptsec.");
            setFailureText(
              "Could not decrypt ncryptsec. Check your passphrase and try again."
            );
            setShowFailureModal(true);
            return;
          }
        } else {
          ({ encryptedPrivKey, pubkey } = NostrNSecSigner.getEncryptedNSEC(
            privateKey,
            passphrase
          ));
        }

        setTimeout(() => {
          onClose();
        }, 500);

        const signer = newSigner!("nsec", {
          encryptedPrivKey: encryptedPrivKey,
          pubkey,
        });
        await signer.getPubKey();
        saveSigner(signer);
        onClose();

        router.push(signInRedirect);
      }
    } else {
      setFailureText(
        "The private key inputted was not valid! Generate a new key pair or try again."
      );
      setShowFailureModal(true);
    }
  };

  useEffect(() => {
    if (privateKey === "") {
      setValidPrivateKey("default");
      setIsNcryptsec(false);
      setNcryptsecError("");
    } else if (privateKey.startsWith("ncryptsec")) {
      setIsNcryptsec(true);
      setValidPrivateKey("success");
      setNcryptsecError("");
    } else {
      setIsNcryptsec(false);
      setNcryptsecError("");
      setValidPrivateKey(validateNSecKey(privateKey) ? "success" : "danger");
    }
  }, [privateKey]);

  if (!isOpen) return null;

  return (
    <>
      <Modal
        backdrop="blur"
        disableAnimation
        isOpen={isOpen && !showRecoveryKeyModal}
        onClose={() => {
          setShowBunkerSignIn(false);
          setIsBunkerConnecting(false);
          setBunkerToken("");
          setShowNsecSignIn(false);
          setPrivateKey("");
          setPassphrase("");
          setShowPrivateKey(false);
          setShowPassphrase(false);
          setShowPassword(false);
          setIsNcryptsec(false);
          setNcryptsecError("");
          setShowSignInOptions(false);
          setShowFailureModal(false);
          setShowSignUpOptions(false);
          setShowEmailSignIn(false);
          setShowNostrSignUpOptions(false);
          setEmail("");
          setPassword("");
          onClose();
        }}
        classNames={{
          body: "py-6 bg-white",
          backdrop: "bg-black/50 backdrop-opacity-60",
          base: "border-4 border-black rounded-md shadow-neo",
          header: "border-b-4 border-black bg-white rounded-t-md",
          footer: "border-t-4 border-black bg-white rounded-b-md",
          closeButton:
            "hover:bg-gray-100 active:bg-gray-200 text-black font-bold",
        }}
        isDismissable={true}
        scrollBehavior={"normal"}
        placement={"center"}
        size="2xl"
      >
        <ModalContent>
          <ModalBody
            className="flex flex-col overflow-hidden text-black"
            style={bodyFontStyle}
          >
            {!showSignInOptions && !showSignUpOptions ? (
              // Initial landing view - Your neobrutalist styled version
              <div className="flex flex-col items-center justify-center space-y-6 py-8">
                <div className="flex items-center justify-center">
                  <Image
                    alt={`${brandName} logo`}
                    height={80}
                    radius="sm"
                    src={brandLogo}
                    width={80}
                  />
                  <h1
                    className="ml-3 text-4xl font-bold text-black"
                    style={headingFontStyle}
                  >
                    {brandName}
                  </h1>
                </div>

                {/* Action buttons */}
                <div className="flex w-full max-w-md flex-col space-y-4">
                  <Button
                    className={`${WHITEBUTTONCLASSNAMES} w-full text-lg`}
                    onClick={() => setShowSignUpOptions(true)}
                    size="lg"
                  >
                    Sign Up
                  </Button>

                  <div className="text-center text-xs font-bold text-black">
                    or
                  </div>

                  <Button
                    className={`${WHITEBUTTONCLASSNAMES} w-full text-lg`}
                    onClick={() => setShowSignInOptions(true)}
                    size="lg"
                  >
                    Sign In
                  </Button>
                </div>
              </div>
            ) : showSignUpOptions &&
              !showEmailSignIn &&
              !showNostrSignUpOptions ? (
              // Sign-up options view
              <div className="flex w-full flex-col">
                <div className="space-y-3">
                  <div className="mb-3 flex items-center justify-center gap-3">
                    <Image
                      alt={`${brandName} logo`}
                      height={50}
                      radius="sm"
                      src={brandLogo}
                      width={50}
                    />
                    <div
                      className="text-2xl font-bold text-black"
                      style={headingFontStyle}
                    >
                      Sign Up
                    </div>
                  </div>

                  {/* Email Sign-up */}
                  <Button
                    className={`${WHITEBUTTONCLASSNAMES} w-full`}
                    onClick={() => {
                      setShowEmailSignIn(true);
                      setIsEmailSignUp(true);
                    }}
                  >
                    Sign up with Email
                  </Button>

                  {/* OAuth Buttons */}
                  <Button
                    className={`${WHITEBUTTONCLASSNAMES} flex w-full items-center justify-center gap-2`}
                    onClick={() => handleOAuthSignIn("google", true)}
                  >
                    <Image
                      src="/google-icon.png"
                      alt="Google"
                      width={20}
                      height={20}
                      className="shrink-0"
                    />
                    <span>Sign up with Google</span>
                  </Button>

                  <Button
                    className={`${WHITEBUTTONCLASSNAMES} flex w-full items-center justify-center gap-2`}
                    onClick={() => handleOAuthSignIn("apple", true)}
                  >
                    <Image
                      src="/apple-icon.svg"
                      alt="Apple"
                      width={20}
                      height={20}
                      className="shrink-0"
                    />
                    <span>Sign up with Apple</span>
                  </Button>

                  <div className="text-center text-xs font-bold text-black">
                    or
                  </div>

                  {/* Nostr Sign-up */}
                  <Button
                    className={`${WHITEBUTTONCLASSNAMES} w-full`}
                    onClick={handleGenerateKeys}
                  >
                    Sign up with Nostr
                  </Button>

                  <div className="mt-4 text-center">
                    <button
                      className="text-sm font-bold text-blue-600 underline"
                      onClick={() => {
                        setShowSignUpOptions(false);
                        setShowSignInOptions(true);
                      }}
                    >
                      Already have an account? Sign in
                    </button>
                  </div>
                </div>
              </div>
            ) : showNostrSignUpOptions && !showEmailSignIn ? (
              // Nostr sign-up options view
              <div className="flex w-full flex-col">
                <div className="space-y-3">
                  <div className="mb-3 flex items-center justify-center gap-3">
                    <Image
                      alt={`${brandName} logo`}
                      height={50}
                      radius="sm"
                      src={brandLogo}
                      width={50}
                    />
                    <div className="text-2xl font-bold text-black">
                      Sign Up with Nostr
                    </div>
                  </div>

                  {/* Extension Sign-up */}
                  <Button
                    className={`${WHITEBUTTONCLASSNAMES} w-full`}
                    onClick={() => void startExtensionSignup()}
                  >
                    Nostr Extension Sign-up
                  </Button>

                  <div className="text-center text-xs font-bold text-black">
                    or
                  </div>

                  {/* Bunker Sign-up */}
                  <div className="flex flex-col">
                    <div className="">
                      <Button
                        data-testid="bunker-signup-open-btn"
                        onClick={() => {
                          setShowNsecSignIn(false);
                          setShowBunkerSignIn(true);
                        }}
                        className={joinClassNames(
                          WHITEBUTTONCLASSNAMES,
                          "w-full",
                          showBunkerSignIn ? "hidden" : ""
                        )}
                      >
                        Nostr Bunker Sign-up
                      </Button>
                    </div>
                    <div
                      className={joinClassNames(
                        "flex flex-col justify-between space-y-3",
                        showBunkerSignIn ? "" : "hidden"
                      )}
                    >
                      <div>
                        <label className="mb-2 block text-sm font-bold text-black">
                          Bunker Token:
                        </label>
                        <Input
                          color={validBunkerToken}
                          width="100%"
                          size="lg"
                          value={bunkerToken}
                          placeholder="Paste your bunker token (bunker://)..."
                          onChange={(e) => setBunkerToken(e.target.value)}
                          classNames={{
                            input: "!text-black font-medium",
                            inputWrapper:
                              "!bg-white border-3 border-black rounded-md shadow-none hover:!bg-white group-data-[hover=true]:!bg-white group-data-[hover=true]:border-black group-data-[focus=true]:border-3 group-data-[focus=true]:border-black group-data-[focus=true]:!bg-white transition-none",
                          }}
                        />
                      </div>
                      <div>
                        <label className="mb-2 block text-sm font-bold text-black">
                          Connection Passphrase:
                        </label>
                        <Input
                          type={showPassphrase ? "text" : "password"}
                          width="100%"
                          size="lg"
                          value={passphrase}
                          placeholder="Protect this connection (12+ characters)..."
                          onChange={(e) => setPassphrase(e.target.value)}
                        />
                      </div>
                      <div>
                        <Button
                          data-testid="bunker-signup-submit-btn"
                          className={`${BLUEBUTTONCLASSNAMES} w-full`}
                          onClick={() => void startBunkerSignup()}
                          isDisabled={
                            validBunkerToken != "success" ||
                            passphrase.trim().length < 12
                          }
                        >
                          {isBunkerConnecting ? (
                            <div className="flex items-center justify-center">
                              <SelfSownSpinner />
                            </div>
                          ) : (
                            <>Bunker Sign-up</>
                          )}
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="text-center text-xs font-bold text-black">
                    or
                  </div>

                  {/* nsec / ncryptsec Sign-up */}
                  <div className="flex flex-col">
                    <div className="">
                      <Button
                        data-testid="nsec-signup-open-btn"
                        onClick={() => {
                          setShowBunkerSignIn(false);
                          setShowNsecSignIn(true);
                        }}
                        className={joinClassNames(
                          WHITEBUTTONCLASSNAMES,
                          "w-full",
                          showNsecSignIn ? "hidden" : ""
                        )}
                      >
                        Nostr nsec / ncryptsec Sign-up
                      </Button>
                    </div>
                    <div
                      className={joinClassNames(
                        "flex flex-col justify-between space-y-3",
                        showNsecSignIn ? "" : "hidden"
                      )}
                    >
                      <div>
                        <label className="mb-2 block text-sm font-bold text-black">
                          {isNcryptsec
                            ? "Encrypted Private Key (ncryptsec):"
                            : "Private Key:"}
                        </label>
                        <Input
                          color={validPrivateKey}
                          type={showPrivateKey ? "text" : "password"}
                          width="100%"
                          size="lg"
                          value={privateKey}
                          placeholder="Paste your nsec or ncryptsec..."
                          onChange={(e) => setPrivateKey(e.target.value)}
                          endContent={
                            <button
                              type="button"
                              onClick={() => setShowPrivateKey((v) => !v)}
                              className="text-gray-400 hover:text-black"
                            >
                              {showPrivateKey ? (
                                <EyeSlashIcon
                                  aria-hidden="true"
                                  className="h-5 w-5"
                                />
                              ) : (
                                <EyeIcon
                                  aria-hidden="true"
                                  className="h-5 w-5"
                                />
                              )}
                            </button>
                          }
                          classNames={{
                            input: "!text-black font-medium",
                            inputWrapper:
                              "!bg-white border-3 border-black rounded-md shadow-none hover:!bg-white group-data-[hover=true]:!bg-white group-data-[hover=true]:border-black group-data-[focus=true]:border-3 group-data-[focus=true]:border-black group-data-[focus=true]:!bg-white transition-none",
                          }}
                        />
                        {isNcryptsec && (
                          <p className="mt-1 text-xs text-green-600">
                            ncryptsec detected, enter the passphrase used to
                            encrypt it.
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="mb-2 block text-sm font-bold text-black">
                          {isNcryptsec
                            ? "Decryption Passphrase "
                            : "Encryption Passphrase "}
                          <span className="text-red-500">*</span>
                        </label>
                        <Input
                          type={showPassphrase ? "text" : "password"}
                          width="100%"
                          size="lg"
                          value={passphrase}
                          placeholder={
                            isNcryptsec
                              ? "Enter the passphrase used to encrypt..."
                              : "Enter a passphrase of your choice..."
                          }
                          onChange={(e) => setPassphrase(e.target.value)}
                          onKeyDown={(e) => {
                            if (
                              e.key === "Enter" &&
                              (validPrivateKey === "success" || isNcryptsec)
                            )
                              handleNsecSignup();
                          }}
                          endContent={
                            <button
                              type="button"
                              onClick={() => setShowPassphrase((v) => !v)}
                              className="text-gray-400 hover:text-black"
                            >
                              {showPassphrase ? (
                                <EyeSlashIcon
                                  aria-hidden="true"
                                  className="h-5 w-5"
                                />
                              ) : (
                                <EyeIcon
                                  aria-hidden="true"
                                  className="h-5 w-5"
                                />
                              )}
                            </button>
                          }
                          classNames={{
                            input: "!text-black font-medium",
                            inputWrapper:
                              "!bg-white border-3 border-black rounded-md shadow-none hover:!bg-white group-data-[hover=true]:!bg-white group-data-[hover=true]:border-black group-data-[focus=true]:border-3 group-data-[focus=true]:border-black group-data-[focus=true]:!bg-white transition-none",
                          }}
                        />
                      </div>
                      <div>
                        <Button
                          data-testid="nsec-signup-submit-btn"
                          className={`${BLUEBUTTONCLASSNAMES} w-full`}
                          onClick={() => void handleNsecSignup()}
                          isDisabled={
                            validPrivateKey !== "success" && !isNcryptsec
                          }
                        >
                          {isNcryptsec ? "ncryptsec Sign-up" : "nsec Sign-up"}
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="text-center text-xs font-bold text-black">
                    or
                  </div>

                  {/* New Account Creation */}
                  <Button
                    className={`${WHITEBUTTONCLASSNAMES} w-full`}
                    onClick={startNewAccountCreation}
                  >
                    Create New Account
                  </Button>

                  <div className="mt-4 text-center">
                    <button
                      className="text-sm font-bold text-blue-600 underline"
                      onClick={() => {
                        setShowNostrSignUpOptions(false);
                        setShowBunkerSignIn(false);
                        setShowNsecSignIn(false);
                        setBunkerToken("");
                        setPrivateKey("");
                        setPassphrase("");
                      }}
                    >
                      Back to Sign Up Options
                    </button>
                  </div>
                </div>
              </div>
            ) : showSignInOptions && !showEmailSignIn ? (
              // Nostr sign-in options view
              <div className="flex w-full flex-col">
                <div className="space-y-3">
                  <div className="mb-3 flex items-center justify-center gap-3">
                    <Image
                      alt={`${brandName} logo`}
                      height={50}
                      radius="sm"
                      src={brandLogo}
                      width={50}
                    />
                    <div
                      className="text-2xl font-bold text-black"
                      style={headingFontStyle}
                    >
                      {brandName}
                    </div>
                  </div>

                  {/* Email/Password Sign-in */}
                  <Button
                    className={`${WHITEBUTTONCLASSNAMES} w-full`}
                    onClick={() => {
                      setShowEmailSignIn(true);
                      setIsEmailSignUp(false);
                    }}
                  >
                    Sign in with Email
                  </Button>

                  {/* OAuth Buttons */}
                  <Button
                    className={`${WHITEBUTTONCLASSNAMES} flex w-full items-center justify-center gap-2`}
                    onClick={() => handleOAuthSignIn("google")}
                  >
                    <Image
                      src="/google-icon.png"
                      alt="Google"
                      width={20}
                      height={20}
                      className="shrink-0"
                    />
                    <span>Sign in with Google</span>
                  </Button>

                  <Button
                    className={`${WHITEBUTTONCLASSNAMES} flex w-full items-center justify-center gap-2`}
                    onClick={() => handleOAuthSignIn("apple")}
                  >
                    <Image
                      src="/apple-icon.svg"
                      alt="Apple"
                      width={20}
                      height={20}
                      className="shrink-0"
                    />
                    <span>Sign in with Apple</span>
                  </Button>

                  <div className="text-center text-xs font-bold text-black">
                    or
                  </div>

                  <Button
                    className={`${WHITEBUTTONCLASSNAMES} w-full`}
                    onClick={() => void startExtensionLogin()}
                  >
                    Nostr Extension Sign-in
                  </Button>

                  <div className="text-center text-xs font-bold text-black">
                    or
                  </div>

                  {/* Bunker Sign-in */}
                  <div className="flex flex-col">
                    <div className="">
                      <Button
                        data-testid="bunker-open-btn"
                        onClick={() => {
                          setShowNsecSignIn(false);
                          setShowBunkerSignIn(true);
                        }}
                        className={joinClassNames(
                          WHITEBUTTONCLASSNAMES,
                          "w-full",
                          showBunkerSignIn ? "hidden" : ""
                        )}
                      >
                        Nostr Bunker Sign-in
                      </Button>
                    </div>
                    <div
                      className={joinClassNames(
                        "flex flex-col justify-between space-y-3",
                        showBunkerSignIn ? "" : "hidden"
                      )}
                    >
                      <div>
                        <label className="mb-2 block text-sm font-bold text-black">
                          Bunker Token:
                        </label>
                        <Input
                          color={validBunkerToken}
                          width="100%"
                          size="lg"
                          value={bunkerToken}
                          placeholder="Paste your bunker token (bunker://)..."
                          onChange={(e) => setBunkerToken(e.target.value)}
                          classNames={{
                            input: "!text-black font-medium",
                            inputWrapper:
                              "!bg-white border-3 border-black rounded-md shadow-none hover:!bg-white group-data-[hover=true]:!bg-white group-data-[hover=true]:border-black group-data-[focus=true]:border-3 group-data-[focus=true]:border-black group-data-[focus=true]:!bg-white transition-none",
                          }}
                        />
                      </div>
                      <div>
                        <label className="mb-2 block text-sm font-bold text-black">
                          Connection Passphrase:
                        </label>
                        <Input
                          type={showPassphrase ? "text" : "password"}
                          width="100%"
                          size="lg"
                          value={passphrase}
                          placeholder="Protect this connection (12+ characters)..."
                          onChange={(e) => setPassphrase(e.target.value)}
                        />
                      </div>
                      <div>
                        <Button
                          data-testid="bunker-submit-btn"
                          className={`${BLUEBUTTONCLASSNAMES} w-full`}
                          onClick={() => void startBunkerLogin()}
                          isDisabled={
                            validBunkerToken != "success" ||
                            passphrase.trim().length < 12
                          }
                        >
                          {isBunkerConnecting ? (
                            <div className="flex items-center justify-center">
                              <SelfSownSpinner />
                            </div>
                          ) : (
                            <>Bunker Sign-in</>
                          )}
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="text-center text-xs font-bold text-black">
                    or
                  </div>
                </div>

                {/* nsec / ncryptsec Sign-in */}
                <div className="flex flex-col">
                  <div className="">
                    <Button
                      data-testid="nsec-open-btn"
                      onClick={() => {
                        setShowBunkerSignIn(false);
                        setShowNsecSignIn(true);
                      }}
                      className={joinClassNames(
                        WHITEBUTTONCLASSNAMES,
                        "w-full",
                        showNsecSignIn ? "hidden" : ""
                      )}
                    >
                      Nostr nsec / ncryptsec Sign-in
                    </Button>
                  </div>
                  <div
                    className={joinClassNames(
                      "flex flex-col justify-between space-y-3",
                      showNsecSignIn ? "" : "hidden"
                    )}
                  >
                    <div>
                      <label className="mb-2 block text-sm font-bold text-black">
                        {isNcryptsec
                          ? "Encrypted Private Key (ncryptsec):"
                          : "Private Key:"}
                      </label>
                      <Input
                        color={validPrivateKey}
                        type={showPrivateKey ? "text" : "password"}
                        width="100%"
                        size="lg"
                        value={privateKey}
                        placeholder="Paste your nsec or ncryptsec..."
                        onChange={(e) => setPrivateKey(e.target.value)}
                        endContent={
                          <button
                            type="button"
                            onClick={() => setShowPrivateKey((v) => !v)}
                            className="text-gray-400 hover:text-black"
                          >
                            {showPrivateKey ? (
                              <EyeSlashIcon
                                aria-hidden="true"
                                className="h-5 w-5"
                              />
                            ) : (
                              <EyeIcon aria-hidden="true" className="h-5 w-5" />
                            )}
                          </button>
                        }
                        classNames={{
                          input: "!text-black font-medium",
                          inputWrapper:
                            "!bg-white border-3 border-black rounded-md shadow-none hover:!bg-white group-data-[hover=true]:!bg-white group-data-[hover=true]:border-black group-data-[focus=true]:border-3 group-data-[focus=true]:border-black group-data-[focus=true]:!bg-white transition-none",
                        }}
                      />
                      {isNcryptsec && (
                        <p className="mt-1 text-xs text-green-600">
                          ncryptsec detected, enter the passphrase used to
                          encrypt it.
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-bold text-black">
                        {isNcryptsec
                          ? "Decryption Passphrase "
                          : "Encryption Passphrase "}
                        <span className="text-red-500">*</span>
                      </label>
                      <Input
                        type={showPassphrase ? "text" : "password"}
                        width="100%"
                        size="lg"
                        value={passphrase}
                        placeholder={
                          isNcryptsec
                            ? "Enter the passphrase used to encrypt..."
                            : "Enter a passphrase of your choice..."
                        }
                        onChange={(e) => setPassphrase(e.target.value)}
                        onKeyDown={(e) => {
                          if (
                            e.key === "Enter" &&
                            (validPrivateKey === "success" || isNcryptsec)
                          )
                            handleSignIn();
                        }}
                        endContent={
                          <button
                            type="button"
                            onClick={() => setShowPassphrase((v) => !v)}
                            className="text-gray-400 hover:text-black"
                          >
                            {showPassphrase ? (
                              <EyeSlashIcon
                                aria-hidden="true"
                                className="h-5 w-5"
                              />
                            ) : (
                              <EyeIcon aria-hidden="true" className="h-5 w-5" />
                            )}
                          </button>
                        }
                        classNames={{
                          input: "!text-black font-medium",
                          inputWrapper:
                            "!bg-white border-3 border-black rounded-md shadow-none hover:!bg-white group-data-[hover=true]:!bg-white group-data-[hover=true]:border-black group-data-[focus=true]:border-3 group-data-[focus=true]:border-black group-data-[focus=true]:!bg-white transition-none",
                        }}
                      />
                      {ncryptsecError && (
                        <p className="mt-1 text-xs text-red-500">
                          {ncryptsecError}
                        </p>
                      )}
                    </div>
                    <div>
                      <Button
                        data-testid="nsec-submit-btn"
                        className={`${BLUEBUTTONCLASSNAMES} w-full`}
                        onClick={() => void handleSignIn()}
                        isDisabled={
                          validPrivateKey !== "success" && !isNcryptsec
                        }
                      >
                        {isNcryptsec ? "ncryptsec Sign-in" : "nsec Sign-in"}
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              // Email/Password Sign-in Form
              <div className="flex w-full flex-col">
                <div className="space-y-3">
                  <div className="mb-3 flex items-center justify-center gap-3">
                    <Image
                      alt={`${brandName} logo`}
                      height={50}
                      radius="sm"
                      src={brandLogo}
                      width={50}
                    />
                    <div
                      className="text-2xl font-bold text-black"
                      style={headingFontStyle}
                    >
                      {isEmailSignUp ? "Sign Up" : "Sign In"} with Email
                    </div>
                  </div>

                  {isEmailSignUp &&
                    sellerFlow &&
                    !isCustomStall &&
                    discovery.field}
                  <div>
                    <label className="mb-2 block text-sm font-bold text-black">
                      Email:
                    </label>
                    <Input
                      type="email"
                      width="100%"
                      size="lg"
                      value={email}
                      placeholder="Enter your email..."
                      onChange={(e) => setEmail(e.target.value)}
                      classNames={{
                        input: "!text-black font-medium",
                        inputWrapper:
                          "!bg-white border-3 border-black rounded-md shadow-none hover:!bg-white group-data-[hover=true]:!bg-white group-data-[hover=true]:border-black group-data-[focus=true]:border-3 group-data-[focus=true]:border-black group-data-[focus=true]:!bg-white transition-none",
                      }}
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-bold text-black">
                      Password:
                    </label>
                    <Input
                      type={showPassword ? "text" : "password"}
                      width="100%"
                      size="lg"
                      value={password}
                      placeholder="Enter your password..."
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleEmailSignIn();
                      }}
                      endContent={
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="text-gray-400 hover:text-black"
                        >
                          {showPassword ? (
                            <EyeSlashIcon
                              aria-hidden="true"
                              className="h-5 w-5"
                            />
                          ) : (
                            <EyeIcon aria-hidden="true" className="h-5 w-5" />
                          )}
                        </button>
                      }
                      classNames={{
                        input: "!text-black font-medium",
                        inputWrapper:
                          "!bg-white border-3 border-black rounded-md shadow-none hover:!bg-white group-data-[hover=true]:!bg-white group-data-[hover=true]:border-black group-data-[focus=true]:border-3 group-data-[focus=true]:border-black group-data-[focus=true]:!bg-white transition-none",
                      }}
                    />
                    {isEmailSignUp && (
                      <div className="mt-2 flex items-start gap-2 rounded-md border-2 border-yellow-500 bg-yellow-50 p-3">
                        <InformationCircleIcon className="mt-0.5 h-5 w-5 shrink-0 text-yellow-700" />
                        <p className="text-xs font-medium text-yellow-900">
                          Passwords cannot currently be recovered or changed.
                          Please store your password securely.
                        </p>
                      </div>
                    )}
                  </div>

                  <Button
                    className={`${BLUEBUTTONCLASSNAMES} w-full`}
                    onClick={() => void handleEmailSignIn()}
                  >
                    {isEmailSignUp ? "Sign Up" : "Sign In"}
                  </Button>

                  <div className="flex flex-col gap-1 text-center">
                    <button
                      className="text-sm font-bold text-blue-600 underline"
                      onClick={() => setIsEmailSignUp(!isEmailSignUp)}
                    >
                      {isEmailSignUp
                        ? "Already have an account? Sign in"
                        : "Don't have an account? Sign up"}
                    </button>
                    {!isEmailSignUp && (
                      <button
                        className="text-xs text-gray-500 underline hover:text-gray-700"
                        onClick={() => {
                          window.open("/auth/recover", "_blank");
                        }}
                      >
                        Forgot your password?
                      </button>
                    )}
                  </div>

                  <div className="text-center text-xs font-bold text-black">
                    or
                  </div>

                  <Button
                    className={`${WHITEBUTTONCLASSNAMES} w-full`}
                    onClick={() => {
                      setShowEmailSignIn(false);
                      setEmail("");
                      setPassword("");
                      setIsEmailSignUp(false);
                    }}
                  >
                    Back to {showSignUpOptions ? "Sign Up" : "Sign In"} Options
                  </Button>
                </div>
              </div>
            )}
            <FailureModal
              inline
              bodyText={failureText}
              isOpen={showFailureModal}
              onClose={() => {
                setShowFailureModal(false);
                setFailureText("");
              }}
            />
          </ModalBody>
        </ModalContent>
      </Modal>

      <RecoveryKeyModal
        isOpen={showRecoveryKeyModal}
        onClose={() => {
          setShowRecoveryKeyModal(false);
          if (pendingSignUpSigner) {
            saveSigner(pendingSignUpSigner);
            setPendingSignUpSigner(null);
            setRecoveryKey("");
            onClose();
            router.push(signUpRedirect);
          }
        }}
        recoveryKey={recoveryKey}
        email={email}
      />
    </>
  );
}
