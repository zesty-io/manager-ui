import tinymce from "tinymce/tinymce";

const DOCS_GUID_PATTERN = /id=["']docs-internal-guid-/i;
const BLOCK_SELECTOR = "p, h1, h2, h3, h4, h5, h6";
// Inline wrappers Docs puts around empty lines. Anything else (img, a, etc.)
// means the block has real content and must be kept.
const EMPTY_SAFE_TAGS = new Set(["BR", "B", "STRONG", "I", "EM", "U", "SPAN"]);

const isGoogleDocsPaste = (html: string) => DOCS_GUID_PATTERN.test(html ?? "");

const unwrap = (el: Element) => {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) {
    parent.insertBefore(el.firstChild, el);
  }
  parent.removeChild(el);
};

const isEmptyBlock = (el: Element) => {
  if ((el.textContent ?? "").replace(/\u00a0/g, " ").trim() !== "") {
    return false;
  }
  return Array.from(el.querySelectorAll("*")).every((child) =>
    EMPTY_SAFE_TAGS.has(child.tagName)
  );
};

/**
 * Removes the spacing leftovers Docs adds on paste: the docs-internal-guid
 * wrapper, <p> inside <li>, empty <br>-only blocks and trailing <br>s.
 * Inline styling is left untouched. Mutates the pasted DOM in place.
 */
const cleanGoogleDocsPaste = (root: HTMLElement) => {
  // The guid id sits on a <b>/<span> wrapper or directly on the first block
  root
    .querySelectorAll(
      'b[id^="docs-internal-guid-"], span[id^="docs-internal-guid-"]'
    )
    .forEach((el) => unwrap(el));
  root
    .querySelectorAll('[id^="docs-internal-guid-"]')
    .forEach((el) => el.removeAttribute("id"));

  root.querySelectorAll("li > p").forEach((p) => unwrap(p));

  root.querySelectorAll(BLOCK_SELECTOR).forEach((block) => {
    if (isEmptyBlock(block)) {
      block.remove();
    }
  });

  root.querySelectorAll("p").forEach((p) => {
    while (p.lastChild?.nodeName === "BR") {
      p.removeChild(p.lastChild);
    }
  });

  // Docs always appends a trailing <br>
  while (root.lastChild?.nodeName === "BR") {
    root.removeChild(root.lastChild);
  }
};

tinymce.PluginManager.add("googleDocsPaste", (editor) => {
  let isDocsPaste = false;

  // Flag Docs pastes up front, the wrapper id may not survive to postprocess
  editor.on("PastePreProcess", (evt) => {
    isDocsPaste = isGoogleDocsPaste(evt.content);
  });

  editor.on("PastePostProcess", (evt) => {
    if (isDocsPaste) {
      cleanGoogleDocsPaste(evt.node as HTMLElement);
      isDocsPaste = false;
    }
  });
});
