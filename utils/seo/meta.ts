// Lightweight path -> title/description map for the SEO comparison/guide
// pages. Deliberately separate from the content modules: dynamic-meta-head
// ships in the client bundle of EVERY page, so it must not import the full
// page bodies. Titles/descriptions mirror the content modules (same
// convention as STATIC_PAGE_META vs PAGE_CONTENT).

export const SEO_PAGE_META: Record<
  string,
  { title: string; description: string }
> = {
  "/pricing": {
    title: "Self-sown Pricing: Free, Herd and Wrangler",
    description:
      "Compare US web plans, unlimited listings, card costs, the Herd trial and Wrangler self-hosting. See year-one and renewal costs for farm sellers.",
  },
  "/research/farm-ecommerce-cost-teardown-2026": {
    title: "Farm Ecommerce Costs in 2027: 12 Platforms Compared",
    description:
      "Compare setup, renewal, processor and buyer fees for 12 online stores at $25,000, $100,000 and $250,000 in annual sales.",
  },
  "/vs/castiron": {
    title: "Self-sown vs Castiron for Home Bakers",
    description:
      "Check Castiron availability, invoice migration and pickup options before moving a bakery menu to Self-sown.",
  },
  "/vs/homegrown": {
    title: "Self-sown vs Homegrown: Pickup Orders and Annual Costs",
    description:
      "Compare Homegrown annual and monthly rates with a Self-sown stall for a seasonal farm or local food business.",
  },
  "/alternatives/castiron": {
    title: "Four Castiron Alternatives for Local Food Sellers",
    description:
      "Compare Self-sown, Homegrown, Hotplate and Square for pickup, delivery and bakery drops. Move orders without losing track of deposits.",
  },
  "/best/cottage-bakery-sourdough-preorders": {
    title: "Sourdough Preorders: A Cottage Bakery Pickup Guide",
    description:
      "Plan a limited bread drop, set aside walk-up inventory and compare what customers pay for a $20 bread order.",
  },
  // Hubs
  "/vs": {
    title: "Honest Comparisons: Self-sown vs Shopify, Etsy, Barn2Door & More",
    description:
      "Head-to-head comparisons of Self-sown against Shopify, Etsy, Barn2Door, GrownBy, Locally Grown, Square Online, Local Line, GrazeCart, Facebook Marketplace, and BeefMaps — with real 2027 pricing and honest verdicts.",
  },
  "/alternatives": {
    title: "Alternatives to Shopify, Etsy, Barn2Door & More (2027)",
    description:
      "The best alternatives to the big e-commerce platforms for farm, food, and artisan sellers — real prices, honest tradeoffs, zero platform fees.",
  },
  "/best": {
    title: "Best Platforms for Selling Local Food & Artisan Goods (2027)",
    description:
      "Honest 'best of' guides for farmers, ranchers, homesteaders, and makers — the best online marketplace for each audience, with real prices and genuine runner-ups.",
  },
  "/vs/locally-grown": {
    title: "Self-sown vs Locally Grown: Who Pays the 3% Fee?",
    description:
      "Compare two $0/month farm stores. See who covers Locally Grown’s 3% fee on a $100 order and how Self-sown handles pickup payments.",
  },
  "/vs/grownby": {
    title: "Self-sown vs GrownBy Free: Farm Fees and Payouts",
    description:
      "Compare GrownBy’s 2% co-op fee with Self-sown’s 0% mandatory platform fee, see a $100 card payout and compare packing and pickup tools.",
  },
  "/best/free-farm-ecommerce-platform": {
    title: "Best Free Farm Ecommerce Platforms: Compare 3 Stores",
    description:
      "Compare Self-sown, GrownBy and Locally Grown for online farm orders. See who pays the fees on a $100 basket and which store fits market pickup.",
  },
  // vs pages
  "/vs/shopify": {
    title: "Self-sown vs Shopify: Honest Comparison for Farm & Food Sellers",
    description:
      "Shopify starts at $39/mo plus apps. Self-sown is free with zero platform fees. An honest comparison for farmers and food producers — including where Shopify wins.",
  },
  "/vs/etsy": {
    title: "Self-sown vs Etsy: Fees, Ownership & Honest Verdict (2027)",
    description:
      "Etsy takes $0.20 + 6.5% + processing on every sale, plus 12-15% on Offsite Ads. Self-sown charges nothing. An honest comparison for makers and food producers.",
  },
  "/vs/barn2door": {
    title: "Self-sown vs Barn2Door: Real Cost & Honest Comparison (2027)",
    description:
      "Barn2Door costs $99-299/mo plus a $399-599 setup fee. Self-sown is free with zero platform fees. An honest comparison for farms — including where Barn2Door wins.",
  },
  "/vs/square-online": {
    title: "Self-sown vs Square Online for Farm & Food Sellers (2027)",
    description:
      "Square Online's free plan takes 3.3% + 30c online; Self-sown is free with zero platform fees and direct payments. Honest comparison, including where Square wins.",
  },
  "/vs/local-line": {
    title: "Self-sown vs Local Line: Honest Comparison for Farms (2027)",
    description:
      "Local Line Core normally starts at $87/mo billed annually plus processing. Self-sown is free with zero platform fees. Honest comparison — including where Local Line wins for food hubs.",
  },
  "/vs/grazecart": {
    title: "Self-sown vs GrazeCart for Ranches: Honest Comparison (2027)",
    description:
      "GrazeCart starts at $89/mo for sell-by-weight meat e-commerce. Self-sown is free with zero platform fees. Honest comparison for ranches — including where GrazeCart wins.",
  },
  "/vs/facebook-marketplace": {
    title: "Self-sown vs Facebook Marketplace for Local Food (2027)",
    description:
      "Facebook Marketplace is free for local pickup but has no store, no brand, and moderation bots that flag jam. Honest comparison with Self-sown.",
  },
  "/vs/beefmaps": {
    title: "Self-sown vs BeefMaps: Directory vs Store for Beef Ranches (2027)",
    description:
      "BeefMaps is a rancher-direct beef discovery directory; Self-sown is the free store where the sale actually happens. Honest comparison — and why you probably want both.",
  },
  // alternatives pages
  "/alternatives/shopify": {
    title: "5 Best Shopify Alternatives for Farm & Food Sellers (2027)",
    description:
      "Shopify's $39/mo plus apps is overkill for selling local food. The best Shopify alternatives for farmers, ranchers, and makers — honestly compared.",
  },
  "/alternatives/etsy": {
    title: "5 Best Etsy Alternatives: Keep Your Customer List (2027)",
    description:
      "Etsy's stacked fees pass 10% and the customer belongs to Etsy. The best Etsy alternatives for soap, candle, fiber, and food sellers — honestly compared.",
  },
  "/alternatives/barn2door": {
    title: "Barn2Door Alternatives & Competitors for Farms (2027)",
    description:
      "Barn2Door alternatives and competitors: a free Self-sown stall, Square, Local Line, GrazeCart and Shopify. Costs checked January 1, 2027.",
  },
  "/alternatives/square-online": {
    title: "5 Best Square Online Alternatives for Local Sellers (2027)",
    description:
      "Square Online is a fine free checkout but a generic store. The best Square Online alternatives for farm, food, and artisan sellers — honestly compared.",
  },
  "/alternatives/local-line": {
    title: "5 Best Local Line Alternatives for Farms (2027)",
    description:
      "Local Line Core normally starts at $1,044/yr billed annually. The best Local Line alternatives for farms and food hubs — from free to full-service — honestly compared.",
  },
  "/alternatives/grazecart": {
    title: "GrazeCart Alternatives for Meat & Ranch Sales (2027)",
    description:
      "GrazeCart alternatives for ranches: a free Self-sown stall, Barn2Door, BeefMaps, Shopify and Square. GrazeCart Starter is $89/mo, checked January 1, 2027.",
  },
  "/alternatives/facebook-marketplace": {
    title: "5 Best Facebook Marketplace Alternatives for Local Food (2027)",
    description:
      "Facebook Marketplace is free but it's a feed, not a store. The best alternatives for farm & food sellers who want real storefronts — honestly compared.",
  },
  "/alternatives/beefmaps": {
    title: "5 Best BeefMaps Alternatives: Beef Directories & Stores (2027)",
    description:
      "BeefMaps is great for beef discovery but it's a directory, not a store. The best BeefMaps alternatives — including the store your listing should point to.",
  },
  // guides
  "/best/online-marketplace-for-farmers": {
    title: "Best Online Marketplaces for Local Farms (2027)",
    description:
      "Best online marketplaces for local farms in 2027: a free Self-sown stall, plus Barn2Door, Local Line, Square and GrazeCart, with real prices.",
  },
  "/best/ecommerce-platform-for-homesteaders": {
    title: "Best E-commerce Platform for Homesteaders: 5 Picks (2027)",
    description:
      "Homesteads sell a bit of everything — eggs, soap, seedlings, preserves. The best e-commerce platforms for homesteaders in 2027, honestly compared with real prices.",
  },
  "/best/platform-for-beef-ranches": {
    title: "Best Platform for Beef Ranches Selling Direct: 5 Picks (2027)",
    description:
      "The best platforms for ranches selling beef direct in 2027 — GrazeCart, Self-sown, BeefMaps, Barn2Door, Square. Real prices, honest tradeoffs.",
  },
  "/best/online-store-for-farmers-market-vendors": {
    title: "Best Online Store for Farmers Market Vendors: 5 Picks (2027)",
    description:
      "Pre-orders, market pickup, and the booth-to-online loop. The best online stores for farmers market vendors in 2027 — real prices, honest tradeoffs.",
  },
  "/best/platform-for-selling-honey-preserves": {
    title: "Best Platform for Selling Honey & Preserves Online (2027)",
    description:
      "Honey and jam ship well and keep forever — but platform fees sting on small jars. The best platforms for selling honey & preserves in 2027, honestly compared.",
  },
  "/best/ecommerce-for-raw-milk-dairies": {
    title: "Best E-commerce for Raw Milk Dairies: 5 Honest Picks (2027)",
    description:
      "Raw milk dairies get deplatformed by mainstream e-commerce. The best options in 2027 — starting with the ones that won't freeze your account. Honest comparison.",
  },
  "/best/marketplace-for-handmade-soap-candles": {
    title: "Best Marketplace for Handmade Soap & Candles: 5 Picks (2027)",
    description:
      "Etsy owns handmade search traffic — and takes 10%+ for it. The best marketplaces for soap & candle makers in 2027, honestly ranked.",
  },
  "/best/platform-for-selling-eggs-produce": {
    title: "Sell Eggs Online: Free Stall for Eggs & Produce",
    description:
      "Sell eggs online from a free stall for local pickup. Compare Self-sown, Square, Facebook, Local Line and Barn2Door for eggs and produce.",
  },
  "/best/marketplace-for-wool-fiber": {
    title: "Sell Wool & Fiber Online: 5 Marketplaces (2027)",
    description:
      "Sell wool and fiber online from a free stall in your farm's style, or use Etsy when you need marketplace search. Five options compared, with fees.",
  },
  "/best/online-store-for-flower-farms": {
    title: "Best Online Store for Flower Farms: 5 Honest Picks (2027)",
    description:
      "Bouquet subscriptions, wedding inquiries, market pre-orders — the best online stores for flower farms in 2027, honestly compared with real prices.",
  },
};
