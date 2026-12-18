import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = "http://127.0.0.1:3210";
const plans = [
  ["MONTHLY", "Monthly", 149],
  ["YEARLY", "Yearly", 399], ["LIFETIME", "Lifetime", 799],
].map(([plan, title, amount]) => ({ plan, title, amount, currency: "INR" }));

test("guest sign-in, live pricing, cancellation, changed totals and retry after reload", async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(8000);
  const orders = [], verifications = [], errors = [];
  let mode = "cancel";
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const req = route.request();
    const url = new URL(req.url());
    const script = body => route.fulfill({ contentType: "application/javascript", body });
    if (url.hostname === "accounts.google.com") return script(`
      window.google = { accounts: { id: {
        initialize(options) { this.options = options },
        renderButton(container) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = "Test Google";
          button.onclick = () => this.options.callback({ credential: "test" });
          container.replaceChildren(button);
        }
      } } };
    `);
    if (url.hostname === "checkout.razorpay.com") return script(`
      window.Razorpay = class {
        constructor(options) { this.open = () => {
          window.checkouts = (window.checkouts || 0) + 1;
          if (options.order_id === "cancel") return options.modal.ondismiss();
          options.handler({ razorpay_order_id: options.order_id,
            razorpay_payment_id: "pay_test", razorpay_signature: "test" });
        }; }
      };
    `);
    const response = (data, status = 200) => route.fulfill({
      status, json: { success: status < 400, data },
      headers: { "Access-Control-Allow-Origin": base, "Access-Control-Allow-Headers": "Authorization, Content-Type" },
    });
    if (req.method() === "OPTIONS") return response(null);
    if (url.pathname.endsWith("/auth/google")) return response({
      token: "test", user: { id: "test", username: "test" },
    });
    if (url.pathname.endsWith("/subscriptions/plans")) return response([
      ...plans, { plan: "QUARTERLY", title: "Quarterly", amount: 249, currency: "INR" },
    ]);
    if (url.pathname.endsWith("/subscriptions/create-order")) {
      orders.push(req.postDataJSON());
      return response({ orderId: mode, keyId: "test", currency: "INR",
        amount: mode === "changed" ? 15000 : 14900, plan: "MONTHLY" }, 201);
    }
    if (url.pathname.endsWith("/subscriptions/verify")) {
      verifications.push(req.postDataJSON());
      return verifications.length === 1 ? response(null, 503) :
        response({ isPremium: true, currentPlan: "MONTHLY", premiumUntil: "2099-01-01" });
    }
    return url.origin === base ? route.continue() : route.abort();
  });

  await page.goto(base + "/premium");
  for (const plan of plans) await page.getByText("₹" + plan.amount, { exact: true }).waitFor();
  assert.equal(await page.locator("article").count(), 3);
  assert.equal(await page.getByText(/Quarterly|₹249/i).count(), 0);
  const choose = page.getByRole("button", { name: "Choose Monthly" });
  const navFits = () => page.locator("nav").evaluate(nav => nav.scrollWidth <= nav.clientWidth);
  assert.equal(await navFits(), true);
  await choose.click();
  await page.getByText("Test Google").click();
  await page.waitForURL("**/premium#plans");
  await page.getByRole("button", { name: "Account menu" }).waitFor();
  assert.equal(await navFits(), true);
  assert.equal(orders.length, 0);
  await choose.click();
  await page.getByText(/Checkout closed/).waitFor();
  assert.equal(verifications.length, 0);
  mode = "changed";
  await choose.click();
  await page.getByText(/Checkout could not finish/).waitFor();
  assert.equal(await page.evaluate(() => window.checkouts), 1);
  mode = "success";
  await choose.evaluate(button => { button.click(); button.click(); });
  await page.getByText(/couldn’t confirm/).waitFor();
  assert.equal(await page.evaluate(() => !!JSON.parse(localStorage.user).isPremium), false);
  await page.reload();
  await page.getByText("Retry verification", { exact: true }).click();
  await page.getByText(/Payment confirmed/).waitFor();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.user).isPremium), true);
  assert.deepEqual(orders, Array(3).fill({ plan: "MONTHLY" }));
  assert.equal(verifications.length, 2);
  assert.deepEqual(verifications[1], verifications[0]);
  assert.deepEqual(errors, []);
});
