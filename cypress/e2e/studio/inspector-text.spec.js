import { API_ENDPOINTS } from "../../support/api";
import {
  postBridgeMessage,
  feedTree,
  setStudioMode,
  saveAllViaModal,
  elementNode,
  textNode,
  bareTextDivNode,
  openPanelFor,
  seedLayoutElement,
  setupInspectorSpec,
} from "../../support/studio-inspector";

describe("Studio Inspector Panel: text", () => {
  setupInspectorSpec();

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
});
