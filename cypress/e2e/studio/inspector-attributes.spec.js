import { API_ENDPOINTS } from "../../support/api";
import {
  feedTree,
  setStudioMode,
  saveAllViaModal,
  selectMuiOption,
  elementNode,
  imgNode,
  videoNode,
  headingNode,
  openPanelFor,
  seedLayoutElement,
  setupInspectorSpec,
} from "../../support/studio-inspector";

describe("Studio Inspector Panel: attributes", () => {
  setupInspectorSpec();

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
});
