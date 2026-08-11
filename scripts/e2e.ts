/**
 * Browser e2e against npm run dev:all (vite :5173 + socket :3001).
 */
import { chromium, type Page } from 'playwright'

const BASE = process.env.E2E_BASE ?? 'http://localhost:5173'

async function dismissTour(page: Page) {
  const skip = page.getByRole('button', { name: 'Skip' })
  if (await skip.isVisible().catch(() => false)) {
    await skip.click()
  }
}

async function setRounds(page: Page, n: string) {
  const rounds = page.getByLabel('Rounds')
  await rounds.waitFor({ timeout: 5_000 })
  await rounds.fill(n)
}

async function soloSaveLibrary(page: Page) {
  await page.goto(BASE)
  await dismissTour(page)

  await setRounds(page, '3')
  await page.getByRole('button', { name: 'Start' }).click()
  await page.getByRole('button', { name: 'Finish with this order' }).click()
  await page.getByText(/finished/i).first().waitFor({ timeout: 10_000 })

  await page.getByTestId('debrief-screen').waitFor({ timeout: 15_000 })
  await page.getByTestId('debrief-benchmark-figure').waitFor()
  for (const tab of ['summary', 'flow', 'costs', 'operations', 'data'] as const) {
    await page.getByTestId(`debrief-tab-${tab}`).click()
    await page.getByTestId(`debrief-panel-${tab}`).waitFor()
  }
  console.log('ok: debrief tabs + benchmark')

  await page.getByRole('button', { name: 'Save run' }).click()
  await page.getByText(/Saved to library/i).waitFor()

  await page.getByRole('button', { name: 'End' }).click()
  await page.getByRole('button', { name: 'End run' }).click()
  await page.getByRole('heading', { name: 'Library' }).waitFor()
  await page.getByRole('button', { name: 'Open' }).first().click()
  await page.getByRole('button', { name: 'Back' }).waitFor()
  await page.getByTestId('debrief-screen').waitFor()
  await page.getByText(/play · saved|session · saved|cost/i).first().waitFor()
  console.log('ok: solo save → library reload')
}

async function capacityStressFinite(page: Page) {
  await page.goto(BASE)
  await dismissTour(page)
  await page.getByRole('button', { name: 'Capacity stress' }).click()
  await setRounds(page, '5')
  await page.getByRole('button', { name: 'Start' }).click()
  await page.getByRole('button', { name: 'Finish with this order' }).click()
  await page.getByText(/finished/i).first().waitFor({ timeout: 15_000 })
  const body = await page.locator('main').innerText()
  if (!/finished/i.test(body)) throw new Error('capacity stress did not finish')
  if (/Infinity|NaN/.test(body)) {
    throw new Error('capacity stress produced non-finite cost display')
  }
  console.log('ok: capacity stress finished with finite display')
}

async function passAroundMobile(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(BASE)
  await dismissTour(page)
  await page.getByRole('button', { name: 'Multiplayer' }).click()
  await page.getByText('Human seats').waitFor()
  const wholesaler = page.locator('label.seat-check', { hasText: 'Wholesaler' })
  const box = wholesaler.locator('input[type=checkbox]')
  if (!(await box.isChecked())) await box.check()
  await setRounds(page, '3')
  await page.getByRole('button', { name: 'Start session' }).click()

  const dialog = page.getByRole('dialog').filter({ hasText: /Pass to/i })
  await dialog.waitFor({ timeout: 10_000 })
  const statsVisible = await page.locator('.stats .stat-value').first().isVisible().catch(() => false)
  if (statsVisible) {
    throw new Error('pass interstitial should hide prior seat stats')
  }
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.locator('.stats .stat-value').first().waitFor()
  console.log('ok: mobile pass-around hides stats until Continue')
}

async function darkModePersists(page: Page) {
  await page.goto(BASE)
  await dismissTour(page)
  await page.getByTestId('theme-toggle').click()
  await page.waitForFunction(
    () => document.documentElement.getAttribute('data-theme') === 'dark',
  )
  await page.reload()
  await page.waitForFunction(
    () => document.documentElement.getAttribute('data-theme') === 'dark',
  )
  console.log('ok: dark mode persists across reload')
  // restore light for later tests
  await page.getByTestId('theme-toggle').click()
}

async function onlineHostControlsAndTimer() {
  const browser = await chromium.launch()
  const host = await (await browser.newContext()).newPage()
  const guest = await (await browser.newContext()).newPage()

  await host.goto(BASE)
  await guest.goto(BASE)
  await dismissTour(host)
  await dismissTour(guest)

  await host.getByRole('button', { name: 'Online' }).click()
  await host.getByText('Human seats').waitFor()
  const wholesaler = host.locator('label.seat-check', { hasText: 'Wholesaler' })
  const box = wholesaler.locator('input[type=checkbox]')
  if (!(await box.isChecked())) await box.check()

  await host.getByRole('button', { name: 'Enter online' }).click()
  await host.getByText(/Connected|Connecting/i).first().waitFor({ timeout: 10_000 })
  await host.getByLabel('Your name').fill('Ada')
  await host.getByRole('button', { name: 'Create room' }).click()
  await host.getByText(/Share code/i).waitFor({ timeout: 10_000 })
  const code = (
    await host.locator('.lede strong, .conn-chip strong').first().textContent()
  )?.trim()
  if (!code || code.length < 4) throw new Error(`bad room code: ${code}`)

  await guest.getByRole('button', { name: 'Online' }).click()
  await guest.getByRole('button', { name: 'Enter online' }).click()
  await guest.getByLabel('Your name').fill('Ben')
  await guest.getByLabel('Room code').fill(code)
  await guest.getByRole('button', { name: 'Join room' }).click()
  await guest.getByText(new RegExp(code)).first().waitFor({ timeout: 10_000 })

  // Host changes rounds + order delay; guest sees update in read-only summary
  await host.getByTestId('host-console').waitFor()
  const rounds = host.getByLabel('Rounds')
  await rounds.fill('8')
  await host.getByLabel('Order delay').fill('3')
  await guest.getByTestId('host-console-readonly').waitFor({ timeout: 10_000 })
  await guest.waitForFunction(
    () => {
      const t = document.querySelector('[data-testid="host-console-readonly"]')?.textContent ?? ''
      return /Rounds\s+8/.test(t) && /order delay\s+3/i.test(t)
    },
    undefined,
    { timeout: 10_000 },
  )
  console.log('ok: host config update visible to guest')

  const claim = guest.getByRole('button', { name: 'Claim' })
  await claim.first().waitFor({ timeout: 10_000 })
  await claim.first().click()

  // Short turn timer for auto-advance
  await host.getByLabel('Turn timer (sec)').first().fill('2')

  await host.getByRole('button', { name: 'Start game' }).click()
  await host.getByText(/Week/i).first().waitFor({ timeout: 10_000 })
  await guest.getByText(/Week/i).first().waitFor({ timeout: 10_000 })

  // Wait for timer auto-advance without submitting
  await host.waitForFunction(() => {
    const t = document.querySelector('.week')?.textContent ?? ''
    return /Week\s+[1-9]/.test(t) || /finished/i.test(t)
  }, undefined, { timeout: 15_000 })
  console.log('ok: turn timer auto-advanced')

  await browser.close()
}

async function onlineTwoBrowsers() {
  const browser = await chromium.launch()
  const host = await (await browser.newContext()).newPage()
  const guest = await (await browser.newContext()).newPage()

  await host.goto(BASE)
  await guest.goto(BASE)
  await dismissTour(host)
  await dismissTour(guest)

  await host.getByRole('button', { name: 'Online' }).click()
  await host.getByText('Human seats').waitFor()
  const wholesaler = host.locator('label.seat-check', { hasText: 'Wholesaler' })
  const box = wholesaler.locator('input[type=checkbox]')
  if (!(await box.isChecked())) await box.check()

  await host.getByRole('button', { name: 'Enter online' }).click()
  await host.getByText(/Connected|Connecting/i).first().waitFor({ timeout: 10_000 })
  await host.getByLabel('Your name').fill('Ada')
  await host.getByRole('button', { name: 'Create room' }).click()
  await host.getByText(/Share code/i).waitFor({ timeout: 10_000 })
  const code = (
    await host.locator('.lede strong, .conn-chip strong').first().textContent()
  )?.trim()
  if (!code || code.length < 4) throw new Error(`bad room code: ${code}`)
  console.log('room code', code)

  await guest.getByRole('button', { name: 'Online' }).click()
  await guest.getByRole('button', { name: 'Enter online' }).click()
  await guest.getByLabel('Your name').fill('Ben')
  await guest.getByLabel('Room code').fill(code)
  await guest.getByRole('button', { name: 'Join room' }).click()
  await guest.getByText(new RegExp(code)).first().waitFor({ timeout: 10_000 })

  const claim = guest.getByRole('button', { name: 'Claim' })
  await claim.first().waitFor({ timeout: 10_000 })
  await claim.first().click()

  await host.getByRole('button', { name: 'Start game' }).click()
  await host.getByText(/Week/i).first().waitFor({ timeout: 10_000 })
  await guest.getByText(/Week/i).first().waitFor({ timeout: 10_000 })

  await host.getByRole('button', { name: /Submit order/i }).click()
  await guest.getByRole('button', { name: /Submit order/i }).click()

  await host.waitForFunction(() => {
    const t = document.querySelector('.week')?.textContent ?? ''
    return /Week\s+[1-9]/.test(t) || /finished/i.test(t)
  }, undefined, { timeout: 15_000 })

  const hostWeek = await host.locator('.week').first().textContent()
  console.log('ok: online two-browser', { code, hostWeek })
  await browser.close()
}

async function onboardingSticky(page: Page) {
  await page.goto(BASE)
  const skip = page.getByRole('button', { name: 'Skip' })
  if (await skip.isVisible().catch(() => false)) {
    await skip.click()
  }
  await page.reload()
  await page.getByRole('button', { name: 'Replay tour' }).waitFor()
  const stillOpen = await page
    .getByRole('heading', { name: 'Pick a mode' })
    .isVisible()
    .catch(() => false)
  if (stillOpen) throw new Error('onboarding reappeared after skip')
  console.log('ok: onboarding dismiss sticks')
}

async function compareSavedRuns(page: Page) {
  await page.setViewportSize({ width: 1280, height: 800 })
  // passAroundMobile left a session in progress — end it to reach setup.
  await page.getByRole('button', { name: 'End' }).click()
  await page.getByRole('button', { name: 'End run' }).click()
  await page.getByRole('button', { name: 'Start' }).waitFor()

  // soloSaveLibrary already saved one run; save a second quick one.
  await page.getByRole('button', { name: /Solo/ }).click()
  await page.getByRole('button', { name: 'Start' }).click()
  await page.getByRole('button', { name: 'Finish with this order' }).click()
  await page.getByTestId('debrief-screen').waitFor({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Save run' }).click()
  await page.getByRole('button', { name: 'End' }).click()
  await page.getByRole('button', { name: 'End run' }).click()
  await page.getByRole('heading', { name: 'Library' }).waitFor()

  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  const checks = page.locator('.run-list input[type=checkbox]')
  await checks.nth(0).check()
  await checks.nth(1).check()
  await page.getByRole('button', { name: 'Compare selected (2/2)' }).click()
  await page.getByText('Saved run comparison').waitFor()
  await page.getByText('Head-to-head').waitFor()
  await page.getByText('Bullwhip by stage').waitFor()
  await page.getByRole('button', { name: 'Back' }).click()
  await page.getByRole('heading', { name: 'Library' }).waitFor()
  console.log('ok: compare saved runs')
}

async function main() {
  const health = await fetch('http://localhost:3001/health').then((r) => r.json())
  if (!health.ok) throw new Error('server health failed')
  console.log('ok: server health')

  const browser = await chromium.launch()
  const page = await browser.newPage()

  await onboardingSticky(page)
  await darkModePersists(page)
  await soloSaveLibrary(page)
  await capacityStressFinite(page)
  await passAroundMobile(page)
  await compareSavedRuns(page)
  await browser.close()

  await onlineTwoBrowsers()
  await onlineHostControlsAndTimer()
  console.log(JSON.stringify({ ok: true, e2e: true }, null, 2))
}

main().catch((err) => {
  console.error('E2E failed', err)
  process.exit(1)
})
