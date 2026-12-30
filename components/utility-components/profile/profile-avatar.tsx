import { ProfileMapContext } from "@/utils/context/context";
import { User } from "@heroui/react";
import { nip19 } from "nostr-tools";
import { useContext, useEffect, useState } from "react";
import {
  isDeletedNostrProfile,
  resolvePublicDisplayName,
  shortPubkeyLabel,
} from "@/utils/profile-display";

export const ProfileAvatar = ({
  pubkey,
  description,
  baseClassname,
  descriptionClassname,
  wrapperClassname,
}: {
  pubkey: string;
  description?: string;
  descriptionClassname?: string;
  baseClassname?: string;
  wrapperClassname?: string;
}) => {
  const [pfp, setPfp] = useState("");
  const [displayName, setDisplayName] = useState("");
  const profileContext = useContext(ProfileMapContext);
  const npub = pubkey ? nip19.npubEncode(pubkey) : "";
  useEffect(() => {
    const profileMap = profileContext.profileData;
    const profile = profileMap.has(pubkey) ? profileMap.get(pubkey) : undefined;
    const deleted = isDeletedNostrProfile(profile?.content);
    setDisplayName(
      resolvePublicDisplayName({
        displayName: profile?.content?.display_name,
        name: profile?.content?.name,
        fallback: npub ? shortPubkeyLabel(npub) : "",
        deleted,
      })
    );

    setPfp(
      !deleted && profile && profile.content.picture
        ? profile.content.picture
        : "/no-avatar.png"
    );
  }, [profileContext, pubkey, npub]);

  return (
    <User
      avatarProps={{
        src: pfp,
      }}
      className={"transition-transform"}
      classNames={{
        name: "overflow-hidden text-ellipsis whitespace-nowrap text-black hidden block",
        base: `${baseClassname}`,
        description: `${descriptionClassname}`,
        wrapper: `${wrapperClassname}`,
      }}
      name={displayName}
      description={description}
    />
  );
};
