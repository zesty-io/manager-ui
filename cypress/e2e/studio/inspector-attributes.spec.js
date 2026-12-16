import { API_ENDPOINTS } from "../../support/api";
import {
  postBridgeMessage,
  feedTree,
  setStudioMode,
  saveAllViaModal,
  selectMuiOption,
  selectDisplay,
  attrSlot,
  elementNode,
  imgNode,
  videoNode,
  svgNode,
  SVG_MARKUP,
  SVG_SOURCE,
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
