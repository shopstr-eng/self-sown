import { joinClassNames } from "@/utils/class-names";
interface ProBadgeProps {
  size?: "sm" | "md" | "lg";
  variant?: "trial" | "active" | "lifetime";
  className?: string;
}

// Small membership marker. Use `variant="trial"` for a trialing seller and
// `variant="lifetime"` for a Wrangler lifetime member.
export default function ProBadge({
  size = "sm",
  variant = "active",
  className,
}: ProBadgeProps) {
  const label =
    variant === "trial"
      ? "Herd trial"
      : variant === "lifetime"
        ? "Wrangler"
        : "Herd";
  return (
    <span
      className={joinClassNames(
        size === "sm" ? "text-xs" : size === "md" ? "text-sm" : "text-base",
        "font-medium",
        className
      )}
    >
      {label}
    </span>
  );
}
