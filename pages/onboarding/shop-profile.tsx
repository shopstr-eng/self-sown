import { useEffect } from "react";
import { useRouter } from "next/router";
import { stallSignupStarted } from "@/components/analytics/seller-source";
import { Card, CardBody, Button, Image } from "@heroui/react";
import { ArrowLeftEndOnRectangleIcon } from "@heroicons/react/24/outline";
import { WHITEBUTTONCLASSNAMES } from "@/utils/STATIC-VARIABLES";
import ShopProfileForm from "@/components/settings/shop-profile-form";
import OnboardingProgress from "@/components/onboarding/onboarding-progress";

const OnboardingShopProfile = () => {
  const router = useRouter();
  useEffect(() => stallSignupStarted(), []);

  const migrate = router.query.migrate as string | undefined;
  const plan = router.query.plan as string | undefined;
  const buildQuery = () => {
    const params = new URLSearchParams();
    if (plan) params.set("plan", plan);
    if (migrate) params.set("migrate", migrate);
    const s = params.toString();
    return s ? `?${s}` : "";
  };

  const handleFinish = () => {
    router.push(`/onboarding/first-product${buildQuery()}`);
  };

  return (
    <div className="flex min-h-screen flex-col bg-white pt-24">
      <div className="mx-auto w-full max-w-2xl px-4 py-6">
        <Card className="shadow-neo rounded-md border-4 border-black bg-white">
          <CardBody className="p-8">
            <div className="mb-6 flex flex-row items-center justify-center gap-3">
              <Image
                alt="Self-sown logo"
                height={50}
                radius="sm"
                src="/self-sown-black.png"
                width={50}
              />
              <h1 className="text-center text-3xl font-bold text-black">
                Self-sown
              </h1>
            </div>
            <OnboardingProgress current="stall" />
            <div className="mb-6 text-center">
              <h2 className="text-2xl font-bold text-black">
                Set Up Your Stall
              </h2>
            </div>

            <ShopProfileForm isOnboarding={true} />

            <div className="mt-6 flex justify-center">
              <Button className={WHITEBUTTONCLASSNAMES} onClick={handleFinish}>
                Skip for Now{" "}
                <ArrowLeftEndOnRectangleIcon className="ml-1 h-5 w-5" />
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
};

export default OnboardingShopProfile;
