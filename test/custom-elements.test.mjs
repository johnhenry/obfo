// Form-associated custom elements are fields when read with cast "auto".
import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { obfo, fill } from "@johnhenry/obfo";

const mount = (markup) => {
  const window = new Window();
  const { document, HTMLElement, customElements } = window;
  customElements.define(
    "x-field",
    class extends HTMLElement {
      static formAssociated = true;
      #value;
      get value() {
        return this.#value ?? this.getAttribute("value") ?? "";
      }
      set value(value) {
        this.#value = String(value);
      }
    }
  );
  customElements.define(
    "x-switch",
    class extends HTMLElement {
      static formAssociated = true;
      value = "on";
      checked = false;
    }
  );
  customElements.define(
    "x-multi",
    class extends HTMLElement {
      static formAssociated = true;
      type = "select-multiple";
      get selectedOptions() {
        return [...this.querySelectorAll("[aria-selected=true]")];
      }
      get value() {
        return this.selectedOptions[0]?.getAttribute("value") ?? "";
      }
      set value(value) {
        throw new Error("must not be written");
      }
    }
  );
  // Like domkit's <stylable-select multiple>: `values` sets the whole selection.
  customElements.define(
    "x-values",
    class extends customElements.get("x-multi") {
      get values() {
        return this.selectedOptions.map((option) => option.getAttribute("value"));
      }
      set values(values) {
        const wanted = new Set(Array.from(values, String));
        for (const option of this.children) {
          option.setAttribute("aria-selected", String(wanted.has(option.getAttribute("value"))));
        }
      }
    }
  );
  customElements.define("x-wrapper", class extends HTMLElement {});
  document.body.innerHTML = markup;
  return document.body.firstElementChild;
};

const markup = `<form data-obfo-container="{}">
  <x-field name="code" value="a"></x-field>
  <x-switch data-obfo-name="on"></x-switch>
  <x-multi name="tags"><div aria-selected="true" value="js"></div><div aria-selected="false" value="css"></div><div aria-selected="true" value="html"></div></x-multi>
  <x-wrapper name="w"><input name="inner" value="1"></x-wrapper>
  <x-field><input name="unnamed" value="2"></x-field>
</form>`;

test('cast "auto" reads and fills form-associated custom elements', () => {
  const form = mount(markup);
  const options = { cast: "auto" };
  assert.deepEqual(obfo(form, options), {
    code: "a",
    on: false,
    tags: ["js", "html"],
    inner: "1",
    unnamed: "2",
  });
  fill(form, { code: "b", on: true, tags: ["css"] }, options);
  assert.deepEqual(obfo(form, options), {
    code: "b",
    on: true,
    tags: ["js", "html"], // a multiple selection without `values` is not written
    inner: "1",
    unnamed: "2",
  });
});

test('data-obfo-cast="auto" opts one element in; without "auto" nothing changes', () => {
  const form = mount(markup);
  assert.deepEqual(obfo(form), { inner: "1", unnamed: "2" });
  form.querySelector("x-field").setAttribute("data-obfo-cast", "auto");
  assert.deepEqual(obfo(form), { code: "a", inner: "1", unnamed: "2" });
  fill(form, { code: "c" });
  assert.equal(obfo(form).code, "c");
});

test("a multiple selection is written through an array property named values", () => {
  const form = mount(`<form data-obfo-container="{}">
    <x-values name="tags"><div aria-selected="true" value="js"></div><div value="css"></div><div value="1"></div></x-values>
  </form>`);
  let changes = 0;
  form.addEventListener("change", () => changes++);
  const write = (tags) => {
    fill(form, { tags }, { cast: "auto", dispatch: true });
    return obfo(form, { cast: "auto" }).tags;
  };
  assert.deepEqual(write(["js"]), ["js"]);
  assert.equal(changes, 0, "nothing changed, so nothing is dispatched");
  assert.deepEqual(write([1, "css", "unknown"]), ["css", "1"]);
  assert.equal(changes, 1);
  assert.deepEqual(write("js"), ["js"]);
  assert.deepEqual(write([]), []);
  assert.equal(changes, 3);
});

test('a disabled custom element is read and filled like a disabled input', () => {
  const form = mount(`<form data-obfo-container="{}">
    <input name="native" value="a" disabled>
    <x-field name="custom" value="b" disabled></x-field>
  </form>`);
  const options = { cast: "auto" };
  assert.deepEqual(obfo(form, options), { native: "a", custom: "b" });
  fill(form, { native: "c", custom: "d" }, options);
  assert.deepEqual(obfo(form, options), { native: "c", custom: "d" });
});
