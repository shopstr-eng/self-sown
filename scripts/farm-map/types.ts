import type {
  FarmMapKind,
  FarmMapLocationType,
  FarmMapProduct,
} from "@self-sown/domain";

export type SeedLocation = {
  name: string;
  locationType: FarmMapLocationType;
  address: string | null;
  city: string | null;
  region: string | null;
  lat: number | null;
  lng: number | null;
  schedule: string | null;
  source: string;
};

export type SeedListing = {
  source: string;
  sourceRecordId: string;
  sourceUrl: string | null;
  name: string;
  kind: FarmMapKind;
  products: FarmMapProduct[];
  rawMilk: boolean;
  regenerative: boolean;
  rawmiListed: boolean;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string;
  lat: number | null;
  lng: number | null;
  locations: SeedLocation[];
  hidden: boolean;
};

export type SeedDataset = {
  generatedAt: string;
  listings: SeedListing[];
  report: Record<string, unknown>;
};
