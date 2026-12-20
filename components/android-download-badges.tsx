import Image from "next/image";
import { androidDownloads } from "@/utils/android-downloads";

export default function AndroidDownloadBadges() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      {androidDownloads.map(({ store, href, badge, width, height }) => (
        <a
          key={store}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Get Self-sown Vendor on ${store}`}
          className="inline-flex min-h-11 items-center transition-opacity hover:opacity-80"
        >
          <Image
            src={badge}
            alt={`Get it on ${store}`}
            width={width}
            height={height}
            unoptimized
            className="h-10 w-auto sm:h-11"
          />
        </a>
      ))}
    </div>
  );
}
