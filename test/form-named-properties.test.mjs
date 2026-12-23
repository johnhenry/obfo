// A <form>'s named controls override the form's own members in a browser
// (form.children is the field called "children"). happy-dom does not do that
// for these names, so the override is imitated with own properties here; the
// real thing is in test/browser/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { obfo, fill, observe, formFromObject } from "@johnhenry/obfo";
import { dom, flush } from "./dom.mjs";

const shadow = (form, names) => {
  for (const name of names) {
    Object.defineProperty(form, name, { value: {}, configurable: true });
  }
};

const NAMES = [
  "children",
  "getAttribute",
  "hasAttribute",
  "localName",
  "ownerDocument",
  "addEventListener",
  "removeEventListener",
  "append",
];

test("obfo, fill and observe work on a form whose members are shadowed", async () => {
  const { window, root } = dom(`<form data-obfo-container="{}"><input name="a" value="1"></form>`);
  const input = root.querySelector("input");
  shadow(root, NAMES);
  assert.deepEqual(obfo(root), { a: "1" });
  const seen = [];
  const stop = observe(root, (value) => seen.push(value));
  fill(root, { a: "2" });
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  await flush();
  assert.deepEqual(seen, [{ a: "2" }]);
  stop();
});
