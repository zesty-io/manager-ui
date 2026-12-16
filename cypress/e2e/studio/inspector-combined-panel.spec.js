import { API_ENDPOINTS } from "../../support/api";
import {
  postBridgeMessage,
  feedTree,
  setStudioMode,
  saveAllViaModal,
  selectMuiOption,
  fieldNode,
  textNode,
  headingWithContent,
  seedLayoutElement,
  setupInspectorSpec,
} from "../../support/studio-inspector";

describe("Studio Inspector Panel: combined element panel", () => {
  setupInspectorSpec();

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
});
