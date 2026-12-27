import { API_ENDPOINTS } from "../../support/api";
import {
  postBridgeMessage,
  feedTree,
  setStudioMode,
  saveAllViaModal,
  selectMuiOption,
  imgNode,
  headingNode,
  openPanelFor,
  seedLayoutElement,
  setupInspectorSpec,
} from "../../support/studio-inspector";

describe("Studio Inspector Panel: saving", () => {
  setupInspectorSpec();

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
});
