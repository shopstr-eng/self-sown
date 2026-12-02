import sharp from "sharp";

// Reuse the actual brand mark rather than generating a replacement logo.
const logo = await sharp("public/self-sown-mark.png")
  .resize(310, 310)
  .toBuffer();
const wordmark = Buffer.from(
  `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
    <text x="465" y="345" font-family="DejaVu Sans, sans-serif" font-size="100" font-weight="bold" letter-spacing="-4" fill="#171717">Self-sown</text>
  </svg>`
);
await sharp({
  create: { width: 1200, height: 630, channels: 3, background: "#FAF9F6" },
})
  .composite([
    { input: logo, left: 120, top: 160 },
    { input: wordmark, left: 0, top: 0 },
  ])
  .png({ compressionLevel: 9 })
  .toFile("public/og-preview.png");
