import { Modal, ModalContent, ModalHeader, ModalBody } from "@heroui/react";
import { XCircleIcon } from "@heroicons/react/24/outline";

export default function FailureModal({
  inline = false,
  bodyText,
  isOpen,
  onClose,
}: {
  inline?: boolean;
  bodyText: string;
  isOpen: boolean;
  onClose: () => void;
}) {
  if (inline)
    return isOpen ? (
      <div
        role="alert"
        className="flex w-full items-center justify-between gap-3 rounded-md bg-red-50 p-3 text-sm text-red-800"
      >
        <span className="min-w-0 break-words">{bodyText}</span>
        <button
          type="button"
          className="shrink-0 font-semibold underline"
          onClick={onClose}
        >
          Dismiss
        </button>
      </div>
    ) : null;
  return (
    <>
      <Modal
        backdrop="blur"
        isOpen={isOpen}
        onClose={onClose}
        classNames={{
          // Updated modal styles
          wrapper: "shadow-neo",
          base: "border-2 border-black rounded-md",
          backdrop: "bg-black/20 backdrop-blur-xs",
          header: "border-b-2 border-black bg-white rounded-t-md text-black",
          body: "py-6 bg-white rounded-b-md",
          closeButton:
            "hover:bg-gray-200 active:bg-gray-300 rounded-md text-black",
        }}
        isDismissable={true}
        scrollBehavior={"normal"}
        placement={"center"}
        size="2xl"
      >
        <ModalContent>
          {/* Updated text color */}
          <ModalHeader className="flex items-center justify-center text-black">
            <XCircleIcon className="h-6 w-6 text-red-500" />
            <div className="ml-2">Error</div>
          </ModalHeader>
          {/* Updated text color */}
          <ModalBody className="flex flex-col overflow-hidden text-black">
            <div className="flex items-center justify-center">{bodyText}</div>
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
}
