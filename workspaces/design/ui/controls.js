import { announce } from "@ui-sdk/core";
import "@ui-sdk/web/button";
import "@ui-sdk/web/tabs";

function addCopyButton(code) {
  const control = document.createElement("ui-button");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Copy";
  control.append(button);
  code.after(control);

  let reset;
  async function copy() {
    clearTimeout(reset);
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = "Copied";
      announce("Copied to clipboard");
    } catch {
      window.getSelection().selectAllChildren(code);
      button.textContent = "Selected";
      announce("Copy unavailable. Copy the selected text manually.");
    }
    reset = setTimeout(() => (button.textContent = "Copy"), 2000);
  }

  control.addEventListener("action", (event) => event.detail.waitUntil(copy()));
}

if (navigator.clipboard) {
  for (const code of document.querySelectorAll(".docs pre > code")) addCopyButton(code);
}
