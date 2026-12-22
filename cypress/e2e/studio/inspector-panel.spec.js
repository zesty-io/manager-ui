import { API_ENDPOINTS } from "../../support/api";

// The Inspector panel is driven entirely by the in-iframe bridge via a
// `LAYERS_TREE` postMessage. As every studio spec does, we impersonate the
// bridge from the parent window (the real cross-origin preview is never
// touched) and assert on the host React UI plus the same-origin web/views PUT.
describe("Studio Inspector Panel", () => {
  let studioPath = "/";
  let modelZUID = "";
  // The second seeded model + item, used as the cross-item link target.
  let linkedModelZUID = "";
  let linkedModelName = "";
  let linkedModelLabel = "";
  let linkedItemZUID = "";
  let linkedItemTitle = "";

  const postBridgeMessage = (message) => {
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

  const feedTree = (node) =>
    postBridgeMessage({ type: "LAYERS_TREE", tree: [node] });

  const setStudioMode = (mode) => {
    cy.getBySelector("StudioHeader").should("exist");
    // The mode control is a ToggleButtonGroup rendering only the modes the
    // signed-in role is entitled to, so select the option directly.
    cy.getBySelector(`StudioModeToggleOption-${mode}`).click();
  };

  const saveAllViaModal = (mode = "layout") => {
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
  const selectMuiOption = (dataCy, optionValue) => {
    cy.getBySelector(dataCy).parent().click();
    cy.get(`[role="option"][data-value="${optionValue}"]`).click();
  };

  // The label a select SHOWS. `data-cy` lands on MUI's hidden input, so
  // `have.value` passes even while the select renders blank — the label lives
  // in the sibling display element.
  const selectDisplay = (dataCy) =>
    cy.getBySelector(dataCy).siblings('[aria-haspopup="listbox"]');

  // Slots mirror exactly what the bridge emits: a STRUCTURAL description, with
  // no human-facing copy (the panel owns labels, keyed off `key`).
  //
  // They carry BOTH views: `value` (resolved, content mode) and `sourceValue`
  // (raw template, layout mode). Those only differ when the template holds a
  // Parsley expression — precisely the case layout mode must never overwrite
  // with the resolved output.
  const attrSlot = (attr, value = "", sourceValue = value) => ({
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
  const boolSlot = (attr) => ({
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

  const elementNode = (codeId, tagName, slots) => ({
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

  const imgNode = (codeId) =>
    elementNode(codeId, "img", [
      attrSlot("src", "a.jpg"),
      attrSlot("alt", "hero"),
    ]);

  const videoNode = (codeId) =>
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
  const markupSlot = (markup) => ({
    kind: "markup",
    key: "source",
    isDynamic: false,
    value: markup,
    sourceValue: markup,
    layoutEditable: true,
    control: "text",
  });

  const svgNode = (codeId, markup) =>
    elementNode(codeId, "svg", [markupSlot(markup)]);

  const SVG_MARKUP =
    '<svg class="logo" width="10" viewBox="0 0 10 10"><path d="M0 0h10v10z"></path></svg>';
  const SVG_SOURCE = SVG_MARKUP.replace("<svg ", '<svg data-layout-id="1" ');

  // A link. Its `href` is bound to a field, so the raw template value is a
  // Parsley expression while the rendered page shows the resolved URL. `target`
  // mirrors the bridge's SUPPORTED_ELEMENTS.a, which exposes both.
  const linkNode = (codeId, resolvedHref, sourceHref, target = "") =>
    elementNode(codeId, "a", [
      attrSlot("href", resolvedHref, sourceHref),
      attrSlot("target", target),
    ]);

  // A heading element carries no text slot — just the Tag selector (its `slots`
  // array is present but empty). Its inner text lives on a separate text node.
  const headingNode = (codeId) => elementNode(codeId, "h1", []);

  const leafPatch = (codeId) => ({
    codeId,
    layoutId: "1",
    isSelf: true,
    tagName: "h1",
    elementIndex: 0,
  });

  // A static text run carries `textIndex` — its position among the runs its
  // element owns — so it can be written without disturbing anything else in the
  // element. A dynamic field's Value IS the whole binding, so it has none.
  const textSlot = (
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
  const fieldNode = (codeId, codeRef, resolved) => ({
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
  const textNode = (codeId, value, textIndex = 0) => ({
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
  const bareTextDivNode = (codeId, value) => ({
    ...elementNode(codeId, "div", []),
    children: [textNode(codeId, value)],
  });

  // An <h1> with its content nested inside it, the shape the bridge emits for
  // `<h1>Hello</h1>`. `children` decides whether the heading has ONE content
  // row (so that row speaks for the whole element) or several.
  const headingWithContent = (codeId, children) => ({
    ...headingNode(codeId),
    children,
  });

  // Click a specific tree row by node id (robust against any tree the real
  // preview iframe might also emit) and confirm the panel opened.
  const openPanelFor = (node) => {
    cy.get(`[data-cy="StudioLayersRow"][data-node-id="${node.id}"]`).click();
    cy.getBySelector("StudioInspectorPanel").should("exist");
  };

  // Seed the template source for a code region so layout-mode edits have a
  // source to patch, then feed + open the matching element node.
  const seedLayoutElement = (codeId, source, node) => {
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
  const searchAndPickLinkedItem = () => {
    cy.get('[data-cy="StudioLinkItemSearchInput"] input').type("Studio Linked");
    cy.wait("@linkSearch");
    cy.getBySelector(`StudioLinkItemSearchOption-${linkedItemZUID}`).click();
  };

  // Open the link dialog for a slot and pick the seeded "Studio Linked" item.
  const openLinkDialogAndPickItem = (slotKey) => {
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
  const pickLinkField = (fieldName) => {
    cy.getBySelector("StudioLinkItemFieldSelect").should("not.be.disabled");
    selectMuiOption("StudioLinkItemFieldSelect", fieldName);
  };

  // The link controls bind to an ITEM (its page URL via getUrl()), not to a
  // field, so their Connect Item button opens the picker straight away and the
  // picked item is on its own enough to confirm.
  const pickLinkedItem = (triggerDataCy) => {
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
  const linkOtherItem = (slotKey, fieldName) => {
    openLinkDialogAndPickItem(slotKey);
    pickLinkField(fieldName);
    cy.getBySelector("StudioLinkItemConfirm").should("not.be.disabled").click();
    cy.getBySelector("StudioLinkItemDialog").should("not.exist");
  };

  // Every control the Link section shows for a wrapper that has no destination
  // yet. Shared by the two ways of reaching that state — the attribute-less <a>
  // our own wrap emits, and a hand-written <a href=""> — so "those read back
  // the same" is one set of assertions rather than a claim in a comment.
  const assertUnsetLinkWrapper = () => {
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
  const stubLinkSearch = () =>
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
                  ZUID: linkedItemZUID,
                  contentModelZUID: linkedModelZUID,
                  langID: 1,
                  createdAt: "2020-01-01T00:00:00Z",
                },
                web: {
                  metaTitle: linkedItemTitle,
                  metaLinkText: linkedItemTitle,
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

  before(() => {
    cy.task("seed:content", {
      // This spec builds every layers tree it asserts against, so a live
      // preview bridge is not realism here — it is a second writer whose
      // trees replace these rows mid-click. Opt out of the seeded view.
      path: "fixtures/studio.json",
      skipView: true,
    }).then(({ model, items }) => {
      modelZUID = model.ZUID;
      studioPath = `/${items[0].web.pathPart}`;
    });
    cy.task("seed:content", "fixtures/studio-linked.json").then(
      ({ model, items }) => {
        linkedModelZUID = model.ZUID;
        // The Parsley reference name — formatName(label), not the label.
        linkedModelName = model.name;
        linkedModelLabel = model.label;
        linkedItemZUID = items[0].meta.ZUID;
        linkedItemTitle = items[0].web.metaTitle;
      }
    );
  });

  after(() => {
    if (modelZUID) cy.deleteModel(modelZUID);
    if (linkedModelZUID) cy.deleteModel(linkedModelZUID);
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
      navigateInApp(`/studio?path=${studioPath}`);
      return;
    }

    cy.waitOn("/v1/content/models**", () => {
      cy.visit(`/studio?path=${studioPath}`);
    });
    cy.then(() => {
      booted = true;
    });
  });

  afterEach(function () {
    if (this.currentTest?.state === "failed") booted = false;
  });

  it("opens the inspector panel with read-only src + alt for an img in content mode", () => {
    // Studio is the default now; this test is about content mode.
    setStudioMode("content");
    const node = imgNode("code-1");
    feedTree(node);
    openPanelFor(node);

    // Content mode is read-only for static attributes.
    cy.getBySelector("StudioSlotInput-src").should("exist").and("be.disabled");
    cy.getBySelector("StudioSlotInput-alt").should("exist").and("be.disabled");

    cy.getBySelector("StudioInspectorPanelClose").click();
    cy.getBySelector("StudioInspectorPanel").should("not.exist");
  });

  it("shows a connected attribute as the same field chip in content mode", () => {
    // Studio is the default now; this test is about content mode.
    setStudioMode("content");
    // A dynamic (bound) src renders as the connected field chip — the same UI as
    // layout mode — not a raw input. A static attribute stays a plain input.
    const node = elementNode("code-1", "img", [
      {
        kind: "attribute",
        key: "src",
        attr: "src",
        isDynamic: true,
        fieldType: "images",
        value: "Hero Image",
        sourceValue: "{{this.image.getImage()}}",
        layoutEditable: true,
        control: "text",
      },
      attrSlot("alt", "hero"),
    ]);
    feedTree(node);
    openPanelFor(node);

    cy.getBySelector("StudioConnectedField").should(
      "contain.text",
      "Hero Image"
    );
    cy.getBySelector("StudioSlotInput-src").should("not.exist");
    cy.getBySelector("StudioSlotInput-alt").should("exist").and("be.disabled");
  });

  it("surfaces the full video attribute set", () => {
    const node = videoNode("code-1");
    feedTree(node);
    openPanelFor(node);

    // Media Type selector (img/video family) + the six video attributes.
    cy.getBySelector("StudioTagSelect").should("exist");
    ["src", "controls", "autoplay", "muted", "loop", "poster"].forEach(
      (key) => {
        cy.getBySelector(`StudioSlotInput-${key}`).should("exist");
      }
    );
  });

  it("changes a heading's tag (h1 → h2) and saves it to the view code", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">Hello</h1>`,
        headingNode(webView.ZUID)
      );

      // The element panel is tag-only — no Text input on the element itself.
      cy.getBySelector("StudioSlotInput-text").should("not.exist");

      selectMuiOption("StudioTagSelect", "h2");

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("<h2");
        expect(request.body.code).to.contain("Hello");
        expect(request.body.code).not.to.contain("<h1");
      });
    });
  });

  it("edits text that shares its element with a <span>, without touching the span", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      // `hello` is loose text sharing its <div> with a <span> that has its own
      // layout id and its own (dynamic) content.
      postBridgeMessage({
        type: "TEMPLATE_SOURCE_MAP",
        templateSourceByCodeId: {
          [webView.ZUID]: `<div data-layout-id="1">hello<span data-layout-id="2">{{this.title}}</span></div>`,
        },
      });

      const hello = textNode(webView.ZUID, "hello", 0);
      feedTree({
        ...elementNode(webView.ZUID, "div", []),
        children: [hello],
      });

      // The tree defaults to one level: the host wraps `hello` in a Text
      // placeholder (div → No Tag → hello), which starts collapsed. Expand it
      // via its chevron — clicking the row itself would open ITS panel.
      cy.get(`[data-cy="StudioLayersRow"][data-node-id="${hello.id}:noTag"]`)
        .find('[data-cy="StudioLayersRowChevron"]')
        .click();

      // This run had no slot at all before it was addressable — the panel could
      // not reach text that shared its element with another node.
      openPanelFor(hello);
      cy.getBySelector("StudioSlotInput-text").should("have.value", "hello");

      // The bridge writes the one run and echoes the leaf's innerHTML; the host
      // folds that into the source. Stand in for that echo — the real bridge is
      // cross-origin — carrying the span's RESOLVED output, as the live DOM has.
      postBridgeMessage({
        type: "LAYOUT_CONTENT_UPDATE",
        codeId: webView.ZUID,
        layoutId: "1",
        innerHtml: `howdy<span data-layout-id="2">Resolved Title</span>`,
      });

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("howdy");
        // The nested layout is restored from the TEMPLATE, so its Parsley
        // survives — the span's rendered output must never be baked into source.
        expect(request.body.code).to.contain("{{this.title}}");
        expect(request.body.code).not.to.contain("Resolved Title");
      });
    });
  });

  it("wraps loose text in a read-only Text placeholder", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      postBridgeMessage({
        type: "TEMPLATE_SOURCE_MAP",
        templateSourceByCodeId: {
          [webView.ZUID]: `<div data-layout-id="1">Hello</div>`,
        },
      });
      feedTree(bareTextDivNode(webView.ZUID, "Hello"));

      // The host inserts a text element the bridge never sent, so loose text
      // reads exactly like <h1>Hello</h1> does: a text element, value beneath.
      // The row is named for what it IS ("Text"); that it has no tag is a fact
      // about its tag, and lives in the selector.
      cy.get(
        `[data-cy="StudioLayersRow"][data-node-id="${webView.ZUID}:textOf:1:0:noTag"]`
      )
        .should("contain.text", "Text")
        .click();
      cy.getBySelector("StudioInspectorPanel").should("exist");

      // Presentational only: the placeholder is not an element in the markup, so
      // its tag cannot be changed (that would mean WRAPPING the text in a new
      // element, which needs an address loose text doesn't have).
      cy.getBySelector("StudioTagSelect").should("be.disabled");
    });
  });

  it("edits a text node's content (not the element) and saves it", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">Hello</h1>`,
        textNode(webView.ZUID, "Hello")
      );

      // A text node shows the Text input, no Tag selector.
      cy.getBySelector("StudioTagSelect").should("not.exist");
      cy.getBySelector("StudioSlotInput-text")
        .should("exist")
        .clear()
        .type("Goodbye");

      // An addressed run is written by the bridge, which edits that one run and
      // echoes the leaf's innerHTML — the host stages from that echo, not from
      // the keystrokes. Stand in for the (cross-origin) bridge's echo.
      postBridgeMessage({
        type: "LAYOUT_CONTENT_UPDATE",
        codeId: webView.ZUID,
        layoutId: "1",
        innerHtml: "Goodbye",
      });

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("Goodbye");
        expect(request.body.code).not.to.contain("Hello");
      });
    });
  });

  it("shows a dynamic binding as a connected field, then disconnects to rewrite it", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">{{this.title}}</h1>`,
        // Resolved output is "My Real Title"; the template holds the expression.
        fieldNode(webView.ZUID, "{{this.title}}", "My Real Title")
      );

      // A dynamic binding renders as a CONNECTED field chip — never the resolved
      // output ("My Real Title"), never the raw "{{this.title}}" in a free-form
      // input. No Tag selector, and the action is Disconnect.
      cy.getBySelector("StudioTagSelect").should("not.exist");
      cy.getBySelector("StudioConnectedField").should("contain.text", "title");
      cy.getBySelector("StudioSlotInput-text").should("not.exist");

      // Disconnect returns a free-form input; a new expression saves to the code.
      cy.getBySelector("StudioDisconnect-text").click();
      cy.getBySelector("StudioSlotInput-text")
        .should("exist")
        .and("have.value", "")
        .type("{{this.content}}", { parseSpecialCharSequences: false });

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("{{this.content}}");
        expect(request.body.code).not.to.contain("{{this.title}}");
      });
    });
  });

  it("connects a text field, shown as a connected field, then disconnects", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">Hello</h1>`,
        textNode(webView.ZUID, "Hello")
      );

      // Pick a text field. The raw "{{this.title}}" is hidden behind the field
      // chip — which renders only when the value EXACTLY equals the field's
      // Parsley, so its presence also proves the emitted expression. The
      // free-form input is gone and the action flips to Disconnect.
      cy.getBySelector("StudioConnectContent-text").click();
      cy.getBySelector("StudioConnectField-title").click();
      cy.getBySelector("StudioConnectedField").should("contain.text", "title");
      cy.getBySelector("StudioSlotInput-text").should("not.exist");

      // Disconnect returns a free-form, empty input.
      cy.getBySelector("StudioDisconnect-text").click();
      cy.getBySelector("StudioSlotInput-text")
        .should("exist")
        .and("have.value", "");
    });
  });

  it("connects a media asset to an image src, saving a getImage() expression", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="a.jpg" />`,
        imgNode(webView.ZUID)
      );

      // The src dropdown offers MEDIA + external-URL fields, never text.
      cy.getBySelector("StudioConnectContent-src").click();
      cy.getBySelector("StudioConnectField-title").should("not.exist");
      cy.getBySelector("StudioConnectField-hero_image").click();
      cy.getBySelector("StudioConnectedField").should(
        "contain.text",
        "Hero Image"
      );
      cy.getBySelector("StudioSlotInput-src").should("not.exist");

      // A media asset resolves via getImage().
      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");
      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("{{this.hero_image.getImage()}}");
      });
    });
  });

  it("connects an external-URL field to an image src, saved verbatim (no method)", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="a.jpg" />`,
        imgNode(webView.ZUID)
      );

      // An external-URL field is a URL already — referenced plain, no method.
      cy.getBySelector("StudioConnectContent-src").click();
      cy.getBySelector("StudioConnectField-external_url").click();
      cy.getBySelector("StudioConnectedField").should(
        "contain.text",
        "External URL"
      );

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");
      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("{{this.external_url}}");
        expect(request.body.code).not.to.contain("getImage");
      });
    });
  });

  it("connects a text field to an image alt attribute (text fields, not media)", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="a.jpg" alt="hero" />`,
        imgNode(webView.ZUID)
      );

      // `alt` holds words, so it offers TEXT fields (title) — never media.
      cy.getBySelector("StudioConnectContent-alt").click();
      cy.getBySelector("StudioConnectField-hero_image").should("not.exist");
      cy.getBySelector("StudioConnectField-title").click();
      cy.getBySelector("StudioConnectedField").should("contain.text", "title");
    });
  });

  it("swaps an img to a video (Media Type) and saves the new tag", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="a.jpg" alt="hero">`,
        imgNode(webView.ZUID)
      );

      selectMuiOption("StudioTagSelect", "video");
      // The panel reflects the swap immediately.
      cy.getBySelector("StudioInspectorPanel").should("contain", "Video");

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("<video");
        expect(request.body.code).to.contain("a.jpg");
        expect(request.body.code).not.to.contain("<img");
      });
    });
  });

  it("opens an svg as SVG, in the Media Type family, with its markup as Source", () => {
    // Otherwise its clearSelection can land after the selection below.
    cy.wait("@resolveItemByPath");
    setStudioMode("layout");
    const node = svgNode("code-1", SVG_MARKUP);
    seedLayoutElement("code-1", SVG_SOURCE, node);

    cy.getBySelector("StudioInspectorPanel").should("contain", "SVG");
    cy.getBySelector("StudioTagSelect").should("have.value", "svg");
    selectDisplay("StudioTagSelect").should("have.text", "SVG");
    cy.getBySelector("StudioSlotInput-source")
      .should("have.value", SVG_MARKUP)
      .and("not.be.disabled");
    // Source is code, never a binding: no Connect Item, no Browse.
    cy.getBySelector("StudioConnectContent-source").should("not.exist");
    cy.getBySelector("StudioSlotBrowse-source").should("not.exist");
  });

  it("shows an svg's Source read-only in content mode", () => {
    // Otherwise its clearSelection can land after the selection below.
    cy.wait("@resolveItemByPath");
    setStudioMode("content");
    const node = svgNode("code-1", SVG_MARKUP);
    feedTree(node);
    openPanelFor(node);

    cy.getBySelector("StudioSlotInput-source")
      .should("have.value", SVG_MARKUP)
      .and("be.disabled");
  });

  it("saves markup typed into an svg's Source, keeping its place", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      // Answered here, so nothing reaches the shared view.
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`, (req) =>
        req.reply({ statusCode: 200, body: { data: { ...req.body } } })
      ).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<p data-layout-id="0">Before</p>${SVG_SOURCE}<p data-layout-id="2">After</p>`,
        svgNode(webView.ZUID, SVG_MARKUP)
      );

      cy.getBySelector("StudioSlotInput-source")
        .clear()
        .type(
          '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="5"></circle></svg>',
          { delay: 0 }
        );

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain(
          '<p>Before</p><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="5"></circle></svg><p>After</p>'
        );
        expect(request.body.code).not.to.contain("<path");
      });
    });
  });

  it("keeps typed Source when the bridge re-emits it normalized", () => {
    // Otherwise its clearSelection can land after the selection below.
    cy.wait("@resolveItemByPath");
    setStudioMode("layout");
    const typed =
      '<svg viewBox="0 0 4 4"><rect width="4" height="4"/><style>a>b{}</style></svg>';
    // The real preview's bridge answers each Source write with its own tree,
    // which has no "code-1" and would close the panel before the echo below
    // is asserted. Only the impersonated bridge speaks for the tree in this
    // test: trees posted from the preview frame itself are dropped.
    let dropPreviewTrees;
    cy.window().then((win) => {
      dropPreviewTrees = (evt) => {
        const frame = win.document.querySelector(
          '[data-cy="StudioPreviewFrame"]'
        );
        if (
          frame &&
          evt.source === frame.contentWindow &&
          evt.data?.message?.type === "LAYERS_TREE"
        ) {
          evt.stopImmediatePropagation();
        }
      };
      win.addEventListener("message", dropPreviewTrees, true);
    });
    seedLayoutElement("code-1", SVG_SOURCE, svgNode("code-1", SVG_MARKUP));

    cy.getBySelector("StudioSlotInput-source")
      .clear()
      .type(typed, { delay: 0, parseSpecialCharSequences: false });
    // The bridge parses and re-serializes the template, so its echo of the
    // edit differs from what was typed. A later tree adds a marker row: once
    // it shows, the echo before it has been applied and its effects have run.
    const echoed = svgNode(
      "code-1",
      '<svg viewBox="0 0 4 4"><rect width="4" height="4"></rect><style>a&gt;b{}</style></svg>'
    );
    postBridgeMessage({ type: "LAYERS_TREE", tree: [echoed] });
    postBridgeMessage({
      type: "LAYERS_TREE",
      tree: [
        echoed,
        {
          ...svgNode("code-1", "<svg></svg>"),
          id: "code-1:echo",
          layoutId: "9",
        },
      ],
    });
    cy.get('[data-cy="StudioLayersRow"][data-node-id="code-1:echo"]').should(
      "exist"
    );
    cy.getBySelector("StudioSlotInput-source").should("have.value", typed);
    cy.window().then((win) =>
      win.removeEventListener("message", dropPreviewTrees, true)
    );
  });

  it("swaps an svg to an img, keeping only the shared attributes and no children", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      // Answered here, so nothing reaches the shared view.
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`, (req) =>
        req.reply({ statusCode: 200, body: { data: { ...req.body } } })
      ).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        SVG_SOURCE,
        svgNode(webView.ZUID, SVG_MARKUP)
      );

      selectMuiOption("StudioTagSelect", "img");
      cy.getBySelector("StudioInspectorPanel").should("contain", "Image");

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain('<img class="logo" width="10">');
        expect(request.body.code).not.to.contain("<svg");
        expect(request.body.code).not.to.contain("<path");
        expect(request.body.code).not.to.contain("viewBox");
        expect(request.body.code).not.to.contain("src=");
      });
    });
  });

  it("swaps an img to an empty svg, dropping its src and alt", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      // Answered here, so nothing reaches the shared view.
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`, (req) =>
        req.reply({ statusCode: 200, body: { data: { ...req.body } } })
      ).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="a.jpg" alt="hero" class="logo">`,
        imgNode(webView.ZUID)
      );

      selectMuiOption("StudioTagSelect", "svg");
      cy.getBySelector("StudioInspectorPanel").should("contain", "SVG");

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain('<svg class="logo"></svg>');
        expect(request.body.code).not.to.contain("<img");
        expect(request.body.code).not.to.contain("a.jpg");
        expect(request.body.code).not.to.contain("hero");
      });
    });
  });

  it("shows the next element's own values after svg to Image to SVG", () => {
    // Otherwise its clearSelection can land after the selection below.
    cy.wait("@resolveItemByPath");
    setStudioMode("layout");
    // Only the impersonated bridge speaks for the tree: the real preview's
    // answer to each swap has no "code-1" (see the re-emit case above).
    let dropPreviewTrees;
    cy.window().then((win) => {
      dropPreviewTrees = (evt) => {
        const frame = win.document.querySelector(
          '[data-cy="StudioPreviewFrame"]'
        );
        if (
          frame &&
          evt.source === frame.contentWindow &&
          evt.data?.message?.type === "LAYERS_TREE"
        ) {
          evt.stopImmediatePropagation();
        }
      };
      win.addEventListener("message", dropPreviewTrees, true);
    });
    seedLayoutElement("code-1", SVG_SOURCE, svgNode("code-1", SVG_MARKUP));

    selectMuiOption("StudioTagSelect", "img");
    feedTree(elementNode("code-1", "img", [attrSlot("src"), attrSlot("alt")]));
    cy.getBySelector("StudioInspectorPanel").should("contain", "Image");

    const emptySvg = '<svg class="logo" width="10"></svg>';
    selectMuiOption("StudioTagSelect", "svg");
    feedTree(svgNode("code-1", emptySvg));
    cy.getBySelector("StudioInspectorPanel").should("contain", "SVG");
    cy.getBySelector("StudioSlotInput-source").should("have.value", emptySvg);
    cy.window().then((win) =>
      win.removeEventListener("message", dropPreviewTrees, true)
    );
  });

  it("saves Source typed just before a Media Type swap onto the swapped element", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      // Answered here, so nothing reaches the shared view.
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`, (req) =>
        req.reply({ statusCode: 200, body: { data: { ...req.body } } })
      ).as("updateWebView");

      // With undo history on, the swap's new history step flushes the write
      // too. A canvas without history (an older bridge) leaves the swap's own
      // flush as the only one, so history is off here, and the real
      // preview's BRIDGE_READY is dropped so it cannot turn it back on.
      let dropPreviewReady;
      cy.window().then((win) => {
        dropPreviewReady = (evt) => {
          const frame = win.document.querySelector(
            '[data-cy="StudioPreviewFrame"]'
          );
          if (
            frame &&
            evt.source === frame.contentWindow &&
            evt.data?.message?.type === "BRIDGE_READY"
          ) {
            evt.stopImmediatePropagation();
          }
        };
        win.addEventListener("message", dropPreviewReady, true);
      });
      postBridgeMessage({ type: "BRIDGE_READY", capabilities: [] });
      cy.getBySelector("StudioUndoButton").should("not.exist");

      seedLayoutElement(
        webView.ZUID,
        SVG_SOURCE,
        svgNode(webView.ZUID, SVG_MARKUP)
      );

      // setTimeout is frozen so the Source write is provably still in its
      // debounce when the swap runs: the swap has to flush it first.
      cy.clock(null, ["setTimeout", "clearTimeout"]);
      cy.getBySelector("StudioSlotInput-source")
        .clear()
        .type('<svg class="typed" width="20"><circle r="5"></circle></svg>', {
          delay: 0,
        });
      selectMuiOption("StudioTagSelect", "img");
      // Runs the menu's exit transition, which the frozen clock holds open.
      cy.tick(2000);
      cy.clock().invoke("restore");
      cy.getBySelector("StudioInspectorPanel").should("contain", "Image");

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain('<img class="typed" width="20">');
        expect(request.body.code).not.to.contain("<svg");
        expect(request.body.code).not.to.contain("<circle");
      });
      cy.window().then((win) =>
        win.removeEventListener("message", dropPreviewReady, true)
      );
    });
  });

  // Source replaces an svg whole, by layout id. An address that is not the
  // svg's own would replace the element around it, so it writes nothing.
  [
    [
      // The region is itself an svg, so the leaf guard would accept it: only
      // the isSelf check stops the outer svg being replaced.
      "an svg addressed through its region",
      `<svg data-layout-id="1">${SVG_MARKUP}</svg>`,
      { isSelf: false, tagName: "svg", elementIndex: 0 },
    ],
    [
      "a layout id that is not an svg",
      `<div data-layout-id="1">${SVG_MARKUP}<p>Caption</p></div>`,
      { isSelf: true, tagName: "svg", elementIndex: 0 },
    ],
  ].forEach(([label, source, addressing]) => {
    it(`writes no Source edit for ${label}`, () => {
      // Otherwise its clearSelection can land after the selection below.
      cy.wait("@resolveItemByPath");
      setStudioMode("layout");
      const node = svgNode("code-1", SVG_MARKUP);
      seedLayoutElement("code-1", source, {
        ...node,
        layoutPatch: { ...node.layoutPatch, ...addressing },
      });

      cy.clock(null, ["setTimeout", "clearTimeout"]);
      cy.getBySelector("StudioSlotInput-source")
        .clear()
        .type('<svg><circle r="5"></circle></svg>', { delay: 0 });
      // Past the 300ms debounce: any template write has now run. Two frames
      // later its state has rendered, so the absence below is not vacuous.
      cy.tick(2000);
      cy.clock().invoke("restore");
      cy.window().then(
        (win) =>
          new Cypress.Promise((resolve) =>
            win.requestAnimationFrame(() => win.requestAnimationFrame(resolve))
          )
      );
      cy.getBySelector("StudioLayoutSaveBar").should("not.exist");
    });
  });

  it("edits a link's bound href as its template expression, with no Tag selector", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<a data-layout-id="1" href="{{this.link.getUrl()}}">Read more</a>`,
        // Rendered page resolves to a real URL; the template holds the binding.
        linkNode(webView.ZUID, "/resolved/page", "{{this.link.getUrl()}}")
      );

      // A link isn't tag-swappable (that would destroy its semantics).
      cy.getBySelector("StudioTagSelect").should("not.exist");

      // Layout mode must show the template expression, never the resolved URL —
      // writing the latter back would bake the rendered link over the binding.
      cy.getBySelector("StudioSlotInput-href")
        .should("exist")
        .and("have.value", "{{this.link.getUrl()}}")
        .and("not.have.value", "/resolved/page")
        .clear()
        .type("{{this.altLink.getUrl()}}", {
          parseSpecialCharSequences: false,
        });

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("{{this.altLink.getUrl()}}");
        expect(request.body.code).not.to.contain("/resolved/page");
      });
    });
  });

  it("swaps a container tag (div → section), preserving children, and saves it", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<div data-layout-id="1"><p data-layout-id="2">Hi</p></div>`,
        elementNode(webView.ZUID, "div", [])
      );

      // A container's panel is tag-only — no attribute or text inputs.
      cy.getBySelector("StudioSlotInput-text").should("not.exist");

      selectMuiOption("StudioTagSelect", "section");

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("<section");
        expect(request.body.code).to.contain("<p>Hi</p>");
        expect(request.body.code).not.to.contain("<div");
      });
    });
  });

  it("toggles a boolean video attribute (controls) and saves its presence", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<video data-layout-id="1" src="a.mp4"></video>`,
        videoNode(webView.ZUID)
      );

      // "Show" adds the bare `controls` attribute.
      selectMuiOption("StudioSlotInput-controls", "true");

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("controls");
        expect(request.body.code).to.contain("<video");
      });
    });
  });

  it("closes the Inspector after a successful save", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">Hello</h1>`,
        headingNode(webView.ZUID)
      );
      cy.getBySelector("StudioInspectorPanel").should("exist");

      selectMuiOption("StudioTagSelect", "h2");
      saveAllViaModal("layout");
      cy.wait("@updateWebView");

      // A save rebuilds the tree and reloads the preview, so the row and the
      // canvas are both deselected — the Inspector must not be left describing a
      // selection nothing else agrees with.
      cy.getBySelector("StudioInspectorPanel").should("not.exist");
    });
  });

  it("closes the Inspector after discarding via Cancel", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">Hello</h1>`,
        headingNode(webView.ZUID)
      );
      cy.getBySelector("StudioInspectorPanel").should("exist");

      selectMuiOption("StudioTagSelect", "h2");
      cy.getBySelector("StudioLayoutCancelButton").should("exist").click();

      // Discard reloads the preview and rebuilds the tree exactly like a save
      // does, so it has to leave the same clean slate behind.
      cy.getBySelector("StudioInspectorPanel").should("not.exist");
      cy.getBySelector("StudioLayoutCancelButton").should("not.exist");
    });
  });

  it("offers Link from other content item below the current item's fields", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">Hello</h1>`,
        textNode(webView.ZUID, "Hello")
      );

      cy.getBySelector("StudioConnectContent-text").click();
      // The current item's fields are still offered; the cross-item row is
      // appended after them, never in place of them.
      cy.getBySelector("StudioConnectField-title").should("exist");
      cy.getBySelector("StudioConnectOtherItem-text")
        .should("exist")
        .and("contain.text", "Link from other content item");
    });
  });

  it("links a text field from another content item, saving a filter() expression", () => {
    setStudioMode("layout");
    stubLinkSearch();
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">Hello</h1>`,
        textNode(webView.ZUID, "Hello")
      );

      linkOtherItem("text", "company_name");

      // Shown as a chip naming the field, with the source model underneath —
      // never the raw expression in an editable input.
      cy.getBySelector("StudioConnectedField").should(
        "contain.text",
        "Company Name"
      );
      cy.getBySelector("StudioSlotInput-text").should("not.exist");

      // An addressed text run is staged from the bridge's echo, not from the
      // host's write — the bridge puts the Parsley in the run, snapshots the
      // leaf's innerHTML, and echoes THAT (then swaps in the resolved value for
      // display). Stand in for the (cross-origin) bridge.
      const expression = `{{${linkedModelName}.filter(${linkedItemZUID}).company_name}}`;
      postBridgeMessage({
        type: "LAYOUT_CONTENT_UPDATE",
        codeId: webView.ZUID,
        layoutId: "1",
        innerHtml: expression,
      });

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");
      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain(expression);
      });
    });
  });

  it("links a media field from another item to an img src, emitting getImage()", () => {
    setStudioMode("layout");
    stubLinkSearch();
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="a.jpg" />`,
        imgNode(webView.ZUID)
      );

      openLinkDialogAndPickItem("src");

      // A media slot filters the OTHER model's fields the same way it filters
      // the current item's — media only, never text.
      cy.getBySelector("StudioLinkItemFieldSelect").should("not.be.disabled");
      cy.getBySelector("StudioLinkItemFieldSelect").parent().click();
      cy.getBySelector("StudioLinkItemField-logo").should("exist");
      cy.getBySelector("StudioLinkItemField-company_name").should("not.exist");
      cy.getBySelector("StudioLinkItemField-logo").click();
      cy.getBySelector("StudioLinkItemConfirm").click();

      cy.getBySelector("StudioSlotInput-src").should("not.exist");
      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");
      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain(
          `{{${linkedModelName}.filter(${linkedItemZUID}).logo.getImage()}}`
        );
      });
    });
  });

  it("offers only text fields when linking another item to an alt attribute", () => {
    setStudioMode("layout");
    stubLinkSearch();
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="a.jpg" alt="hero" />`,
        imgNode(webView.ZUID)
      );

      openLinkDialogAndPickItem("alt");

      cy.getBySelector("StudioLinkItemFieldSelect").should("not.be.disabled");
      cy.getBySelector("StudioLinkItemFieldSelect").parent().click();
      cy.getBySelector("StudioLinkItemField-company_name").should("exist");
      cy.getBySelector("StudioLinkItemField-logo").should("not.exist");
    });
  });

  it("closes the link dialog without committing, from Cancel and from the X", () => {
    setStudioMode("layout");
    stubLinkSearch();
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">Hello</h1>`,
        textNode(webView.ZUID, "Hello")
      );

      // No frozen clock here, deliberately. A committed value on THIS slot
      // never reaches schedulePatch: handleSlotChange returns early for a text
      // run with a textIndex, because an addressed run is written back through
      // the bridge's LAYOUT_CONTENT_UPDATE echo instead. So there is no pending
      // debounce for a tick to flush, and the assertion that actually catches a
      // spurious commit is the positive one below — the input is still present
      // holding its original value, which a connect would have replaced with a
      // chip. (Freezing setTimeout here also breaks the dialog outright: MUI's
      // invisible backdrop never finishes its 195ms exit transition and covers
      // the next button.)

      // The field select only appears once an item is chosen.
      cy.getBySelector("StudioConnectContent-text").click();
      cy.getBySelector("StudioConnectOtherItem-text").click();
      cy.getBySelector("StudioLinkItemFieldSelect").should("not.exist");
      cy.getBySelector("StudioLinkItemCancel").click();
      cy.getBySelector("StudioLinkItemDialog").should("not.exist");

      cy.getBySelector("StudioConnectContent-text").click();
      cy.getBySelector("StudioConnectOtherItem-text").click();
      cy.getBySelector("StudioLinkItemDialogClose").click();
      cy.getBySelector("StudioLinkItemDialog").should("not.exist");

      // Neither route wrote anything: a commit would have swapped this input
      // for a connected-field chip.
      cy.getBySelector("StudioConnectedField").should("not.exist");
      cy.getBySelector("StudioSlotInput-text")
        .should("exist")
        .and("have.value", "Hello");
      cy.getBySelector("StudioLayoutSaveBar").should("not.exist");
    });
  });

  it("reads back an existing cross-item binding as a connected field chip", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      const expression = `{{${linkedModelName}.filter(${linkedItemZUID}).company_name}}`;
      const node = {
        ...textNode(webView.ZUID, "Acme Corp"),
        slots: [textSlot("Acme Corp", false, expression, 0)],
      };

      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">${expression}</h1>`,
        node
      );

      // Connected on sight — parsing is synchronous, so no input is ever
      // rendered that a keystroke could clobber the binding through.
      cy.getBySelector("StudioSlotInput-text").should("not.exist");
      cy.getBySelector("StudioConnectedField").should("exist");
      cy.getBySelector("StudioDisconnect-text").should("exist");

      // The label and caption arrive once models + fields resolve, proving the
      // model-name -> ZUID -> fields chain ran against the real API.
      cy.getBySelector("StudioConnectedField").should(
        "contain.text",
        "Company Name"
      );
      cy.getBySelector("StudioConnectedFieldCaption").should(
        "contain.text",
        linkedModelLabel
      );

      // The caption must name the ITEM as well as the model. `filter()` pins one
      // specific item and a model's locale siblings all share its label, so the
      // model alone can't tell you which one this points at. The langCode prefix
      // is the tell: it can only come from resolving the item, never from the
      // model label. (Falls back to the raw ZUID when the item isn't cached.)
      cy.getBySelector("StudioConnectedFieldCaption").should(
        "contain.text",
        "(en-US)"
      );

      // Disconnect returns a free-form, empty input.
      cy.getBySelector("StudioDisconnect-text").click();
      cy.getBySelector("StudioSlotInput-text")
        .should("exist")
        .and("have.value", "");
    });
  });

  it("reads back a cross-item getImage() binding on an img src", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      const expression = `{{${linkedModelName}.filter(${linkedItemZUID}).logo.getImage()}}`;
      const node = elementNode(webView.ZUID, "img", [
        attrSlot("src", "resolved.jpg", expression),
        attrSlot("alt", "hero"),
      ]);

      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="${expression}" alt="hero" />`,
        node
      );

      // The media half of read-back. app-freestyle's equivalent parser handles
      // neither first() nor filter(), so its cross-item image bindings never
      // render a chip and can't be cleared — this pins that we don't regress
      // into the same shape.
      cy.getBySelector("StudioSlotInput-src").should("not.exist");
      cy.getBySelector("StudioConnectedField").should("contain.text", "Logo");
      cy.getBySelector("StudioDisconnect-src").should("exist");
    });
  });

  it("flags a cross-item binding whose model no longer exists", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      // A model that was deleted after the binding was written — the state you
      // land in whenever a linked model is removed. It must still render as a
      // connected chip (never a raw input a keystroke can destroy) but say so.
      const expression = `{{model_deleted_${Date.now()}.filter(${linkedItemZUID}).company_name}}`;
      const node = {
        ...textNode(webView.ZUID, "Acme Corp"),
        slots: [textSlot("Acme Corp", false, expression, 0)],
      };

      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">${expression}</h1>`,
        node
      );

      cy.getBySelector("StudioSlotInput-text").should("not.exist");
      cy.getBySelector("StudioConnectedField").should("exist");
      cy.getBySelector("StudioConnectedFieldCaption").should(
        "contain.text",
        "no longer exists"
      );
      cy.getBySelector("StudioDisconnect-text").should("exist");
    });
  });

  it("flags a cross-item binding whose field no longer exists on a live model", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      // Model resolves, field doesn't — a different branch from the above, and
      // the one that catches a field renamed out from under a binding.
      const expression = `{{${linkedModelName}.filter(${linkedItemZUID}).field_deleted_${Date.now()}}}`;
      const node = {
        ...textNode(webView.ZUID, "Acme Corp"),
        slots: [textSlot("Acme Corp", false, expression, 0)],
      };

      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">${expression}</h1>`,
        node
      );

      cy.getBySelector("StudioSlotInput-text").should("not.exist");
      cy.getBySelector("StudioConnectedFieldCaption").should(
        "contain.text",
        "no longer exists"
      );
    });
  });

  it("reads back a reference written with whitespace inside the braces", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      // Hand-written Parsley is spaced however its author felt like. The parser
      // tolerates it deliberately — we're reading template text we didn't write,
      // so byte-identity with our own builder's output isn't available.
      const expression = `{{ ${linkedModelName} . filter( ${linkedItemZUID} ) . company_name }}`;
      const node = {
        ...textNode(webView.ZUID, "Acme Corp"),
        slots: [textSlot("Acme Corp", false, expression, 0)],
      };

      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">${expression}</h1>`,
        node
      );

      cy.getBySelector("StudioSlotInput-text").should("not.exist");
      cy.getBySelector("StudioConnectedField").should("exist");
      cy.getBySelector("StudioDisconnect-text").should("exist");
    });
  });

  it("reads back a binding whose field name contains characters formatName strips", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      // Names created straight through the API or a JS SDK never pass through
      // formatName(), so hyphens (and worse) genuinely occur in the wild. The
      // parser must key off the delimiters, not an assumed alphabet — matching
      // only [\w]+ here silently drops the binding back to a raw text input,
      // where the next keystroke destroys it.
      const expression = `{{articles.filter(7-a2eed7bef2-slw088).node-sdk_updateItem_1733876716599}}`;
      const node = {
        ...textNode(webView.ZUID, "Resolved value"),
        slots: [textSlot("Resolved value", false, expression, 0)],
      };

      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">${expression}</h1>`,
        node
      );

      cy.getBySelector("StudioSlotInput-text").should("not.exist");
      cy.getBySelector("StudioConnectedField").should("exist");
      cy.getBySelector("StudioDisconnect-text").should("exist");
    });
  });

  it("keeps a cross-item src chip when the layers tree re-emits the node", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      const expression = `{{${linkedModelName}.filter(${linkedItemZUID}).logo.getImage()}}`;
      const node = elementNode(webView.ZUID, "img", [
        attrSlot("src", "resolved.jpg", expression),
        attrSlot("alt", "hero"),
      ]);

      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="${expression}" alt="hero" />`,
        node
      );
      cy.getBySelector("StudioConnectedField").should("exist");

      // The panel's `values` buffer is re-seeded for src/poster on every tree
      // emit. If a re-emit ever fed the RESOLVED src back in, the chip would
      // flip to an input holding the resolved URL and the next save would bake
      // it over the binding.
      feedTree(node);
      cy.getBySelector("StudioConnectedField").should("exist");
      cy.getBySelector("StudioSlotInput-src").should("not.exist");
    });
  });

  // The <a> a wrap creates carries no data-layout-id — layout ids come from the
  // render pipeline and are stripped again before save — so it is addressed as
  // the PARENT of the element the panel already has coordinates for, and the
  // panel reads it back out of the cached template rather than off the tree.
  // Nearly shipped: the Inspector gates LinkSection on canEditLayout, which is
  // true in full mode, but `linkPatch` was still `interactionMode !== "layout"`
  // — so the section rendered with canAddLink false and the control silently
  // vanished. Asserting Add Link is present is exactly what linkPatch feeds.
  it("offers the link control in full mode, not only layout", () => {
    // full is the default; no toggle click needed.
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="a.jpg" alt="hero">`,
        imgNode(webView.ZUID)
      );

      cy.getBySelector("StudioAddLink").should("exist");
    });
  });

  it("wraps the selected element in a link and saves the <a>", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="a.jpg" alt="hero">`,
        imgNode(webView.ZUID)
      );

      // Unlinked: the only affordance is Add Link.
      cy.getBySelector("StudioLinkToInput").should("not.exist");
      cy.getBySelector("StudioAddLink").click();

      // A fresh wrapper carries no attributes, so it reads back as a link with
      // no destination — the same state a hand-written <a href=""> produces.
      assertUnsetLinkWrapper();
      // Wrapping is itself an edit, even before a URL is typed.
      cy.getBySelector("StudioLayoutSaveBar").should("exist");

      saveAllViaModal("layout");
      cy.wait("@updateWebView").then(({ request }) => {
        // The <a> holds no attributes yet — an unfinished link is not a link.
        expect(request.body.code).to.contain(
          '<a><img src="a.jpg" alt="hero"></a>'
        );
      });
    });
  });

  it("saves a URL typed into an existing link wrapper", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<a><img data-layout-id="1" src="a.jpg" alt="hero"></a>`,
        imgNode(webView.ZUID)
      );

      cy.getBySelector("StudioOpenInNewTab").should("not.exist");
      cy.getBySelector("StudioLinkToInput").type("https://www.zesty.io/");
      cy.getBySelector("StudioOpenInNewTab").should("exist");

      // The URL write is debounced, so the save bar appearing IS the signal
      // that it reached the template — nothing else has been edited here.
      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");
      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain(
          '<a href="https://www.zesty.io/"><img'
        );
      });
    });
  });

  // Our own wrap emits an <a> with no href attribute at all, but an author
  // hand-writing `<a href="">` leaves an empty-but-present one. readLinkWrapper
  // normalises both through `getAttribute("href") || ""`, so the panel must not
  // tell them apart — same controls, same empty input, no target row. Asserted
  // with the very same helper the attribute-less wrap uses.
  it("reads an empty href exactly like a wrapper with no href attribute", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      seedLayoutElement(
        webView.ZUID,
        `<a href=""><img data-layout-id="1" src="a.jpg" alt="hero"></a>`,
        imgNode(webView.ZUID)
      );

      assertUnsetLinkWrapper();
    });
  });

  it("hides Open in new tab for a fragment href", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="a.jpg" alt="hero">`,
        imgNode(webView.ZUID)
      );

      cy.getBySelector("StudioAddLink").click();

      // A fragment never leaves the page, so the row is meaningless for it.
      cy.getBySelector("StudioLinkToInput").type("#section-two");
      cy.getBySelector("StudioOpenInNewTab").should("not.exist");

      // …and comes back the moment the destination can open a tab.
      cy.getBySelector("StudioLinkToInput").clear().type("/about/");
      cy.getBySelector("StudioOpenInNewTab").should("exist");
    });
  });

  it("writes target=_blank from Open in new tab, and removes it again", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      // Already wrapped, so the panel opens straight into the linked state.
      seedLayoutElement(
        webView.ZUID,
        `<a href="/about/"><img data-layout-id="1" src="a.jpg" alt="hero"></a>`,
        imgNode(webView.ZUID)
      );

      cy.getBySelector("StudioAddLink").should("not.exist");
      cy.getBySelector("StudioLinkToInput").should("have.value", "/about/");
      // No `target` attribute reads as "No", not as a blank select.
      selectDisplay("StudioOpenInNewTab").should("have.text", "No");

      selectMuiOption("StudioOpenInNewTab", "_blank");
      // The select's displayed value is read back off the template, so this
      // only passes once the write has actually landed there.
      cy.getBySelector("StudioOpenInNewTab").should("have.value", "_blank");
      selectDisplay("StudioOpenInNewTab").should("have.text", "Yes");

      // "No" must REMOVE the attribute — `target=""` is noise in saved code.
      selectMuiOption("StudioOpenInNewTab", "");
      cy.getBySelector("StudioOpenInNewTab").should("have.value", "");
      selectDisplay("StudioOpenInNewTab").should("have.text", "No");

      saveAllViaModal("layout");
      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain('<a href="/about/">');
        expect(request.body.code).not.to.contain("target");
      });
    });
  });

  it("removes the link, leaving the element and its siblings in place", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      // The wrapper holds a caption as well as the addressed image — unwrapping
      // must move both out, not just the element the panel is pointing at.
      seedLayoutElement(
        webView.ZUID,
        `<a href="/about/" target="_blank"><img data-layout-id="1" src="a.jpg" alt="hero"><span>Caption</span></a>`,
        imgNode(webView.ZUID)
      );

      cy.getBySelector("StudioRemoveLink").click();
      cy.getBySelector("StudioLinkToInput").should("not.exist");
      cy.getBySelector("StudioAddLink").should("exist");

      saveAllViaModal("layout");
      cy.wait("@updateWebView").then(({ request }) => {
        // No trailing space: an attribute-less <a> is exactly what a wrap
        // creates, so it has to be caught too.
        expect(request.body.code).not.to.contain("<a");
        expect(request.body.code).to.contain("<img");
        expect(request.body.code).to.contain("<span>Caption</span>");
      });
    });
  });

  it("binds a link to another content item, saving getUrl()", () => {
    setStudioMode("layout");
    stubLinkSearch();
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<a href=""><img data-layout-id="1" src="a.jpg" alt="hero"></a>`,
        imgNode(webView.ZUID)
      );

      pickLinkedItem("StudioLinkConnectItem");

      // The binding is to the ITEM, so the chip names the item and the raw
      // input is gone — a keystroke must not be able to land on it.
      cy.getBySelector("StudioLinkToInput").should("not.exist");
      cy.getBySelector("StudioConnectedField").should("exist");

      saveAllViaModal("layout");
      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain(
          `{{${linkedModelName}.filter(${linkedItemZUID}).getUrl()}}`
        );
      });
    });
  });

  it("reads back a getUrl() link as a connected item, never a resolved URL", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      const expression = `{{${linkedModelName}.filter(${linkedItemZUID}).getUrl()}}`;
      seedLayoutElement(
        webView.ZUID,
        `<a href="${expression}"><img data-layout-id="1" src="a.jpg" alt="hero"></a>`,
        imgNode(webView.ZUID)
      );

      // Connected on sight — the parse is synchronous, so the input is never
      // rendered for even one frame.
      cy.getBySelector("StudioLinkToInput").should("not.exist");
      cy.getBySelector("StudioConnectedField").should("exist");
      // Resolving the model name proves the read-back ran, not just the parse.
      cy.getBySelector("StudioConnectedFieldCaption").should(
        "contain.text",
        linkedModelLabel
      );

      // Disconnect COMMITS here, unlike a slot's. A wrapper survives an empty
      // href, so there is no reason to defer — and deferring would mean
      // Disconnect-then-Save silently kept the binding just removed.
      cy.getBySelector("StudioLinkDisconnect").click();
      cy.getBySelector("StudioLinkToInput")
        .should("exist")
        .and("have.value", "");

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");
      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).not.to.contain("getUrl()");
        expect(request.body.code).to.contain("<img");
      });
    });
  });

  it("gives a link its own href and Open in new tab controls, but no Add Link", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      // An <a> edits its own href through its slot; nesting links is invalid.
      seedLayoutElement(
        webView.ZUID,
        `<a data-layout-id="1" href="/about/">Read more</a>`,
        linkNode(webView.ZUID, "/about/", "/about/")
      );

      cy.getBySelector("StudioAddLink").should("not.exist");
      cy.getBySelector("StudioSlotInput-href").should("have.value", "/about/");
      // `target` is exposed as the same Yes/No choice, not as a raw string.
      cy.getBySelector("StudioSlotInput-target").should("have.value", "");
      selectDisplay("StudioSlotInput-target").should("have.text", "No");
      // …and its destination can be bound to an item, like a wrapper's can.
      cy.getBySelector("StudioConnectContent-href").should("exist");
    });
  });

  it("offers no Add Link for an element already inside a link", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      // A link further up rules out wrapping, but isn't this element's to edit
      // either — it belongs to whichever element it directly wraps.
      seedLayoutElement(
        webView.ZUID,
        `<a href="/about/"><span><img data-layout-id="1" src="a.jpg" alt="hero"></span></a>`,
        imgNode(webView.ZUID)
      );

      cy.getBySelector("StudioSlotInput-src").should("exist");
      cy.getBySelector("StudioAddLink").should("not.exist");
      cy.getBySelector("StudioLinkToInput").should("not.exist");
    });
  });

  it("offers no Add Link where an <a> cannot legally go", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      // `<tbody><a><tr>…` serializes fine and the live DOM accepts it, so the
      // canvas would show a working link — but the next SERVER render foster-
      // parents the <a> out of the table and the content comes back unlinked.
      // Nothing downstream can catch that, so the offer is withheld up front.
      seedLayoutElement(
        webView.ZUID,
        `<table><tbody><tr data-layout-id="1"><td>Cell</td></tr></tbody></table>`,
        elementNode(webView.ZUID, "tr", [])
      );

      cy.getBySelector("StudioInspectorPanel").should("exist");
      cy.getBySelector("StudioAddLink").should("not.exist");
    });
  });

  it("offers no Add Link on an element that already contains a link", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      // A link BELOW the element is as fatal as one above it. Wrapping
      // serializes fine, but re-parsing runs the adoption agency algorithm: the
      // outer <a> closes, the <div> escapes it, and a spurious <a>See </a> is
      // minted around the leading text — author content mutated by a wrap.
      // A <nav>, <p> or <section> containing a link is the ordinary shape.
      seedLayoutElement(
        webView.ZUID,
        `<div data-layout-id="1">See <a href="/x">docs</a></div>`,
        elementNode(webView.ZUID, "div", [])
      );

      cy.getBySelector("StudioInspectorPanel").should("exist");
      cy.getBySelector("StudioAddLink").should("not.exist");
    });
  });

  it("reads back a getUrl() binding on an <a>'s own href slot", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      // The slot path, not the wrapper's — Connect Item on an <a>'s href writes
      // exactly this. It has a `source`, so it resolves through the cross-item
      // chip, and the chip must not treat "no field named ''" as a broken
      // binding.
      const expression = `{{${linkedModelName}.filter(${linkedItemZUID}).getUrl()}}`;
      seedLayoutElement(
        webView.ZUID,
        `<a data-layout-id="1" href="${expression}">Read more</a>`,
        linkNode(webView.ZUID, "/studio-linked/", expression)
      );

      cy.getBySelector("StudioSlotInput-href").should("not.exist");
      cy.getBySelector("StudioConnectedField").should("exist");
      cy.getBySelector("StudioConnectedFieldCaption")
        .should("contain.text", linkedModelLabel)
        .and("not.contain.text", "no longer exists");
    });
  });

  it("offers Add Link on a heading's lone text row, which speaks for it", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      // The lone text row speaks for its <h1>, so the control lives there too,
      // not only on the element's own panel.
      const hello = textNode(webView.ZUID, "Hello");
      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">Hello</h1>`,
        headingWithContent(webView.ZUID, [hello])
      );

      openPanelFor(hello);
      cy.getBySelector("StudioSlotInput-text").should("have.value", "Hello");
      cy.getBySelector("StudioAddLink").click();

      // The wrap goes around the ELEMENT the row speaks for, not the run.
      saveAllViaModal("layout");
      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("<a><h1>Hello</h1></a>");
      });
    });
  });

  it("offers Add Link on a lone dynamic field row", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      // A bound leaf's Value row is the same shape of stand-in as a text run.
      const bound = fieldNode(webView.ZUID, "{{this.title}}", "Resolved Title");
      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">{{this.title}}</h1>`,
        headingWithContent(webView.ZUID, [bound])
      );

      openPanelFor(bound);
      cy.getBySelector("StudioAddLink").should("exist");
    });
  });

  it("offers no Add Link on one run of a multi-run element", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      // Every run of a leaf carries the SAME element-addressing layoutPatch, so
      // wrapping from one of several would swallow the whole element — here the
      // <span> the panel isn't showing. The panel titles this row "Text" and
      // shows one Value input, so that wrap would be invisible before it landed.
      const now = textNode(webView.ZUID, "now", 1);
      seedLayoutElement(
        webView.ZUID,
        `<h1 data-layout-id="1">Read <span data-layout-id="2">this</span> now</h1>`,
        headingWithContent(webView.ZUID, [
          textNode(webView.ZUID, "Read", 0),
          now,
        ])
      );

      openPanelFor(now);
      cy.getBySelector("StudioSlotInput-text").should("have.value", "now");
      cy.getBySelector("StudioAddLink").should("not.exist");
    });
  });

  // A single-text element puts its Tag and its Value on ONE panel (#4370): the
  // element row carries its lone content row's Value slot, so neither the tree
  // nor the canvas needs a second click to reach the text.
  const withViewForSingleText = (cb) => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");
      cb(webView.ZUID);
    });
  };

  it("shows Tag and Value together on a single-text element's row panel", () => {
    withViewForSingleText((codeId) => {
      seedLayoutElement(
        codeId,
        `<h1 data-layout-id="1">Hello</h1>`,
        headingWithContent(codeId, [textNode(codeId, "Hello")])
      );

      cy.getBySelector("StudioTagSelect").should("exist");
      cy.getBySelector("StudioSlotInput-text").should("have.value", "Hello");
    });
  });

  it("saves a Value edited on the combined element panel", () => {
    withViewForSingleText((codeId) => {
      seedLayoutElement(
        codeId,
        `<h1 data-layout-id="1">Hello</h1>`,
        headingWithContent(codeId, [textNode(codeId, "Hello")])
      );

      cy.getBySelector("StudioTagSelect").should("exist");
      cy.getBySelector("StudioSlotInput-text").clear().type("Goodbye");

      // The run is written by the (cross-origin) bridge, which echoes the
      // leaf's innerHTML — stand in for that echo, as the text-row test does.
      postBridgeMessage({
        type: "LAYOUT_CONTENT_UPDATE",
        codeId,
        layoutId: "1",
        innerHtml: "Goodbye",
      });

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("<h1");
        expect(request.body.code).to.contain("Goodbye");
        expect(request.body.code).not.to.contain("Hello");
      });
    });
  });

  it("keeps the Value on the combined panel across a tag swap and its re-emit", () => {
    withViewForSingleText((codeId) => {
      seedLayoutElement(
        codeId,
        `<h1 data-layout-id="1">Hello</h1>`,
        headingWithContent(codeId, [textNode(codeId, "Hello")])
      );

      selectMuiOption("StudioTagSelect", "h2");

      // The bridge re-emits the tree after the swap. The panel's slots are
      // rebuilt from it, and must still include the lone run's Value.
      const swapped = headingWithContent(codeId, [textNode(codeId, "Hello")]);
      feedTree({
        ...swapped,
        tagName: "h2",
        layoutPatch: { ...swapped.layoutPatch, tagName: "h2" },
      });
      cy.getBySelector("StudioSlotInput-text").should("have.value", "Hello");

      // ...and still usable.
      cy.getBySelector("StudioSlotInput-text").clear().type("Goodbye");
      postBridgeMessage({
        type: "LAYOUT_CONTENT_UPDATE",
        codeId,
        layoutId: "1",
        innerHtml: "Goodbye",
      });

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("<h2");
        expect(request.body.code).to.contain("Goodbye");
        expect(request.body.code).not.to.contain("<h1");
      });
    });
  });

  it("shows a single bound field on the combined panel, and disconnects it", () => {
    withViewForSingleText((codeId) => {
      seedLayoutElement(
        codeId,
        `<h1 data-layout-id="1">{{this.title}}</h1>`,
        headingWithContent(codeId, [
          fieldNode(codeId, "{{this.title}}", "My Real Title"),
        ])
      );

      cy.getBySelector("StudioTagSelect").should("exist");
      cy.getBySelector("StudioConnectedField").should("contain.text", "title");
      cy.getBySelector("StudioSlotInput-text").should("not.exist");

      cy.getBySelector("StudioDisconnect-text").click();
      cy.getBySelector("StudioSlotInput-text")
        .should("exist")
        .and("have.value", "")
        .type("{{this.content}}", { parseSpecialCharSequences: false });

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("<h1");
        expect(request.body.code).to.contain("{{this.content}}");
        expect(request.body.code).not.to.contain("{{this.title}}");
      });
    });
  });

  it("keeps the combined panel's Value input when it is cleared and the tree re-emits", () => {
    withViewForSingleText((codeId) => {
      seedLayoutElement(
        codeId,
        `<h1 data-layout-id="1">{{this.title}}</h1>`,
        headingWithContent(codeId, [
          fieldNode(codeId, "{{this.title}}", "My Real Title"),
        ])
      );

      cy.getBySelector("StudioDisconnect-text").click();
      cy.getBySelector("StudioSlotInput-text").should("have.value", "");

      // An empty leaf has no content row, so the bridge re-emits the heading
      // with no children. The Value input must stay so it can be refilled.
      feedTree(headingWithContent(codeId, []));
      cy.getBySelector("StudioSlotInput-text")
        .should("exist")
        .type("{{this.content}}", { parseSpecialCharSequences: false });

      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      saveAllViaModal("layout");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain("{{this.content}}");
        expect(request.body.code).not.to.contain("{{this.title}}");
      });
    });
  });

  it("drops the combined panel's Value when the element re-emits as mixed content", () => {
    withViewForSingleText((codeId) => {
      seedLayoutElement(
        codeId,
        `<h1 data-layout-id="1">Hello</h1>`,
        headingWithContent(codeId, [textNode(codeId, "Hello")])
      );

      cy.getBySelector("StudioSlotInput-text").should("have.value", "Hello");

      // The heading now has two runs: no lone row speaks for it, so the
      // element panel goes back to its Tag and the old single run's Value
      // must not be carried over.
      feedTree(
        headingWithContent(codeId, [
          textNode(codeId, "Read", 0),
          textNode(codeId, "now", 1),
        ])
      );
      cy.getBySelector("StudioTagSelect").should("exist");
      cy.getBySelector("StudioSlotInput-text").should("not.exist");
    });
  });

  it("connects a field from the combined element panel", () => {
    withViewForSingleText((codeId) => {
      seedLayoutElement(
        codeId,
        `<h1 data-layout-id="1">Hello</h1>`,
        headingWithContent(codeId, [textNode(codeId, "Hello")])
      );

      cy.getBySelector("StudioTagSelect").should("exist");
      cy.getBySelector("StudioConnectContent-text").click();
      cy.getBySelector("StudioConnectField-title").click();
      cy.getBySelector("StudioConnectedField").should("contain.text", "title");
      cy.getBySelector("StudioSlotInput-text").should("not.exist");
    });
  });

  it("keeps a mixed-content element's panel to its Tag", () => {
    withViewForSingleText((codeId) => {
      // Several runs: no lone row speaks for the element, so each run stays on
      // its own row and the element panel carries no Value.
      seedLayoutElement(
        codeId,
        `<h1 data-layout-id="1">Read <span data-layout-id="2">this</span> now</h1>`,
        headingWithContent(codeId, [
          textNode(codeId, "Read", 0),
          textNode(codeId, "now", 1),
        ])
      );

      cy.getBySelector("StudioTagSelect").should("exist");
      cy.getBySelector("StudioSlotInput-text").should("not.exist");
    });
  });

  it("opens the combined panel from a canvas click on a single-text element", () => {
    withViewForSingleText((codeId) => {
      postBridgeMessage({
        type: "TEMPLATE_SOURCE_MAP",
        templateSourceByCodeId: {
          [codeId]: `<h1 data-layout-id="1">Hello</h1>`,
        },
      });
      feedTree(headingWithContent(codeId, [textNode(codeId, "Hello")]));
      cy.get(`[data-cy="StudioLayersRow"][data-node-id="${codeId}:1"]`).should(
        "exist"
      );

      // What the bridge posts when an element is clicked on the canvas.
      postBridgeMessage({
        type: "DOM_EVENT",
        eventType: "mousedown",
        element: { dataset: { codeId, layoutId: "1" } },
        breadcrumb: [{ layoutId: "1", label: "h1" }],
      });

      cy.getBySelector("StudioInspectorPanel").should("exist");
      cy.getBySelector("StudioTagSelect").should("exist");
      cy.getBySelector("StudioSlotInput-text").should("have.value", "Hello");
    });
  });

  it("persists target=_blank chosen for a link", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<a href="/about/"><img data-layout-id="1" src="a.jpg" alt="hero"></a>`,
        imgNode(webView.ZUID)
      );

      selectMuiOption("StudioOpenInNewTab", "_blank");

      saveAllViaModal("layout");
      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain('target="_blank"');
      });
    });
  });

  it("saves a URL typed immediately before pressing Save", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;
      cy.intercept("PUT", `/v1/web/views/${webView.ZUID}`).as("updateWebView");

      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="a.jpg" alt="hero">`,
        imgNode(webView.ZUID)
      );

      // Wrap, type and save as one gesture. The URL write is debounced 300ms
      // and the wrap has ALREADY raised the save bar, so nothing here waits for
      // that timer — the save has to flush it rather than race it, or an <a>
      // with no href is what gets persisted.
      //
      // setTimeout is frozen for the whole gesture so the debounce provably
      // CANNOT fire: any href in the PUT got there through the flush, not by
      // beating the clock. Without this the test still passes today, but only
      // because saveAllViaModal happens to take longer than 300ms — a faster
      // modal would turn it green with the flush removed. Only the timer
      // functions are faked; React schedules through MessageChannel and the
      // PUT goes over fetch, so neither is affected.
      cy.clock(null, ["setTimeout", "clearTimeout"]);
      cy.getBySelector("StudioAddLink").click();
      cy.getBySelector("StudioLinkToInput").type("https://www.zesty.io/");

      // Inlined rather than saveAllViaModal: the modal's exit transition needs
      // real timers, so the clock is restored before waiting on it to leave.
      cy.getBySelector("StudioLayoutSaveChangesButton").click();
      cy.getBySelector("StudioSaveChangesModal").should("exist");
      cy.getBySelector("StudioSaveAllButton").click();
      cy.clock().invoke("restore");

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.contain(
          '<a href="https://www.zesty.io/"><img'
        );
      });
      cy.getBySelector("StudioSaveChangesModal").should("not.exist");
    });
  });

  it("prompts on mode switch for an edit still inside its debounce", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      // An ATTRIBUTE slot: it is the debounced write path. A text run with a
      // textIndex would not do — handleSlotChange returns before schedulePatch
      // for those, since the bridge echo writes them back instead.
      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="a.jpg" alt="hero">`,
        imgNode(webView.ZUID)
      );

      // Type and leave layout mode inside the 300ms window. hasPendingLayout-
      // Changes is still false here, so gating the prompt on it skips the one
      // function that knows to flush — the timer then lands with the app in
      // content mode and strands the edit behind a save bar the user cannot
      // see until they switch back.
      cy.clock(null, ["setTimeout", "clearTimeout"]);
      cy.getBySelector("StudioSlotInput-alt").clear().type("Updated alt");
      setStudioMode("content");

      cy.getBySelector("DirtyCodeModal").should("exist");
      cy.getBySelector("DirtyCodeModalDiscard").click();
      cy.clock().invoke("restore");
    });
  });

  it("lists a debounced region in the Save Changes modal it was flushed for", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      // TWO regions, because one cannot tell the two flush sites apart: with a
      // single region the wrap has already staged it, so the modal lists it
      // wherever the flush lives. The distinction only shows when a region is
      // reachable ONLY through a pending debounce — that is the region the
      // permission gate and this list would otherwise never see.
      //
      // The second codeId is synthetic and nothing is saved here, so no second
      // real view file is touched on the shared dev instance.
      const otherCodeId = "code-2";
      postBridgeMessage({
        type: "TEMPLATE_SOURCE_MAP",
        templateSourceByCodeId: {
          [webView.ZUID]: `<img data-layout-id="1" src="a.jpg" alt="hero">`,
          [otherCodeId]: `<a><img data-layout-id="1" src="b.jpg" alt="two"></a>`,
        },
      });
      postBridgeMessage({
        type: "LAYERS_TREE",
        tree: [webView.ZUID, otherCodeId].map((codeId) => ({
          id: codeId,
          kind: "codeFile",
          tagName: null,
          codeId,
          layoutId: null,
          children: [imgNode(codeId)],
        })),
      });

      // Region one is staged outright, so the save bar exists.
      openPanelFor(imgNode(webView.ZUID));
      cy.getBySelector("StudioAddLink").click();
      cy.getBySelector("StudioLayoutSaveBar").should("exist");

      // Region two is dirtied only by a debounce that cannot fire.
      cy.clock(null, ["setTimeout", "clearTimeout"]);
      openPanelFor(imgNode(otherCodeId));
      cy.getBySelector("StudioLinkToInput").type("https://www.zesty.io/");

      cy.getBySelector("StudioLayoutSaveChangesButton").click();
      cy.getBySelector("StudioSaveChangesModal").should("exist");

      // Both regions listed. Flushing at Save All instead would show one, and
      // region two would then be PUT — and on Save & Publish published —
      // without appearing in the list the user is confirming, and without its
      // ZUID passing the useMultiPermission gate computed from the same set.
      cy.getBySelector("StudioSaveChangeRow").should("have.length", 2);

      // Cancel rather than save: the assertion is about what the modal shows,
      // and region two's synthetic codeId has no view file behind it.
      cy.getBySelector("StudioSaveChangesCancelButton").click();
      cy.clock().invoke("restore");
    });
  });

  it("discards a debounced write instead of letting it re-dirty the region", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      seedLayoutElement(
        webView.ZUID,
        `<img data-layout-id="1" src="a.jpg" alt="hero">`,
        imgNode(webView.ZUID)
      );

      // Something staged, so the save bar — and its Cancel — are present.
      cy.getBySelector("StudioAddLink").click();
      cy.getBySelector("StudioLayoutSaveBar").should("exist");

      // Freeze time, then queue a debounced write that cannot fire on its own.
      cy.clock(null, ["setTimeout", "clearTimeout"]);
      cy.getBySelector("StudioLinkToInput").type("https://www.zesty.io/");
      cy.getBySelector("StudioLayoutCancelButton").click();

      // Advance well past the 300ms debounce. A cancelled timer has nothing to
      // fire; a surviving one re-dirties the region the user just discarded and
      // races the TEMPLATE_SOURCE_MAP the preview reload brings back.
      cy.tick(2000);
      cy.clock().invoke("restore");

      // Drive a full render cycle that can be waited on POSITIVELY before
      // asserting the absence. `should("not.exist")` passes on its first
      // evaluation, so asserting it straight after tick() would go green even
      // when the stale write repaints the bar a moment later — verified: the
      // test passed with the fix reverted until this step was added.
      const node = imgNode(webView.ZUID);
      feedTree(node);
      openPanelFor(node);

      cy.getBySelector("StudioLayoutSaveBar").should("not.exist");
    });
  });

  it("keeps a hand-written target visible instead of flattening it to No", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      // `_top` and named frames are legitimate markup. Rendering them as "No"
      // would hide the real value and destroy it on the first click.
      seedLayoutElement(
        webView.ZUID,
        `<a href="/about/" target="_top"><img data-layout-id="1" src="a.jpg" alt="hero"></a>`,
        imgNode(webView.ZUID)
      );

      cy.getBySelector("StudioOpenInNewTab").should("not.exist");
      cy.getBySelector("StudioLinkTarget").should("have.value", "_top");
    });
  });

  it("keeps the target row visible when the href becomes a fragment", () => {
    setStudioMode("layout");
    cy.apiRequest({
      url: `${API_ENDPOINTS.devInstance}/web/views?status=dev`,
    }).then(({ data }) => {
      const webView = data?.[0];
      expect(webView?.ZUID).to.exist;

      seedLayoutElement(
        webView.ZUID,
        `<a href="/about/" target="_blank"><img data-layout-id="1" src="a.jpg" alt="hero"></a>`,
        imgNode(webView.ZUID)
      );

      cy.getBySelector("StudioOpenInNewTab").should("have.value", "_blank");
      selectDisplay("StudioOpenInNewTab").should("have.text", "Yes");

      // A fragment can't open a tab, but the target is still SET — hiding the
      // row would keep saving a value the user can neither see nor clear.
      cy.getBySelector("StudioLinkToInput").clear().type("#section-two");
      cy.getBySelector("StudioOpenInNewTab").should("exist");
    });
  });

  // #4374 — the layout grammar keeps a right panel mounted whatever is selected.
  describe("right panel in layout mode", () => {
    // The bridge emits no `slots` for a tag outside its SUPPORTED_ELEMENTS.
    const siblingNode = (codeId, layoutId, tagName, slots) => ({
      id: `${codeId}:${layoutId}`,
      kind: "element",
      tagName,
      codeId,
      layoutId,
      ...(slots
        ? {
            layoutPatch: {
              codeId,
              layoutId,
              isSelf: true,
              tagName,
              elementIndex: 0,
            },
            slots,
          }
        : {}),
      children: [],
    });
    const paragraph = siblingNode("code-1", "1", "p", []);
    const small = siblingNode("code-1", "2", "small");

    const feedSiblings = () =>
      postBridgeMessage({ type: "LAYERS_TREE", tree: [paragraph, small] });

    const selectRow = (node) =>
      cy.get(`[data-cy="StudioLayersRow"][data-node-id="${node.id}"]`).click();

    const previewWidth = () =>
      cy
        .getBySelector("StudioPreviewFrame")
        .then(($frame) => $frame[0].getBoundingClientRect().width);

    const assertPreviewWidth = (expected) =>
      cy.getBySelector("StudioPreviewFrame").should(($frame) => {
        expect($frame[0].getBoundingClientRect().width).to.eq(expected);
      });

    beforeEach(() => {
      // Otherwise its clearSelection can land after the first selection.
      cy.wait("@resolveItemByPath");
      setStudioMode("layout");
    });

    it("shows the item details with nothing selected", () => {
      cy.getBySelector("StudioSidePanel").should("exist");
      cy.getBySelector("StudioEmptyPanel").should("not.exist");
      cy.getBySelector("StudioInspectorPanel").should("not.exist");
    });

    it("names an element with no editable properties instead of closing", () => {
      feedSiblings();
      selectRow(small);

      // Positive anchor first: the selection landed, independent of the panel.
      cy.getBySelector("StudioBreadcrumbChip")
        .last()
        .should("have.text", "small");
      cy.getBySelector("StudioEmptyPanelTitle").should("have.text", "small");
      cy.getBySelector("StudioEmptyPanelMessage").should(
        "have.text",
        "This element has no editable properties."
      );
      cy.getBySelector("StudioInspectorPanel").should("not.exist");
    });

    it("opens the Text panel from the Layers row of a bare element with a lone run", () => {
      // `<small>fine print</small>`: no panel of its own, one text run — the
      // row opens the run's panel, as a canvas click on the element does.
      const smallWithText = {
        ...small,
        children: [
          {
            id: "code-1:textOf:2:0",
            kind: "text",
            tagName: null,
            codeId: "code-1",
            layoutId: null,
            label: "fine print",
            layoutPatch: {
              codeId: "code-1",
              layoutId: "2",
              isSelf: true,
              tagName: "small",
              elementIndex: 0,
            },
            slots: [
              {
                kind: "text",
                key: "text",
                control: "text",
                isDynamic: false,
                value: "fine print",
                sourceValue: "fine print",
                layoutEditable: true,
                textIndex: 0,
              },
            ],
            children: [],
          },
        ],
      };
      postBridgeMessage({
        type: "LAYERS_TREE",
        tree: [paragraph, smallWithText],
      });
      selectRow(smallWithText);

      cy.getBySelector("StudioBreadcrumbChip")
        .last()
        .should("have.text", "small");
      cy.getBySelector("StudioInspectorPanel").should("exist");
      cy.getBySelector("StudioSlotInput-text").should(
        "have.value",
        "fine print"
      );
      // A text panel: no Tag selector.
      cy.getBySelector("StudioTagSelect").should("not.exist");
      cy.getBySelector("StudioEmptyPanel").should("not.exist");
    });

    it("keeps the canvas width constant as the selection moves", () => {
      cy.getBySelector("StudioHeader").should("exist");
      previewWidth().then((unselected) => {
        expect(unselected, "preview has laid out").to.be.greaterThan(0);
        feedSiblings();

        selectRow(paragraph);
        cy.getBySelector("StudioInspectorPanel").should("exist");
        assertPreviewWidth(unselected);

        // Not anchored on the empty panel, so this fails on width alone.
        selectRow(small);
        cy.getBySelector("StudioBreadcrumbChip")
          .last()
          .should("have.text", "small");
        cy.getBySelector("StudioInspectorPanel").should("not.exist");
        assertPreviewWidth(unselected);

        selectRow(paragraph);
        cy.getBySelector("StudioInspectorPanel").should("exist");
        assertPreviewWidth(unselected);
      });
    });

    it("shows the item details, not 'no editable properties', when the Inspector is closed", () => {
      feedSiblings();
      selectRow(paragraph);
      cy.getBySelector("StudioInspectorPanel").should("exist");

      cy.getBySelector("StudioInspectorPanelClose").click();

      // The layout selection outlives the close; the <p> is still editable.
      cy.getBySelector("StudioInspectorPanel").should("not.exist");
      cy.getBySelector("StudioBreadcrumbChip").last().should("have.text", "p");
      cy.getBySelector("StudioSidePanel").should("exist");
      cy.getBySelector("StudioEmptyPanel").should("not.exist");
    });
  });
});
