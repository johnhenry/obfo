// Real inputs, real events, real realms, in Chromium, Firefox and WebKit.
import { test, expect } from "@playwright/test";

const mount = async (page, markup) => {
  await page.goto("/test/browser/fixture.html");
  await page.waitForSelector("html[data-ready=true]");
  await page.evaluate((html) => {
    document.getElementById("stage").innerHTML = html;
  }, markup);
};

const typed = `<form id="fo" data-obfo-container="{}">
  <input name="age" type="number" value="20">
  <input name="volume" type="range" value="30">
  <input name="subscribe" type="checkbox" checked>
  <input name="size" type="radio" value="s">
  <input name="size" type="radio" value="m" checked>
  <select name="tags" multiple><option selected>js</option><option>css</option><option selected>html</option></select>
  <input name="born" type="date" value="2000-01-01">
  <input name="at" type="time" value="10:30">
  <input name="avatar" type="file" multiple>
  <p data-obfo-value data-obfo-name="note">  Call   after <b>five</b>  </p>
  <button type="reset">Reset</button>
</form>`;

test('cast: "auto" reads real inputs, including chosen files', async ({ page }) => {
  await mount(page, typed);
  await page.setInputFiles("[name=avatar]", [
    { name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("a") },
    { name: "b.txt", mimeType: "text/plain", buffer: Buffer.from("bb") },
  ]);
  const value = await page.evaluate(() => {
    const v = lib.obfo(document.getElementById("fo"), { cast: "auto" });
    return { ...v, avatar: v.avatar.map((f) => [f.constructor.name, f.name, f.size]) };
  });
  expect(value).toEqual({
    age: 20,
    volume: 30,
    subscribe: true,
    size: "m",
    tags: ["js", "html"],
    born: "2000-01-01",
    at: "10:30",
    avatar: [["File", "a.txt", 1], ["File", "b.txt", 2]],
    note: "Call after five",
  });
});

test("observe reports real typing, clicks and resets", async ({ page }) => {
  await mount(page, typed);
  await page.evaluate(() => {
    lib.observe(document.getElementById("fo"), (value, event) => calls.push([value, event.type]), { cast: "auto" });
  });
  await page.fill("[name=age]", "21");
  await expect.poll(() => page.evaluate(() => calls.at(-1)?.[0].age)).toBe(21);

  // Leaving the field fires its own change (a separate edit); let it land.
  await page.locator("[name=age]").blur();
  await page.waitForTimeout(50);
  const before = await page.evaluate(() => calls.length);
  await page.click("[name=subscribe]"); // fires input and change: one call
  await expect.poll(() => page.evaluate(() => calls.at(-1)?.[0].subscribe)).toBe(false);
  await page.waitForTimeout(50);
  expect(await page.evaluate(() => calls.length)).toBe(before + 1);

  await page.check("[name=size][value=s]");
  await expect.poll(() => page.evaluate(() => calls.at(-1)?.[0].size)).toBe("s");

  await page.selectOption("[name=tags]", ["css"]);
  await expect.poll(() => page.evaluate(() => calls.at(-1)?.[0].tags)).toEqual(["css"]);

  await page.click("button[type=reset]");
  await expect
    .poll(() => page.evaluate(() => calls.at(-1)))
    .toEqual([
      expect.objectContaining({ age: 20, subscribe: true, size: "m", tags: ["js", "html"] }),
      "reset",
    ]);
});

test("fill writes real inputs, and a Date lands in date, time and datetime-local inputs", async ({ page }) => {
  await mount(page, `<form id="fo" data-obfo-container="{}">
    <input name="age" type="number"><input name="ok" type="checkbox">
    <input name="size" type="radio" value="s"><input name="size" type="radio" value="m">
    <select name="tags" multiple><option>js</option><option>css</option></select>
    <input name="d" type="date"><input name="t" type="time"><input name="l" type="datetime-local">
    <input name="f" type="file">
  </form>`);
  const value = await page.evaluate(() => {
    const form = document.getElementById("fo");
    lib.fill(form, {
      age: 36, ok: true, size: "m", tags: ["css"],
      d: new Date("2000-01-02"), t: new Date(2000, 0, 2, 9, 5), l: new Date(2000, 0, 2, 9, 5), f: ["ignored"],
    }, { cast: "auto" });
    return lib.obfo(form, { cast: "auto" });
  });
  expect(value).toEqual({ age: 36, ok: true, size: "m", tags: ["css"], d: "2000-01-02", t: "09:05", l: "2000-01-02T09:05", f: [] });
});

test("formFromObject round-trips JSON through real inputs", async ({ page }) => {
  await mount(page, "");
  const samples = [
    { title: "Notes", count: 3, done: false, tags: ["a", "b"], owner: null },
    { big: 1e21, small: 5e-7, negative: -1.5, zero: 0, text: "  padded  ", lines: "one\ntwo", html: "<b>x</b>" },
    [[1, [2]], { "": "empty key", "a b": true }],
  ];
  const results = await page.evaluate((values) => values.map((value) => {
    const form = lib.formFromObject(value);
    document.getElementById("stage").append(form);
    return lib.obfo(form);
  }), samples);
  expect(results).toEqual(samples);
});

test("a form in an iframe (another realm) reads, fills and observes from the parent page", async ({ page }) => {
  await mount(page, `<iframe id="frame" srcdoc='<form data-obfo-container="{}"><input name="a" value="1"><input name="n" type="number" value="2"><button>Go</button></form>'></iframe>`);
  await page.waitForFunction(() => document.getElementById("frame").contentDocument?.querySelector("form"));
  const result = await page.evaluate(async () => {
    const frame = document.getElementById("frame");
    const form = frame.contentDocument.querySelector("form");
    const read = lib.obfo(form, { cast: "auto" });
    const seen = [];
    lib.observe(form, (value, event) => seen.push([value, event instanceof frame.contentWindow.Event]), { cast: "auto" });
    lib.fill(form, { a: "x", n: 5 }, { cast: "auto", dispatch: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { read, seen };
  });
  expect(result).toEqual({ read: { a: "1", n: 2 }, seen: [[{ a: "x", n: 5 }, true]] });
});

test("fields named like form members do not break obfo, fill, observe or formFromObject", async ({ page }) => {
  await mount(page, "");
  const result = await page.evaluate(async () => {
    const names = ["children", "getAttribute", "hasAttribute", "append", "localName", "ownerDocument",
      "addEventListener", "removeEventListener", "dispatchEvent"];
    const out = [];
    for (const name of names) {
      const form = lib.formFromObject({ [name]: "v", z: "2" });
      document.getElementById("stage").replaceChildren(form);
      const read = lib.obfo(form);
      const seen = [];
      const stop = lib.observe(form, (value) => seen.push(value[name]));
      lib.fill(form, { [name]: "w" }, { dispatch: true });
      await new Promise((resolve) => setTimeout(resolve, 20));
      stop();
      out.push([name, read[name], read.z, seen]);
    }
    return out;
  });
  for (const [name, read, z, seen] of result) {
    expect([name, read, z, seen]).toEqual([name, "v", "2", ["w"]]);
  }
});

test("a date cast round-trips time and week inputs; a clamped write fires no events", async ({ page }) => {
  await mount(page, `<form id="fo" data-obfo-container="{}">
    <input name="t" type="time" data-obfo-cast="date">
    <input name="w" type="week" data-obfo-cast="date">
    <input name="r" type="range" max="10" value="10">
  </form>`);
  const result = await page.evaluate(() => {
    const form = document.getElementById("fo");
    const events = [];
    form.addEventListener("input", (event) => events.push(event.target.name));
    lib.fill(form, { t: new Date(1970, 0, 1, 10, 30), w: new Date("2027-01-01") });
    lib.fill(form, { r: 500 }, { dispatch: true });
    const first = lib.obfo(form);
    lib.fill(form, first);
    const second = lib.obfo(form);
    return { t: [second.t.getHours(), second.t.getMinutes()], w: second.w.toISOString().slice(0, 10), events };
  });
  // Where type="week" is unsupported it is a text field holding the ISO string.
  const week = await page.evaluate(() => document.querySelector("[name=w]").type === "week");
  expect(result).toEqual({ t: [10, 30], w: week ? "2026-12-28" : "2027-01-01", events: [] });
});

test('cast: "auto" reads, fills and observes a form-associated custom element', async ({ page }) => {
  await mount(page, "");
  const result = await page.evaluate(async () => {
    customElements.define("x-field", class extends HTMLElement {
      static formAssociated = true;
      #internals = this.attachInternals();
      #value = "a";
      get value() { return this.#value; }
      set value(value) { this.#value = String(value); this.#internals.setFormValue(this.#value); }
    });
    document.getElementById("stage").innerHTML = '<form data-obfo-container="{}"><x-field name="f"></x-field></form>';
    const form = document.querySelector("#stage form");
    const read = lib.obfo(form, { cast: "auto" });
    const seen = [];
    lib.observe(form, (value) => seen.push(value.f), { cast: "auto" });
    lib.fill(form, { f: "b" }, { cast: "auto", dispatch: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { read, seen };
  });
  expect(result).toEqual({ read: { f: "a" }, seen: ["b"] });
});

// The widgets issue #3 names, as published: @johnhenry/domkit is a dev
// dependency for this test only, served from node_modules.
test('cast: "auto" round-trips domkit\'s form-associated widgets', async ({ page }) => {
  await mount(page, "");
  const options = { cast: "auto" };
  const first = await page.evaluate(async (options) => {
    const domkit = "/node_modules/@johnhenry/domkit/src";
    await import(`${domkit}/code-editor/global.mjs`);
    await import(`${domkit}/infinite-combo-box/global.mjs`);
    await import(`${domkit}/stylable-select/global.mjs`);
    document.getElementById("stage").innerHTML = `<form data-obfo-container="{}">
      <code-editor name="code">let a = 1;</code-editor>
      <infinite-combo-box name="fruit" value="b">
        <option value="a">Apple</option><option value="b">Banana</option><option value="c">Cherry</option>
      </infinite-combo-box>
      <stylable-select name="size">
        <option value="s">S</option><option value="m" selected>M</option><option value="l">L</option>
      </stylable-select>
      <stylable-select name="tags" multiple>
        <div role="option" data-value="js" aria-selected="true">JS</div>
        <div role="option" data-value="css">CSS</div>
        <div role="option" data-value="html" aria-selected="true">HTML</div>
      </stylable-select>
    </form>`;
    const form = document.querySelector("#stage form");
    const read = lib.obfo(form, options);
    // Without "auto" the widgets are looked through, down to the unnamed
    // textarea and input that code-editor and infinite-combo-box render.
    let plain;
    try {
      plain = lib.obfo(form);
    } catch (error) {
      plain = error.message;
    }
    window.seen = [];
    lib.observe(form, (value) => window.seen.push(value), options);
    lib.fill(form, { code: "x = 2", fruit: "c", size: "l", tags: ["css"] }, { ...options, dispatch: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { read, plain, filled: lib.obfo(form, options), seen: window.seen.splice(0) };
  }, options);
  expect(first.read).toEqual({ code: "let a = 1;", fruit: "b", size: "m", tags: ["js", "html"] });
  expect(first.plain).toMatch(/^data-obfo-name is required for nested objects \(a <textarea>/);
  // A multiple selection is read but not written (README, Form-associated custom elements).
  const filled = { code: "x = 2", fruit: "c", size: "l", tags: ["js", "html"] };
  expect(first.filled).toEqual(filled);
  expect(first.seen).toEqual([filled]);

  // A real click and real typing reach observe through the widgets' own events.
  await page.locator("stylable-select[name=size] option[value=s]").click();
  await expect.poll(() => page.evaluate(() => window.seen.at(-1)?.size)).toBe("s");
  await page.locator("code-editor[name=code] textarea").focus();
  await page.keyboard.press("End");
  await page.keyboard.type(";");
  await expect.poll(() => page.evaluate(() => window.seen.at(-1)?.code)).toBe("x = 2;");
  expect(await page.evaluate((options) => lib.obfo(document.querySelector("#stage form"), options), options)).toEqual({
    ...filled,
    size: "s",
    code: "x = 2;",
  });
});
