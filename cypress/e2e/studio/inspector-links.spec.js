import { API_ENDPOINTS } from "../../support/api";
import {
  seed,
  setStudioMode,
  saveAllViaModal,
  selectMuiOption,
  selectDisplay,
  elementNode,
  imgNode,
  linkNode,
  fieldNode,
  textNode,
  headingWithContent,
  openPanelFor,
  seedLayoutElement,
  pickLinkedItem,
  assertUnsetLinkWrapper,
  stubLinkSearch,
  setupInspectorSpec,
} from "../../support/studio-inspector";

describe("Studio Inspector Panel: links", () => {
  setupInspectorSpec({ linked: true });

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
          `{{${seed.linkedModelName}.filter(${seed.linkedItemZUID}).getUrl()}}`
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

      const expression = `{{${seed.linkedModelName}.filter(${seed.linkedItemZUID}).getUrl()}}`;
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
        seed.linkedModelLabel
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
      const expression = `{{${seed.linkedModelName}.filter(${seed.linkedItemZUID}).getUrl()}}`;
      seedLayoutElement(
        webView.ZUID,
        `<a data-layout-id="1" href="${expression}">Read more</a>`,
        linkNode(webView.ZUID, "/studio-linked/", expression)
      );

      cy.getBySelector("StudioSlotInput-href").should("not.exist");
      cy.getBySelector("StudioConnectedField").should("exist");
      cy.getBySelector("StudioConnectedFieldCaption")
        .should("contain.text", seed.linkedModelLabel)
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
});
