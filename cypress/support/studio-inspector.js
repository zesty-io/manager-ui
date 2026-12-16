// Shared by the studio/inspector-*.spec.js files. The Inspector panel is driven
// entirely by the in-iframe bridge via a `LAYERS_TREE` postMessage. As every
// studio spec does, we impersonate the bridge from the parent window (the real
// cross-origin preview is never touched) and assert on the host React UI plus
// the same-origin web/views PUT.

// Filled by setupInspectorSpec's before() hook.
export const seed = {
  studioPath: "/",
  modelZUID: "",
  // The second seeded model + item, used as the cross-item link target.
  linkedModelZUID: "",
  linkedModelName: "",
  linkedModelLabel: "",
  linkedItemZUID: "",
  linkedItemTitle: "",
};

export const postBridgeMessage = (message) => {
  cy.getBySelector("StudioHeader").should("exist");
  cy.window().then(
    (win) =>
      new Cypress.Promise((resolve) => {
        win.requestAnimationFrame(() => {
          win.requestAnimationFrame(() => {
            win.postMessage({ source: "studio-bridge", message }, "*");
            resolve();
          });
        });
      })
  );
};

export const feedTree = (node) =>
  postBridgeMessage({ type: "LAYERS_TREE", tree: [node] });

export const setStudioMode = (mode) => {
  cy.getBySelector("StudioHeader").should("exist");
  // The mode control is a ToggleButtonGroup rendering only the modes the
  // signed-in role is entitled to, so select the option directly.
  cy.getBySelector(`StudioModeToggleOption-${mode}`).click();
};

export const saveAllViaModal = (mode = "layout") => {
  const prefix = mode === "layout" ? "StudioLayout" : "StudioContent";
  cy.getBySelector(`${prefix}SaveChangesButton`).click();
  cy.getBySelector("StudioSaveChangesModal").should("exist");
  cy.getBySelector("StudioSaveAllButton").click();
  // Let the modal fade out before any subsequent query.
  cy.getBySelector("StudioSaveChangesModal").should("not.exist");
};

// Open a MUI TextField `select` (the data-cy sits on its hidden native input,
// whose InputBase parent is the clickable control) and pick an option by its
// stable semantic value.
export const selectMuiOption = (dataCy, optionValue) => {
  cy.getBySelector(dataCy).parent().click();
  cy.get(`[role="option"][data-value="${optionValue}"]`).click();
};

// The label a select SHOWS. `data-cy` lands on MUI's hidden input, so
// `have.value` passes even while the select renders blank — the label lives
// in the sibling display element.
export const selectDisplay = (dataCy) =>
  cy.getBySelector(dataCy).siblings('[aria-haspopup="listbox"]');

// Slots mirror exactly what the bridge emits: a STRUCTURAL description, with
// no human-facing copy (the panel owns labels, keyed off `key`).
//
// They carry BOTH views: `value` (resolved, content mode) and `sourceValue`
// (raw template, layout mode). Those only differ when the template holds a
// Parsley expression — precisely the case layout mode must never overwrite
// with the resolved output.
export const attrSlot = (attr, value = "", sourceValue = value) => ({
  kind: "attribute",
  key: attr,
  attr,
  isDynamic: sourceValue !== value,
  value,
  sourceValue,
  layoutEditable: true,
  control: "text",
});

// The panel derives the on/off options from `booleanAttr` — the bridge only
// flags the kind.
export const boolSlot = (attr) => ({
  kind: "attribute",
  key: attr,
  attr,
  isDynamic: false,
  value: "false",
  sourceValue: "false",
  layoutEditable: true,
  control: "select",
  booleanAttr: true,
});

export const elementNode = (codeId, tagName, slots) => ({
  id: `${codeId}:1`,
  kind: "element",
  tagName,
  codeId,
  layoutId: "1",
  layoutPatch: {
    codeId,
    layoutId: "1",
    isSelf: true,
    tagName,
    elementIndex: 0,
  },
  slots,
  children: [],
});

export const imgNode = (codeId) =>
  elementNode(codeId, "img", [
    attrSlot("src", "a.jpg"),
    attrSlot("alt", "hero"),
  ]);

export const videoNode = (codeId) =>
  elementNode(codeId, "video", [
    attrSlot("src", "a.mp4"),
    boolSlot("controls"),
    boolSlot("autoplay"),
    boolSlot("muted"),
    boolSlot("loop"),
    attrSlot("poster"),
  ]);

// An inline <svg>: one Source slot carrying its whole markup, with the
// address attributes already stripped by the bridge.
export const markupSlot = (markup) => ({
  kind: "markup",
  key: "source",
  isDynamic: false,
  value: markup,
  sourceValue: markup,
  layoutEditable: true,
  control: "text",
});

export const svgNode = (codeId, markup) =>
  elementNode(codeId, "svg", [markupSlot(markup)]);

export const SVG_MARKUP =
  '<svg class="logo" width="10" viewBox="0 0 10 10"><path d="M0 0h10v10z"></path></svg>';
export const SVG_SOURCE = SVG_MARKUP.replace(
  "<svg ",
  '<svg data-layout-id="1" '
);

// A link. Its `href` is bound to a field, so the raw template value is a
// Parsley expression while the rendered page shows the resolved URL. `target`
// mirrors the bridge's SUPPORTED_ELEMENTS.a, which exposes both.
export const linkNode = (codeId, resolvedHref, sourceHref, target = "") =>
  elementNode(codeId, "a", [
    attrSlot("href", resolvedHref, sourceHref),
    attrSlot("target", target),
  ]);

// A heading element carries no text slot — just the Tag selector (its `slots`
// array is present but empty). Its inner text lives on a separate text node.
export const headingNode = (codeId) => elementNode(codeId, "h1", []);

export const leafPatch = (codeId) => ({
  codeId,
  layoutId: "1",
  isSelf: true,
  tagName: "h1",
  elementIndex: 0,
});

// A static text run carries `textIndex` — its position among the runs its
// element owns — so it can be written without disturbing anything else in the
// element. A dynamic field's Value IS the whole binding, so it has none.
export const textSlot = (
  value,
  isDynamic = false,
  sourceValue = value,
  textIndex = undefined
) => ({
  kind: "text",
  key: "text",
  control: "text",
  isDynamic,
  value,
  sourceValue,
  layoutEditable: true,
  ...(textIndex === undefined ? {} : { textIndex }),
});

// A dynamic field row. Its Value slot carries the resolved output AND the raw
// template expression — layout mode must surface the latter.
export const fieldNode = (codeId, codeRef, resolved) => ({
  id: `${codeId}:field:studio-1:1`,
  kind: "field",
  tagName: null,
  codeId,
  layoutId: null,
  studioId: "studio-1",
  fieldZuid: "7-abc-123",
  fieldType: "text",
  label: "Title",
  layoutPatch: leafPatch(codeId),
  slots: [textSlot(resolved, true, codeRef)],
  children: [],
});

// A text run inside its enclosing element, addressed by layout id + run index,
// exposing the editable Value slot.
export const textNode = (codeId, value, textIndex = 0) => ({
  id: `${codeId}:textOf:1:${textIndex}`,
  kind: "text",
  tagName: null,
  codeId,
  layoutId: null,
  label: value,
  layoutPatch: leafPatch(codeId),
  slots: [textSlot(value, false, value, textIndex)],
  children: [],
});

// A <div> whose only content is text. The bridge reports the text hanging
// straight off the container; the host synthesizes the text element around it.
export const bareTextDivNode = (codeId, value) => ({
  ...elementNode(codeId, "div", []),
  children: [textNode(codeId, value)],
});

// An <h1> with its content nested inside it, the shape the bridge emits for
// `<h1>Hello</h1>`. `children` decides whether the heading has ONE content
// row (so that row speaks for the whole element) or several.
export const headingWithContent = (codeId, children) => ({
  ...headingNode(codeId),
  children,
});

// Click a specific tree row by node id (robust against any tree the real
// preview iframe might also emit) and confirm the panel opened.
export const openPanelFor = (node) => {
  cy.get(`[data-cy="StudioLayersRow"][data-node-id="${node.id}"]`).click();
  cy.getBySelector("StudioInspectorPanel").should("exist");
};

// Seed the template source for a code region so layout-mode edits have a
// source to patch, then feed + open the matching element node.
export const seedLayoutElement = (codeId, source, node) => {
  postBridgeMessage({
    type: "TEMPLATE_SOURCE_MAP",
    templateSourceByCodeId: { [codeId]: source },
  });
  feedTree(node);
  openPanelFor(node);
};

// Type the search term and click the seeded item's own option row. Addressed
// by its ZUID rather than its label: the store also holds the studio page
// item, option order is by createdAt, and a label is user copy that a rename
// would quietly redirect this click to a different result.
export const searchAndPickLinkedItem = () => {
  cy.get('[data-cy="StudioLinkItemSearchInput"] input').type("Studio Linked");
  cy.wait("@linkSearch");
  cy.getBySelector(`StudioLinkItemSearchOption-${seed.linkedItemZUID}`).click();
};

// Open the link dialog for a slot and pick the seeded "Studio Linked" item.
export const openLinkDialogAndPickItem = (slotKey) => {
  cy.getBySelector(`StudioConnectContent-${slotKey}`).click();
  cy.getBySelector(`StudioConnectOtherItem-${slotKey}`).click();
  cy.getBySelector("StudioLinkItemDialog").should("exist");
  // Nothing picked yet.
  cy.getBySelector("StudioLinkItemConfirm").should("be.disabled");

  searchAndPickLinkedItem();

  // Item picked, field not — still blocked.
  cy.getBySelector("StudioLinkItemConfirm").should("be.disabled");
};

// Open the "Field to connect" select and pick an option. The select is
// disabled while the other model's fields load, and a click on a disabled MUI
// Select is silently swallowed — so wait for it to enable first rather than
// clicking into a dead control.
export const pickLinkField = (fieldName) => {
  cy.getBySelector("StudioLinkItemFieldSelect").should("not.be.disabled");
  selectMuiOption("StudioLinkItemFieldSelect", fieldName);
};

// The link controls bind to an ITEM (its page URL via getUrl()), not to a
// field, so their Connect Item button opens the picker straight away and the
// picked item is on its own enough to confirm.
export const pickLinkedItem = (triggerDataCy) => {
  cy.getBySelector(triggerDataCy).click();
  cy.getBySelector("StudioLinkItemDialog").should("exist");
  cy.getBySelector("StudioLinkItemConfirm").should("be.disabled");

  searchAndPickLinkedItem();

  // No field step at all — that is the difference from a field binding.
  cy.getBySelector("StudioLinkItemFieldSelect").should("not.exist");
  cy.getBySelector("StudioLinkItemConfirm").should("not.be.disabled").click();
  cy.getBySelector("StudioLinkItemDialog").should("not.exist");
};

// Drives the "Link from other content item" dialog end to end: search, pick
// the seeded item, pick a field, confirm.
export const linkOtherItem = (slotKey, fieldName) => {
  openLinkDialogAndPickItem(slotKey);
  pickLinkField(fieldName);
  cy.getBySelector("StudioLinkItemConfirm").should("not.be.disabled").click();
  cy.getBySelector("StudioLinkItemDialog").should("not.exist");
};

// Every control the Link section shows for a wrapper that has no destination
// yet. Shared by the two ways of reaching that state — the attribute-less <a>
// our own wrap emits, and a hand-written <a href=""> — so "those read back
// the same" is one set of assertions rather than a claim in a comment.
export const assertUnsetLinkWrapper = () => {
  // Positive first, so the absences below are asserted against a Link section
  // that has provably rendered rather than one that has not arrived yet.
  cy.getBySelector("StudioLinkToInput").should("have.value", "");
  cy.getBySelector("StudioRemoveLink").should("exist");
  cy.getBySelector("StudioLinkConnectItem").should("exist");
  // Nothing to open, and no hand-written target to keep visible.
  cy.getBySelector("StudioOpenInNewTab").should("not.exist");
  cy.getBySelector("StudioLinkTarget").should("not.exist");
  // Already wrapped, so there is nothing left to add.
  cy.getBySelector("StudioAddLink").should("not.exist");
};

// The search index is eventually consistent, so a freshly seeded item may not
// come back from /search/items yet. Stub ONLY this query — the studio's own
// path resolution also searches, and blanket-stubbing would break it. The
// stubbed body carries the REAL model + item ZUIDs, so content/models and
// content/models/:zuid/fields are still hit for real and the model-name and
// field-datatype resolution chain is genuinely exercised.
export const stubLinkSearch = () =>
  cy
    .intercept(
      {
        method: "GET",
        url: "**/search/items**",
        query: { q: "Studio Linked" },
      },
      {
        statusCode: 200,
        body: {
          data: [
            {
              meta: {
                ZUID: seed.linkedItemZUID,
                contentModelZUID: seed.linkedModelZUID,
                langID: 1,
                createdAt: "2020-01-01T00:00:00Z",
              },
              web: {
                metaTitle: seed.linkedItemTitle,
                metaLinkText: seed.linkedItemTitle,
                path: "/studio-linked/",
              },
              data: { company_name: "Acme Corp" },
              publishing: null,
            },
          ],
        },
      }
    )
    .as("linkSearch");

// Seeds the studio model (plus, with `linked`, the second model + item used as
// the cross-item link target), boots Studio once per spec file and remounts it
// in place before every later test. Call it at the top of a spec's describe().
export const setupInspectorSpec = ({ linked = false } = {}) => {
  before(() => {
    cy.task("seed:content", {
      // This spec builds every layers tree it asserts against, so a live
      // preview bridge is not realism here — it is a second writer whose
      // trees replace these rows mid-click. Opt out of the seeded view.
      path: "fixtures/studio.json",
      skipView: true,
    }).then(({ model, items }) => {
      seed.modelZUID = model.ZUID;
      seed.studioPath = `/${items[0].web.pathPart}`;
    });
    if (linked) {
      cy.task("seed:content", "fixtures/studio-linked.json").then(
        ({ model, items }) => {
          seed.linkedModelZUID = model.ZUID;
          // The Parsley reference name — formatName(label), not the label.
          seed.linkedModelName = model.name;
          seed.linkedModelLabel = model.label;
          seed.linkedItemZUID = items[0].meta.ZUID;
          seed.linkedItemTitle = items[0].web.metaTitle;
        }
      );
    }
  });

  after(() => {
    if (seed.modelZUID) cy.deleteModel(seed.modelZUID);
    if (seed.linkedModelZUID) cy.deleteModel(seed.linkedModelZUID);
  });

  // Full app boot is ~11s, so only the first test (or the first after a failure) does it.
  let booted = false;

  const navigateInApp = (url) =>
    cy.window().then((win) => {
      win.history.pushState({}, "", url);
      win.dispatchEvent(new win.PopStateEvent("popstate", { state: {} }));
    });

  beforeEach(() => {
    cy.stubStaffUser();
    // The page's path lookup; its response triggers clearSelection.
    cy.intercept({
      method: "GET",
      pathname: "**/search/items",
      query: { field: "path" },
    }).as("resolveItemByPath");

    if (booted) {
      // Remount Studio in place to drop its UI state without reloading the app.
      navigateInApp("/home");
      cy.getBySelector("StudioHeader").should("not.exist");
      navigateInApp(`/studio?path=${seed.studioPath}`);
      return;
    }

    cy.waitOn("/v1/content/models**", () => {
      cy.visit(`/studio?path=${seed.studioPath}`);
    });
    cy.then(() => {
      booted = true;
    });
  });

  afterEach(function () {
    if (this.currentTest?.state === "failed") booted = false;
  });
};
