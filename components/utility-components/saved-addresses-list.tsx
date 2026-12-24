import { useState } from "react";
import { Button } from "@heroui/react";
import { MinusCircleIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import { SavedAddress } from "@/utils/types/types";
import ConfirmationModal from "./confirmation-modal";

interface SavedAddressesListProps {
  addresses: SavedAddress[];
  onEdit: (address: SavedAddress) => void;
  onDelete: (id: string) => void;
}

export default function SavedAddressesList({
  addresses,
  onEdit,
  onDelete,
}: SavedAddressesListProps) {
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [addressToDelete, setAddressToDelete] = useState<SavedAddress | null>(
    null
  );

  const handleDeleteClick = (addr: SavedAddress) => {
    setAddressToDelete(addr);
    setDeleteConfirmOpen(true);
  };

  const handleConfirmDelete = () => {
    if (addressToDelete) {
      onDelete(addressToDelete.id);
      setDeleteConfirmOpen(false);
      setAddressToDelete(null);
    }
  };

  if (addresses.length === 0) {
    return (
      <p className="text-center text-gray-500">
        No saved addresses yet. Add one during checkout!
      </p>
    );
  }

  return (
    <>
      <div className="space-y-3">
        {addresses.map((addr) => (
          <div
            key={addr.id}
            className="relative flex items-center justify-between border-b border-gray-200 p-3 focus-within:bg-gray-50 hover:bg-gray-50 active:bg-yellow-50"
          >
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <h4 className="font-semibold text-black">{addr.label}</h4>
                {addr.isDefault && (
                  <span className="text-xs text-gray-600">Default</span>
                )}
              </div>
              <p className="mt-1 text-sm text-gray-600">{addr.name}</p>
              <p className="text-sm text-gray-600">
                {addr.address}
                {addr.unit ? `, ${addr.unit}` : ""}
              </p>
              <p className="text-sm text-gray-600">
                {addr.city}, {addr.state} {addr.zip}
              </p>
              <p className="text-sm text-gray-600">{addr.country}</p>
            </div>
            <div className="ml-3 flex gap-2">
              <Button
                isIconOnly
                size="sm"
                variant="light"
                color="danger"
                className="relative z-10"
                aria-label={`Delete ${addr.label}`}
                onClick={() => handleDeleteClick(addr)}
              >
                <MinusCircleIcon className="h-4 w-4" />
              </Button>
              <button
                type="button"
                aria-label={`Edit ${addr.label}`}
                onClick={() => onEdit(addr)}
                className="cursor-pointer after:absolute after:inset-0"
              >
                <ChevronRightIcon className="size-5" />
              </button>
            </div>
          </div>
        ))}
      </div>

      <ConfirmationModal
        isOpen={deleteConfirmOpen}
        title="Delete Address"
        message={`Are you sure you want to delete "${addressToDelete?.label}"? This action cannot be undone.`}
        confirmText="Delete"
        cancelText="Cancel"
        isDangerous={true}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setDeleteConfirmOpen(false);
          setAddressToDelete(null);
        }}
      />
    </>
  );
}
