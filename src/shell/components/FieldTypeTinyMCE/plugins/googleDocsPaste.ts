import tinymce from "tinymce/tinymce";

// Docs tags pasted content with this id, which is how we know it came from Docs
const GUID_PREFIX = "docs-internal-guid-";

// Tags a blank line can be made of. An <img>, <a>, <table>, etc. makes it content.
const BLANK_LINE_TAGS = new Set([
  "P",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "BR",
  "SPAN",
  "B",
  "STRONG",
  "I",
  "EM",
  "U",
]);

// replace &nbsp; with a blank space so that it can properly be trimmed
const hasText = (node: Node) => {
  return (node.textContent ?? "").replace(/\u00a0/g, " ").trim() !== "";
};

const isBlankLine = (node: Node) => {
  // Text node: blank when it's only whitespace
  // nodeType, not instanceof: the pasted DOM lives in the editor's iframe
  if (node.nodeType === Node.TEXT_NODE) {
    return !hasText(node);
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return false;
  }

  // Element: has text, so it's content
  if (hasText(node)) {
    return false;
  }

  // Element: blank only if it and its children are all line/formatting tags
  const element = node as Element;
  return [element, ...Array.from(element.querySelectorAll("*"))].every((el) => {
    return BLANK_LINE_TAGS.has(el.nodeName);
  });
};

const unwrap = (el: Element) => {
  const parent = el.parentNode;
  if (!parent) {
    return;
  }

  while (el.firstChild) {
    parent.insertBefore(el.firstChild, el);
  }
  parent.removeChild(el);
};

/**
 * Removes only the markup Google Docs injects on paste: <p> inside <li> and
 * blank lines at the very start and end. Anything the author typed in between
 * (blank lines, line breaks, styling) is left untouched.
 * Mutates the pasted DOM in place.
 */
const cleanGoogleDocsPaste = (root: HTMLElement) => {
  root.querySelectorAll("li > p").forEach((p) => {
    unwrap(p);
  });

  // Only the edges: blank lines in the middle are the author's
  while (root.firstChild && isBlankLine(root.firstChild)) {
    root.removeChild(root.firstChild);
  }
  while (root.lastChild && isBlankLine(root.lastChild)) {
    root.removeChild(root.lastChild);
  }
};

tinymce.PluginManager.add("googleDocsPaste", (editor) => {
  let isGoogleDocsPaste = false;

  // Check the raw clipboard HTML: Chrome's paste filtering can drop the guid
  // before PastePostProcess runs
  editor.on("PastePreProcess", (evt) => {
    isGoogleDocsPaste = evt.content.includes(GUID_PREFIX);
  });

  editor.on("PastePostProcess", (evt) => {
    const root = evt.node as HTMLElement;
    if (isGoogleDocsPaste) {
      cleanGoogleDocsPaste(root);
    }
    isGoogleDocsPaste = false;
  });
});
