import { API_ENDPOINTS } from "../../support/api";
import {
  feedTree,
  setStudioMode,
  saveAllViaModal,
  attrSlot,
  elementNode,
  imgNode,
  fieldNode,
  textNode,
  openPanelFor,
  seedLayoutElement,
  setupInspectorSpec,
} from "../../support/studio-inspector";

describe("Studio Inspector Panel: field bindings", () => {
  setupInspectorSpec();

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
});
