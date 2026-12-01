// Wedge agency contacts — REVIEW STATUS: PENDING ATTORNEY REVIEW.
// These are where "unknown" answers send the user. Category-specific contacts
// win over the state default (category null) in the store lookup. Verified
// against the agencies' own pages on 2026-11-07 (MT, WY, NV on 2026-11-30).

import type { AgencyContact } from "../schema";

export const wedgeAgencyContacts: AgencyContact[] = [
  {
    state: "WA",
    category: null,
    agency_name:
      "Washington State Department of Agriculture — Food Safety Program",
    contact_url: "https://agr.wa.gov/departments/food-safety/food-safety",
    phone: "360-902-1876",
    email: "foodsafety@agr.wa.gov",
  },
  {
    state: "WA",
    category: "cottage_food",
    agency_name: "WSDA Cottage Food Program",
    contact_url:
      "https://agr.wa.gov/departments/food-safety/food-safety/cottage-food",
    phone: "360-902-1876",
    email: "cottagefoods@agr.wa.gov",
  },
  {
    state: "WA",
    category: "raw_milk",
    agency_name: "WSDA Food Safety Program — Dairy",
    contact_url: "https://agr.wa.gov/departments/food-safety/food-safety/dairy",
    phone: "360-902-1876",
    email: "dairy@agr.wa.gov",
  },
  {
    state: "WA",
    category: "eggs",
    agency_name: "WSDA Food Safety Program — Egg Handler Licensing",
    contact_url: "https://agr.wa.gov/departments/food-safety/food-safety/eggs",
    phone: "360-902-1876",
    email: "foodsafety@agr.wa.gov",
  },
  {
    state: "OR",
    category: null,
    agency_name: "Oregon Department of Agriculture — Food Safety Program",
    contact_url:
      "https://www.oregon.gov/oda/programs/FoodSafety/Pages/default.aspx",
    phone: null,
    email: null,
  },
  {
    state: "OR",
    category: "cottage_food",
    agency_name: "ODA Food Safety Program — Cottage Food Exemption",
    contact_url:
      "https://www.oregon.gov/oda/programs/FoodSafety/Pages/default.aspx",
    phone: null,
    email: null,
  },
  {
    state: "OR",
    category: "raw_milk",
    agency_name: "ODA Food Safety — Dairy Licensing",
    contact_url:
      "https://www.oregon.gov/oda/food-safety/fs-licensing/Pages/dairy.aspx",
    phone: null,
    email: null,
  },
  {
    state: "OR",
    category: "eggs",
    agency_name: "ODA Food Safety — Egg Handler Licensing",
    contact_url:
      "https://www.oregon.gov/oda/food-safety/fs-licensing/Pages/eggs.aspx",
    phone: null,
    email: null,
  },
  {
    state: "ID",
    category: null,
    agency_name: "Idaho State Department of Agriculture",
    contact_url: "https://agri.idaho.gov/",
    phone: null,
    email: null,
  },
  {
    state: "ID",
    category: "cottage_food",
    agency_name: "Central District Health — Food Establishments (cottage food)",
    contact_url: "https://cdh.idaho.gov/community-health/food-establishments",
    phone: null,
    email: null,
  },
  {
    state: "ID",
    category: "raw_milk",
    agency_name: "Idaho State Department of Agriculture — Raw Milk Program",
    contact_url: "https://agri.idaho.gov/animals/dairies-milk/raw-milk/",
    phone: null,
    email: null,
  },
  {
    state: "ID",
    category: "eggs",
    agency_name:
      "Idaho State Department of Agriculture — Egg Candlers & Distributors",
    contact_url:
      "https://agri.idaho.gov/animals/eggs-birds/egg-candlers-distributors/",
    phone: null,
    email: null,
  },
  {
    state: "MT",
    category: null,
    agency_name:
      "Montana DPHHS — Food & Consumer Safety (cottage food and farmers markets)",
    contact_url:
      "https://dphhs.mt.gov/PUBLICHEALTH/EHFS/cottagefoodfarmersmarkets",
    phone: null,
    email: null,
  },
  {
    state: "MT",
    category: "cottage_food",
    agency_name:
      "Montana DPHHS — Cottage Food Program (register with your county health authority)",
    contact_url:
      "https://dphhs.mt.gov/PUBLICHEALTH/EHFS/cottagefoodfarmersmarkets",
    phone: null,
    email: null,
  },
  {
    state: "MT",
    category: "raw_milk",
    agency_name: "Montana Department of Livestock — Milk and Egg Bureau",
    contact_url:
      "https://liv.mt.gov/Meat-Milk-Inspection/Milk-and-Egg-Bureau/FAQ",
    phone: "406-444-5202",
    email: "MMEIOffice@mt.gov",
  },
  {
    state: "MT",
    category: "eggs",
    agency_name: "Montana Department of Livestock — Egg Section",
    contact_url:
      "https://liv.mt.gov/Meat-Milk-Inspection/Milk-and-Egg-Bureau/Egg-Section",
    phone: "406-444-5202",
    email: "MMEIOffice@mt.gov",
  },
  {
    state: "WY",
    category: null,
    agency_name: "Wyoming Department of Agriculture — Consumer Health Services",
    contact_url: "https://agriculture.wy.gov/consumer-health-services",
    phone: null,
    email: null,
  },
  {
    state: "WY",
    category: "cottage_food",
    agency_name: "Wyoming Department of Agriculture — Wyoming Food Freedom Act",
    contact_url: "https://agriculture.wy.gov/consumer-health-services",
    phone: null,
    email: null,
  },
  {
    state: "WY",
    category: "raw_milk",
    agency_name:
      "Wyoming Department of Agriculture — Consumer Health Services (Food Freedom Act)",
    contact_url: "https://agriculture.wy.gov/consumer-health-services",
    phone: null,
    email: null,
  },
  {
    state: "WY",
    category: "eggs",
    agency_name:
      "Wyoming Department of Agriculture — Consumer Health Services (eggs)",
    contact_url: "https://agriculture.wy.gov/consumer-health-services",
    phone: null,
    email: null,
  },
  {
    state: "CA",
    category: null,
    agency_name:
      "California Department of Public Health — Food and Drug Branch",
    contact_url:
      "https://www.cdph.ca.gov/Programs/CEH/DFDCS/Pages/fdbFoodSafetyProgram.aspx",
    phone: null,
    email: null,
  },
  {
    state: "CA",
    category: "cottage_food",
    agency_name: "CDPH Food and Drug Branch — Cottage Food Operations",
    contact_url:
      "https://www.cdph.ca.gov/Programs/CEH/DFDCS/Pages/FDBPrograms/FoodSafetyProgram/CottageFoodOperations.aspx",
    phone: null,
    email: null,
  },
  {
    state: "CA",
    category: "raw_milk",
    agency_name: "CDFA — Milk and Dairy Food Safety (raw milk permits)",
    contact_url:
      "https://www.cdfa.ca.gov/ahfss/Milk_and_Dairy_Food_Safety/rawmilk.html",
    phone: null,
    email: null,
  },
  {
    state: "CA",
    category: "eggs",
    agency_name: "CDFA — Egg Safety and Quality Management (ESQM)",
    contact_url: "https://www.cdfa.ca.gov/AHFSS/MPES/esqm.html",
    phone: null,
    email: null,
  },
  {
    state: "NV",
    category: null,
    agency_name: "Nevada Department of Agriculture — Food Safety Program",
    contact_url: "https://agri.nv.gov/Animals/Food_Safety/Food_Safety_Program",
    phone: "775-684-5280",
    email: null,
  },
  {
    state: "NV",
    category: "cottage_food",
    agency_name:
      "Local health authority (Southern Nevada Health District in Clark County) — Cottage Food Registration; moves to NDA on 2027-07-01",
    contact_url:
      "https://www.southernnevadahealthdistrict.org/permits-and-regulations/cottage-food-operations/cottage-food-faq",
    phone: null,
    email: null,
  },
  {
    state: "NV",
    category: "raw_milk",
    agency_name:
      "Nevada Department of Agriculture — Food Safety Program (certified raw milk is certified by the county milk commission)",
    contact_url: "https://agri.nv.gov/Animals/Food_Safety/Food_Safety_Program",
    phone: "775-684-5280",
    email: null,
  },
  {
    state: "NV",
    category: "eggs",
    agency_name:
      "Nevada Department of Agriculture — Producer Certification (eggs)",
    contact_url: "https://agri.nv.gov/Producer_certificate",
    phone: "775-353-3744",
    email: null,
  },
  {
    state: "TX",
    category: null,
    agency_name: "Texas Department of State Health Services — Foods Unit",
    contact_url: "https://www.dshs.texas.gov/foodestablishments",
    phone: null,
    email: null,
  },
  {
    state: "TX",
    category: "cottage_food",
    agency_name: "DSHS — Texas Cottage Food Production",
    contact_url:
      "https://www.dshs.texas.gov/retail-food-establishments/texas-cottage-food-production",
    phone: null,
    email: null,
  },
  {
    state: "TX",
    category: "raw_milk",
    agency_name: "DSHS — Milk and Dairy Unit (Grade A Raw for Retail permits)",
    contact_url: "https://www.dshs.texas.gov/milk-dairy-unit",
    phone: null,
    email: null,
  },
  {
    state: "TX",
    category: "eggs",
    agency_name: "Texas Department of Agriculture — Egg Quality Program",
    contact_url:
      "https://texasagriculture.gov/Regulatory-Programs/Egg-Quality-Program",
    phone: null,
    email: null,
  },
  {
    state: "NY",
    category: null,
    agency_name:
      "New York State Department of Agriculture & Markets — Division of Food Safety & Inspection",
    contact_url: "https://agriculture.ny.gov/food-safety",
    phone: null,
    email: null,
  },
  {
    state: "NY",
    category: "cottage_food",
    agency_name: "NYS Ag & Markets — Home Processor Exemption",
    contact_url: "https://agriculture.ny.gov/food-safety/home-processing",
    phone: null,
    email: null,
  },
  {
    state: "NY",
    category: "raw_milk",
    agency_name: "NYS Ag & Markets — Raw Milk Sales (permit program)",
    contact_url: "https://agriculture.ny.gov/raw-milk-sales-regulations",
    phone: null,
    email: null,
  },
  {
    state: "NY",
    category: "eggs",
    agency_name: "NYS Ag & Markets — Shell Egg Labeling",
    contact_url:
      "https://agriculture.ny.gov/system/files/documents/2026/05/shelleggs_regulationsandlabelingrequirements.pdf",
    phone: null,
    email: null,
  },
  {
    state: "PA",
    category: null,
    agency_name:
      "Pennsylvania Department of Agriculture — Bureau of Food Safety & Laboratory Services",
    contact_url: "https://www.pa.gov/agencies/pda/food/food-safety",
    phone: null,
    email: null,
  },
  {
    state: "PA",
    category: "cottage_food",
    agency_name: "PDA — Limited Food Establishment Registration",
    contact_url:
      "https://www.pa.gov/content/dam/copapwp-pagov/en/pda/documents/consumer_protection/foodsafety/documents/limited%20food%20establishment%20application%20packet.pdf",
    phone: null,
    email: null,
  },
  {
    state: "PA",
    category: "raw_milk",
    agency_name: "PDA — Dairy & Dairy Product Manufacturing (raw milk permits)",
    contact_url:
      "https://www.pa.gov/agencies/pda/food/food-safety/dairy-and-dairy-product-manufacturing",
    phone: null,
    email: null,
  },
  {
    state: "PA",
    category: "eggs",
    agency_name: "PDA — Eggs from Small Flock Producers",
    contact_url:
      "https://www.pa.gov/content/dam/copapwp-pagov/en/pda/documents/consumer_protection/foodsafety/eggs/documents/eggs%20from%20small%20flock%20producers.pdf",
    phone: null,
    email: null,
  },
];
