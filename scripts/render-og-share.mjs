/**
 * Render scripts/og-share.html to public/og-share.jpg (1200x630).
 * A raster file is required: most link previews do not support SVG.
 */
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await page.goto(new URL('./og-share.html', import.meta.url).href, { waitUntil: 'networkidle' })
  const fontsLoaded = await page.evaluate(async () => {
    await document.fonts.ready
    return [...document.fonts].filter((font) => font.status === 'loaded').length >= 2
  })
  if (!fontsLoaded) throw new Error('Brand fonts did not load; check the network and retry.')
  await page.screenshot({
    path: fileURLToPath(new URL('../public/og-share.jpg', import.meta.url)),
    type: 'jpeg',
    quality: 90,
  })
} finally {
  await browser.close()
}
