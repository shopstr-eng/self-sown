import { ChevronRightIcon } from "@heroicons/react/24/outline";
import { useEffect, useRef } from "react";
import { ChatObject } from "../../utils/types/types";
import { timeSinceMessageDisplayText } from "../../utils/messages/utils";
import { ProfileAvatar } from "@/components/utility-components/profile/profile-avatar";
import { joinClassNames } from "@/utils/class-names";

const ChatButton = ({
  pubkeyOfChat,
  chatObject,
  openedChatPubkey,
  handleClickChat,
}: {
  pubkeyOfChat: string;
  chatObject: ChatObject;
  openedChatPubkey: string;
  handleClickChat: (pubkey: string) => void;
}) => {
  const messages = chatObject?.decryptedChat;
  const lastMessage =
    messages && messages.length > 0 && messages[messages.length - 1];
  const unreadCount = chatObject?.unreadCount;

  const divRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (pubkeyOfChat === openedChatPubkey) {
      divRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [openedChatPubkey]);

  return (
    <button
      type="button"
      aria-pressed={pubkeyOfChat === openedChatPubkey}
      key={pubkeyOfChat}
      className={joinClassNames(
        "flex min-h-20 w-full cursor-pointer items-center gap-3 border-b border-gray-200 px-4 py-3 text-left transition-colors focus-visible:outline-offset-[-3px] active:bg-yellow-100",
        pubkeyOfChat === openedChatPubkey
          ? "bg-primary-yellow"
          : "bg-white hover:bg-gray-50"
      )}
      onClick={() => handleClickChat(pubkeyOfChat)}
      ref={divRef}
    >
      <ProfileAvatar
        pubkey={pubkeyOfChat}
        description={lastMessage ? lastMessage.content : "No messages yet."}
        descriptionClassname="line-clamp-1 break-all overflow-hidden text-gray-600 w-full text-sm leading-relaxed"
        baseClassname="justify-start min-w-0 flex-1"
        wrapperClassname="min-w-0 flex-1"
      />
      <div className="flex shrink-0 flex-col text-right text-gray-600">
        <div className="h-1/2">
          {unreadCount > 0 ? (
            <span className="ml-2 rounded-full bg-black px-2 py-1 text-xs font-bold text-white">
              {unreadCount}
            </span>
          ) : (
            <div className="h-[20px]">{/* spacer */}</div>
          )}
        </div>
        <div className="h-1/2">
          <span className="text-xs">
            {lastMessage
              ? timeSinceMessageDisplayText(lastMessage.created_at).short
              : ""}
          </span>
        </div>
      </div>
      <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0" />
    </button>
  );
};

export default ChatButton;
